import { NextApiRequest, NextApiResponse } from 'next';

import { authorizeClubPermission } from '@/lib/clubAuth';
import {
  comparePermissionMembers,
  toPermissionMember,
} from '@/lib/permissionMember';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/session';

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

  const { id: clubId } = req.query;
  if (!clubId || typeof clubId !== 'string' || Number.isNaN(Number(clubId))) {
    return res.status(400).json({ error: '클럽 ID가 필요합니다', status: 400 });
  }
  const clubIdNumber = Number(clubId);

  const actor = await authorizeClubPermission(
    res,
    req.user.id,
    clubIdNumber,
    'PERMISSION_ADMIN'
  );
  if (!actor) return;

  try {
    const rows = await prisma.clubMember.findMany({
      where: {
        clubId: clubIdNumber,
        status: { in: ['APPROVED', 'ON_LEAVE'] },
        OR: [
          { role: 'ADMIN' },
          { position: { not: null } },
          { permissions: { isEmpty: false } },
        ],
      },
    });
    const members = rows.map(toPermissionMember).sort(comparePermissionMembers);

    return res.status(200).json({
      data: { members },
      status: 200,
      message: '권한 목록을 조회했습니다',
    });
  } catch (error) {
    console.error('Error in permissions list:', error);
    return res.status(500).json({
      error: '권한 목록을 불러오는 중 오류가 발생했습니다',
      status: 500,
    });
  }
});
