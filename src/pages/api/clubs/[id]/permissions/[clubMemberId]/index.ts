import { NextApiRequest, NextApiResponse } from 'next';

import {
  isClubPermission,
  isClubPosition,
  normalizePermissions,
} from '@/constants/clubPermissions';
import { APPROVED_STATUS, authorizeClubPermission } from '@/lib/clubAuth';
import {
  countOtherPermissionAdmins,
  diffAccess,
  LAST_PERMISSION_ADMIN_ERROR,
  lockPermissionAdmins,
  writePermissionLogs,
} from '@/lib/permissionChanges';
import { toPermissionMember } from '@/lib/permissionMember';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/session';
import { updateMemberAccessSchema } from '@/schemas/clubPermission.schema';
import { Role } from '@/types/enums';

/** 저장 뒤 권한 관리를 가진 사람이 0명이 되면 트랜잭션을 되돌리는 신호 */
class LastPermissionAdminError extends Error {}

/** 잠근 뒤 다시 읽었더니 대상이 없거나 승인·휴가가 아닐 때 트랜잭션을 되돌리는 신호 */
class MemberNotFoundError extends Error {}

/** 잠근 뒤 다시 읽은 대상에게 목록 밖 직책을 보냈을 때 트랜잭션을 되돌리는 신호 */
class InvalidPositionError extends Error {}

export default withAuth(async function handler(
  req: NextApiRequest & { user: { id: number } },
  res: NextApiResponse
) {
  if (req.method !== 'PUT') {
    return res.status(405).json({
      error: '허용되지 않는 메소드입니다',
      status: 405,
    });
  }

  const { id: clubId, clubMemberId } = req.query;
  if (!clubId || typeof clubId !== 'string' || Number.isNaN(Number(clubId))) {
    return res.status(400).json({ error: '클럽 ID가 필요합니다', status: 400 });
  }
  if (
    !clubMemberId ||
    typeof clubMemberId !== 'string' ||
    Number.isNaN(Number(clubMemberId))
  ) {
    return res.status(400).json({ error: '회원 ID가 필요합니다', status: 400 });
  }
  const clubIdNumber = Number(clubId);
  const targetId = Number(clubMemberId);

  const actor = await authorizeClubPermission(
    res,
    req.user.id,
    clubIdNumber,
    'PERMISSION_ADMIN'
  );
  if (!actor) return;

  try {
    const parseResult = updateMemberAccessSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: parseResult.error.errors[0].message,
        status: 400,
      });
    }
    const { position, isAdmin, permissions } = parseResult.data;

    const targetWhere = {
      id: targetId,
      clubId: clubIdNumber,
      status: { in: [APPROVED_STATUS, 'ON_LEAVE'] },
    };
    // 이른 404를 위한 미리 보기. 실제 판단은 잠근 뒤 트랜잭션 안에서 다시 읽은 값으로 한다.
    const preview = await prisma.clubMember.findFirst({ where: targetWhere });
    if (!preview) {
      return res
        .status(404)
        .json({ error: '회원을 찾을 수 없습니다', status: 404 });
    }

    // 이미 저장된 옛 직책은 그대로 보내면 통과한다
    if (
      position !== null &&
      !isClubPosition(position) &&
      position !== (preview.position ?? null)
    ) {
      return res
        .status(400)
        .json({ error: '직책을 목록에서 골라주세요', status: 400 });
    }
    if (!permissions.every(isClubPermission)) {
      return res
        .status(400)
        .json({ error: '알 수 없는 권한입니다', status: 400 });
    }

    const nextPermissions = normalizePermissions(permissions);
    const nextRole = isAdmin ? Role.ADMIN : Role.MEMBER;

    let saved;
    try {
      saved = await prisma.$transaction(async (tx) => {
        await lockPermissionAdmins(tx, clubIdNumber, targetId);

        const target = await tx.clubMember.findFirst({ where: targetWhere });
        if (!target) throw new MemberNotFoundError();

        if (
          position !== null &&
          !isClubPosition(position) &&
          position !== (target.position ?? null)
        ) {
          throw new InvalidPositionError();
        }

        const targetKeepsPermissionAdmin =
          target.status === APPROVED_STATUS &&
          nextPermissions.includes('PERMISSION_ADMIN');
        const others = await countOtherPermissionAdmins(
          tx,
          clubIdNumber,
          target.id
        );
        if (others + (targetKeepsPermissionAdmin ? 1 : 0) < 1) {
          throw new LastPermissionAdminError();
        }

        const updated = await tx.clubMember.update({
          where: { id: target.id },
          data: {
            role: nextRole,
            position,
            permissions: nextPermissions,
          },
        });

        await writePermissionLogs(tx, {
          clubId: clubIdNumber,
          targetMemberId: target.id,
          actorMemberId: actor.id,
          entries: diffAccess(
            {
              role: target.role,
              position: target.position ?? null,
              permissions: target.permissions,
            },
            { role: nextRole, position, permissions: nextPermissions }
          ),
        });

        return updated;
      });
    } catch (error) {
      if (error instanceof LastPermissionAdminError) {
        return res
          .status(400)
          .json({ error: LAST_PERMISSION_ADMIN_ERROR, status: 400 });
      }
      if (error instanceof MemberNotFoundError) {
        return res
          .status(404)
          .json({ error: '회원을 찾을 수 없습니다', status: 404 });
      }
      if (error instanceof InvalidPositionError) {
        return res
          .status(400)
          .json({ error: '직책을 목록에서 골라주세요', status: 400 });
      }
      throw error;
    }

    return res.status(200).json({
      data: { member: toPermissionMember(saved) },
      status: 200,
      message: '권한을 저장했습니다',
    });
  } catch (error) {
    console.error('Error in permission update:', error);
    return res.status(500).json({
      error: '권한을 저장하는 중 오류가 발생했습니다',
      status: 500,
    });
  }
});
