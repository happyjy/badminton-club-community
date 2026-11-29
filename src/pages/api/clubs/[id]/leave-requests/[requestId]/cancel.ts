import { NextApiRequest, NextApiResponse } from 'next';

import { ClubAuthError, requireClubMember } from '@/lib/clubAuth';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/session';

/** POST: 내 대기 중인 휴회 신청을 취소한다 */
export default withAuth(async function handler(
  req: NextApiRequest & { user: { id: number } },
  res: NextApiResponse
) {
  if (req.method !== 'POST') {
    return res.status(405).json({
      error: '허용되지 않는 메소드입니다',
      status: 405,
    });
  }

  const clubId = Number(req.query.id);
  if (!Number.isInteger(clubId) || clubId < 1) {
    return res.status(400).json({ error: '클럽 ID가 필요합니다', status: 400 });
  }
  const requestId = Number(req.query.requestId);
  if (!Number.isInteger(requestId) || requestId < 1) {
    return res
      .status(404)
      .json({ error: '신청을 찾을 수 없습니다', status: 404 });
  }

  try {
    const me = await requireClubMember(req.user.id, clubId);

    const request = await prisma.leaveRequest.findFirst({
      where: { id: requestId, clubMemberId: me.id },
    });
    if (!request) {
      return res
        .status(404)
        .json({ error: '신청을 찾을 수 없습니다', status: 404 });
    }

    // 상태 조건을 다시 걸어 그 사이 임원이 처리한 신청을 덮지 않는다
    const result = await prisma.leaveRequest.updateMany({
      where: { id: requestId, clubMemberId: me.id, status: 'PENDING' },
      data: { status: 'CANCELED', decidedAt: new Date() },
    });
    if (result.count === 0) {
      return res
        .status(400)
        .json({ error: '이미 처리된 신청입니다', status: 400 });
    }

    return res.status(200).json({
      data: { id: requestId },
      status: 200,
      message: '휴회 신청을 취소했습니다',
    });
  } catch (error) {
    if (error instanceof ClubAuthError) {
      return res.status(error.status).json({
        error: error.message,
        status: error.status,
      });
    }
    console.error('Error in leave-requests cancel:', error);
    return res.status(500).json({
      error: '처리 중 오류가 발생했습니다',
      status: 500,
    });
  }
});
