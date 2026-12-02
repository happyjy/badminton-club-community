import { NextApiRequest, NextApiResponse } from 'next';

import { authorizeClubPermission } from '@/lib/clubAuth';
import type { PermissionLogField } from '@/lib/permissionChanges';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/session';
import type { PermissionLogItem } from '@/types/clubPermission.types';

const LOG_LIMIT = 20;

export default withAuth(async function handler(
  req: NextApiRequest & { user: { id: number } },
  res: NextApiResponse
) {
  if (req.method !== 'GET') {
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
    const rows = await prisma.clubPermissionLog.findMany({
      where: { clubId: clubIdNumber, targetMemberId: targetId },
      // 한 번의 저장은 createdAt이 같으니 id가 큰 것(나중에 쓴 것)을 앞에 둔다
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: LOG_LIMIT,
    });

    const actorIds = Array.from(
      new Set(
        rows
          .map((row) => row.actorMemberId)
          .filter((value): value is number => value !== null)
      )
    );
    const actors = actorIds.length
      ? await prisma.clubMember.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, name: true },
        })
      : [];
    const nameById = new Map(actors.map((a) => [a.id, a.name]));

    const logs: PermissionLogItem[] = rows.map((row) => ({
      id: row.id,
      field: row.field as PermissionLogField,
      before: row.before,
      after: row.after,
      createdAt: row.createdAt.toISOString(),
      actorName:
        row.actorMemberId === null
          ? null
          : (nameById.get(row.actorMemberId) ?? null),
    }));

    return res.status(200).json({
      data: { logs },
      status: 200,
      message: '권한 변경 기록을 조회했습니다',
    });
  } catch (error) {
    console.error('Error in permission logs:', error);
    return res.status(500).json({
      error: '권한 변경 기록을 불러오는 중 오류가 발생했습니다',
      status: 500,
    });
  }
});
