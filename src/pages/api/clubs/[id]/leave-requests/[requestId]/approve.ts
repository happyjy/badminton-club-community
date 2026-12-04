import { NextApiRequest, NextApiResponse } from 'next';

import { authorizeClubPermission } from '@/lib/clubAuth';
import {
  approveLeaveRequest,
  LeaveRequestError,
  REQUEST_NOT_FOUND_MESSAGE,
} from '@/lib/membership-fee/leaveRequestApproval';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/session';
import type { LeaveApprovalResult } from '@/types/leave-request.types';

/** POST: 휴회 신청을 승인한다. 휴회를 등록하고 기간 안의 납부를 다음 의무월로 옮긴다 (회비 정산 권한자) */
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
      .json({ error: REQUEST_NOT_FOUND_MESSAGE, status: 404 });
  }

  // 회비 정산 영역 확인. 처리한 사람(decidedById)으로 이 회원을 남긴다
  const actor = await authorizeClubPermission(
    res,
    req.user.id,
    clubId,
    'MEMBERSHIP_FEE'
  );
  if (!actor) return;

  try {
    // 행 잠금을 기다리고 조회가 여러 번이라 기본 5초로는 모자랄 수 있다
    const data: LeaveApprovalResult = await prisma.$transaction(
      async (tx) =>
        approveLeaveRequest(tx, { clubId, requestId, deciderId: actor.id }),
      { timeout: 30_000 }
    );

    return res.status(200).json({
      data,
      status: 200,
      message: '휴회를 승인했습니다',
    });
  } catch (error) {
    if (error instanceof LeaveRequestError) {
      return res.status(error.status).json({
        error: error.message,
        status: error.status,
      });
    }
    console.error('Error in leave-requests approve:', error);
    return res.status(500).json({
      error: '처리 중 오류가 발생했습니다',
      status: 500,
    });
  }
});
