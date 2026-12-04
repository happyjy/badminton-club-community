import { NextApiRequest, NextApiResponse } from 'next';

import { ClubAuthError, requireClubMember } from '@/lib/clubAuth';
import {
  leaveMonthCount,
  leaveRequestBlockReason,
  parseYearMonth,
} from '@/lib/membership-fee/leaveRequest';
import {
  countPaidInRange,
  loadLeaveRuleContext,
} from '@/lib/membership-fee/leaveRequestLoader';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/session';
import type { LeaveRequestPreview } from '@/types/leave-request.types';

/** GET ?start=&end=: 신청 전에 개월 수·이미 낸 달 수·막히는 사유를 보여 준다. 저장하지 않는다 */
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

  const clubId = Number(req.query.id);
  if (!Number.isInteger(clubId) || clubId < 1) {
    return res.status(400).json({ error: '클럽 ID가 필요합니다', status: 400 });
  }

  const start = parseYearMonth(req.query.start);
  const end = parseYearMonth(req.query.end);
  if (!start || !end) {
    return res.status(400).json({ error: '연월을 확인해주세요', status: 400 });
  }

  try {
    const me = await requireClubMember(req.user.id, clubId);
    const member = await prisma.clubMember.findUnique({
      where: { clubId_userId: { clubId, userId: req.user.id } },
    });
    if (!member) {
      return res.status(403).json({
        error: '클럽 회원만 이용할 수 있습니다.',
        status: 403,
      });
    }

    const context = await loadLeaveRuleContext(prisma, clubId, {
      id: me.id,
      feeObligationStartAt: member.feeObligationStartAt,
      feeExcluded: member.feeExcluded,
    });
    const data: LeaveRequestPreview = {
      months: leaveMonthCount(start, end),
      paidCount: await countPaidInRange(prisma, me.id, start, end),
      error: leaveRequestBlockReason({ ...context, start, end }),
    };
    return res.status(200).json({ data, status: 200, message: '조회했습니다' });
  } catch (error) {
    if (error instanceof ClubAuthError) {
      return res.status(error.status).json({
        error: error.message,
        status: error.status,
      });
    }
    console.error('Error in leave-requests/preview:', error);
    return res.status(500).json({
      error: '처리 중 오류가 발생했습니다',
      status: 500,
    });
  }
});
