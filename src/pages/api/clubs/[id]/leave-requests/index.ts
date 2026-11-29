import { NextApiRequest, NextApiResponse } from 'next';

import { ClubAuthError, requireClubMember } from '@/lib/clubAuth';
import {
  leaveRequestBlockReason,
  parseYearMonth,
} from '@/lib/membership-fee/leaveRequest';
import {
  countPaidInRange,
  loadLeaveRuleContext,
  toLeaveRequestItem,
} from '@/lib/membership-fee/leaveRequestLoader';
import { notifyLeaveRequested } from '@/lib/membership-fee/leaveRequestNotify';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/session';
import { leaveRequestCreateSchema } from '@/schemas/leave-request.schema';

/** 트랜잭션 안에서 규칙에 걸렸을 때 던져 롤백하고 400으로 돌려보낸다 */
class LeaveRuleError extends Error {}

/** POST: 휴회 신청. 임원 목록(GET)은 임원 API가 따로 더한다 */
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

  try {
    const me = await requireClubMember(req.user.id, clubId);

    const parseResult = leaveRequestCreateSchema.safeParse(req.body ?? {});
    if (!parseResult.success) {
      return res.status(400).json({
        error: parseResult.error.errors[0].message,
        status: 400,
      });
    }
    const { reason } = parseResult.data;
    const start = parseYearMonth(parseResult.data.start);
    const end = parseYearMonth(parseResult.data.end);
    if (!start || !end) {
      return res.status(400).json({
        error: '연월을 확인해주세요',
        status: 400,
      });
    }

    const created = await prisma.$transaction(async (tx) => {
      // 같은 회원이 동시에 두 번 신청해도 겹침 검사가 어긋나지 않게 행을 잠근다
      await tx.$queryRaw`SELECT "id" FROM "ClubMember" WHERE "id" = ${me.id} FOR UPDATE`;
      const member = await tx.clubMember.findUnique({
        where: { id: me.id },
        select: { id: true, feeObligationStartAt: true, feeExcluded: true },
      });
      if (!member)
        throw new ClubAuthError('클럽 회원만 이용할 수 있습니다.', 403);

      const context = await loadLeaveRuleContext(tx, clubId, member);
      const blocked = leaveRequestBlockReason({ ...context, start, end });
      if (blocked) throw new LeaveRuleError(blocked);

      const row = await tx.leaveRequest.create({
        data: {
          clubMemberId: member.id,
          startYear: start.year,
          startMonth: start.month,
          endYear: end.year,
          endMonth: end.month,
          reason,
        },
      });
      return {
        row,
        paidCount: await countPaidInRange(tx, member.id, start, end),
      };
    });

    // 알림은 신청이 저장된 뒤의 일이다. 실패해도 신청은 그대로 둔다
    try {
      await notifyLeaveRequested({
        prisma,
        host: req.headers.host,
        clubId,
        requesterClubMemberId: me.id,
        memberName: me.name ?? '회원',
        start,
        end,
        reason,
        paidCount: created.paidCount,
      });
    } catch (notifyError) {
      console.error('휴회 신청 알림 실패:', notifyError);
    }

    return res.status(200).json({
      data: { request: toLeaveRequestItem(created.row) },
      status: 200,
      message: '휴회를 신청했습니다',
    });
  } catch (error) {
    if (error instanceof ClubAuthError) {
      return res.status(error.status).json({
        error: error.message,
        status: error.status,
      });
    }
    if (error instanceof LeaveRuleError) {
      return res.status(400).json({ error: error.message, status: 400 });
    }
    console.error('Error in leave-requests POST:', error);
    return res.status(500).json({
      error: '처리 중 오류가 발생했습니다',
      status: 500,
    });
  }
});
