import { NextApiRequest, NextApiResponse } from 'next';

import { APPROVED_STATUS } from '@/lib/clubAuth';
import {
  parseMonthInput,
  statusMonthKind,
} from '@/lib/membership-fee/memberStatusChange';
import {
  countOtherPermissionAdmins,
  diffAccess,
  LAST_PERMISSION_ADMIN_STATUS_ERROR,
  lockPermissionAdmins,
  writePermissionLogs,
} from '@/lib/permissionChanges';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/session';
import { ApiResponse, ClubMember } from '@/types';
import { Role, Status } from '@/types/enums';

/** 마지막 권한 관리자를 승인 밖으로 옮기려 할 때 트랜잭션을 되돌리는 신호 */
class LastPermissionAdminError extends Error {}

/** 잠근 뒤 다시 읽었더니 대상이 없을 때 트랜잭션을 되돌리는 신호 */
class MemberNotFoundError extends Error {}

/** 다시 읽은 상태에서 필요한 입력(탈퇴월 등)이 모자랄 때 트랜잭션을 되돌리는 신호 */
class InvalidStatusInputError extends Error {}

/** 상태를 바꿀 때 한 번에 쓰는 값 */
type StatusChangeData = {
  status: string;
  leftAt?: Date | null;
  feeObligationStartAt?: Date;
  role?: string;
  permissions?: string[];
};

function buildStatusData(
  currentStatus: string,
  newStatus: string,
  body: { leftMonth?: unknown; feeStartMonth?: unknown }
): { data: StatusChangeData } | { error: string } {
  // 탈퇴일은 탈퇴 상태에만 둔다. 탈퇴로 바꾸면 탈퇴월을, 탈퇴에서 되돌리면 다시 시작하는 달을 받는다.
  const kind = statusMonthKind(currentStatus, newStatus);
  let data: StatusChangeData;
  if (kind === 'leave') {
    const leftAt = parseMonthInput(body.leftMonth);
    if (!leftAt) return { error: '탈퇴월을 골라주세요' };
    data = { status: newStatus, leftAt };
  } else if (kind === 'rejoin') {
    const feeObligationStartAt = parseMonthInput(body.feeStartMonth);
    if (!feeObligationStartAt)
      return { error: '다시 시작하는 달을 골라주세요' };
    data = { status: newStatus, leftAt: null, feeObligationStartAt };
  } else {
    // 탈퇴 → 탈퇴는 탈퇴일을 그대로 둔다
    data =
      newStatus === Status.LEFT
        ? { status: newStatus }
        : { status: newStatus, leftAt: null };
  }
  if (newStatus === Status.LEFT || newStatus === Status.REJECTED) {
    data = { ...data, role: Role.MEMBER, permissions: [] };
  }
  return { data };
}

export default withAuth(async function handler(
  req: NextApiRequest & { user: { id: number } },
  res: NextApiResponse<ApiResponse<'member', ClubMember>>
) {
  if (req.method !== 'PUT') {
    return res.status(405).json({
      error: '허용되지 않는 메소드입니다',
      status: 405,
    });
  }

  try {
    const clubId = Number(req.query.id);
    const userId = Number(req.query.userId);
    const { status: newStatus } = req.body;

    if (!newStatus || !Object.values(Status).includes(newStatus)) {
      return res.status(400).json({
        error: '유효하지 않은 상태값입니다',
        status: 400,
      });
    }

    // 요청한 사용자가 해당 클럽의 ADMIN인지 확인
    const adminMember = await prisma.clubMember.findFirst({
      where: {
        clubId,
        userId: req.user.id,
        role: Role.ADMIN,
        status: APPROVED_STATUS,
      },
    });

    if (!adminMember) {
      return res.status(403).json({
        error: '권한이 없습니다',
        status: 403,
      });
    }

    const target = await prisma.clubMember.findUnique({
      where: { clubId_userId: { clubId, userId } },
    });
    if (!target) {
      return res.status(404).json({
        error: '회원을 찾을 수 없습니다',
        status: 404,
      });
    }

    const releasesAccess =
      newStatus === Status.LEFT || newStatus === Status.REJECTED;

    // 이른 400을 위한 미리 보기. 실제 판단은 잠근 뒤 트랜잭션 안에서 다시 읽은 값으로 한다.
    const preview = buildStatusData(target.status, newStatus, req.body);
    if ('error' in preview) {
      return res.status(400).json({ error: preview.error, status: 400 });
    }

    let updatedMember;
    try {
      updatedMember = await prisma.$transaction(async (tx) => {
        await lockPermissionAdmins(tx, clubId, target.id);

        // 잠금을 기다리는 사이 바뀌었을 수 있으니 여기서 다시 읽어 판단한다.
        // 이전 상태는 화면이 보낸 값이 아니라 DB에서 읽는다.
        const fresh = await tx.clubMember.findUnique({
          where: { clubId_userId: { clubId, userId } },
        });
        if (!fresh) throw new MemberNotFoundError();

        const built = buildStatusData(fresh.status, newStatus, req.body);
        if ('error' in built) throw new InvalidStatusInputError(built.error);
        const { data } = built;

        const holdsPermissionAdmin =
          fresh.status === APPROVED_STATUS &&
          fresh.permissions.includes('PERMISSION_ADMIN');
        if (
          holdsPermissionAdmin &&
          newStatus !== Status.APPROVED &&
          (await countOtherPermissionAdmins(tx, clubId, fresh.id)) === 0
        ) {
          throw new LastPermissionAdminError();
        }

        if (releasesAccess) {
          await writePermissionLogs(tx, {
            clubId,
            targetMemberId: fresh.id,
            actorMemberId: adminMember.id,
            entries: diffAccess(
              {
                role: fresh.role,
                position: fresh.position,
                permissions: fresh.permissions,
              },
              {
                role: Role.MEMBER,
                position: fresh.position,
                permissions: [],
              }
            ),
          });
        }

        return tx.clubMember.update({
          where: { clubId_userId: { clubId, userId } },
          data,
        });
      });
    } catch (error) {
      if (error instanceof LastPermissionAdminError) {
        return res.status(400).json({
          error: LAST_PERMISSION_ADMIN_STATUS_ERROR,
          status: 400,
        });
      }
      if (error instanceof MemberNotFoundError) {
        return res.status(404).json({
          error: '회원을 찾을 수 없습니다',
          status: 404,
        });
      }
      if (error instanceof InvalidStatusInputError) {
        return res.status(400).json({ error: error.message, status: 400 });
      }
      throw error;
    }

    // Role과 Status를 enum 타입으로 캐스팅하고 null 값을 undefined로 변환
    const typedMember: ClubMember = {
      ...updatedMember,
      role: updatedMember.role as Role,
      status: updatedMember.status as Status,
      name: updatedMember.name ?? undefined,
      birthDate: updatedMember.birthDate ?? undefined,
      gender: updatedMember.gender ?? undefined,
      localTournamentLevel: updatedMember.localTournamentLevel ?? undefined,
      nationalTournamentLevel:
        updatedMember.nationalTournamentLevel ?? undefined,
      lessonPeriod: updatedMember.lessonPeriod ?? undefined,
      playingPeriod: updatedMember.playingPeriod ?? undefined,
    };

    return res.status(200).json({
      data: { member: typedMember },
      status: 200,
      message: '멤버 상태가 변경되었습니다',
    });
  } catch (error) {
    console.error('Error updating member status:', error);
    return res.status(500).json({
      error: '멤버 상태 변경 중 오류가 발생했습니다',
      status: 500,
    });
  }
});
