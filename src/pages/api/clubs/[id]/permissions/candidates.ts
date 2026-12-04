import { NextApiRequest, NextApiResponse } from 'next';

import { APPROVED_STATUS, authorizeClubPermission } from '@/lib/clubAuth';
import { toPermissionMember } from '@/lib/permissionMember';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/session';

const CANDIDATE_LIMIT = 20;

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
    const q = (typeof req.query.q === 'string' ? req.query.q : '').trim();
    const rows = await prisma.clubMember.findMany({
      where: {
        clubId: clubIdNumber,
        status: APPROVED_STATUS,
        ...(q ? { name: { contains: q } } : {}),
      },
      orderBy: { name: 'asc' },
      take: CANDIDATE_LIMIT,
    });

    return res.status(200).json({
      data: { candidates: rows.map(toPermissionMember) },
      status: 200,
      message: '회원을 검색했습니다',
    });
  } catch (error) {
    console.error('Error in permission candidates:', error);
    return res.status(500).json({
      error: '회원을 검색하는 중 오류가 발생했습니다',
      status: 500,
    });
  }
});
