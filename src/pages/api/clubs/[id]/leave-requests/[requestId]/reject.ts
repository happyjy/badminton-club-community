import { NextApiRequest, NextApiResponse } from 'next';

import { authorizeClubPermission } from '@/lib/clubAuth';
import {
  findClubLeaveRequest,
  LeaveRequestError,
  REQUEST_ALREADY_DECIDED_MESSAGE,
  REQUEST_NOT_FOUND_MESSAGE,
} from '@/lib/membership-fee/leaveRequestApproval';
import { toLeaveRequestItem } from '@/lib/membership-fee/leaveRequestLoader';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/session';
import { leaveRequestRejectSchema } from '@/schemas/leave-request.schema';

/** POST: 대기 중인 휴회 신청을 사유와 함께 거절한다 (회비 정산 권한자) */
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
    const parseResult = leaveRequestRejectSchema.safeParse(req.body ?? {});
    if (!parseResult.success) {
      return res.status(400).json({
        error: parseResult.error.errors[0].message,
        status: 400,
      });
    }

    await findClubLeaveRequest(prisma, clubId, requestId);

    // 상태 조건을 다시 걸어 그 사이 처리되거나 취소된 신청을 덮지 않는다
    const { count } = await prisma.leaveRequest.updateMany({
      where: { id: requestId, status: 'PENDING' },
      data: {
        status: 'REJECTED',
        rejectReason: parseResult.data.reason,
        decidedById: actor.id,
        decidedAt: new Date(),
      },
    });
    if (count === 0) {
      throw new LeaveRequestError(REQUEST_ALREADY_DECIDED_MESSAGE);
    }

    const { request } = await findClubLeaveRequest(prisma, clubId, requestId);
    return res.status(200).json({
      data: { request: toLeaveRequestItem(request) },
      status: 200,
      message: '휴회 신청을 거절했습니다',
    });
  } catch (error) {
    if (error instanceof LeaveRequestError) {
      return res.status(error.status).json({
        error: error.message,
        status: error.status,
      });
    }
    console.error('Error in leave-requests reject:', error);
    return res.status(500).json({
      error: '처리 중 오류가 발생했습니다',
      status: 500,
    });
  }
});
