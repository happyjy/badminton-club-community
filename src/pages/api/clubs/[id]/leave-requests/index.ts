import { NextApiRequest, NextApiResponse } from 'next';

import {
  ClubAuthError,
  requireClubAdmin,
  requireClubMember,
} from '@/lib/clubAuth';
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
import type { AdminLeaveRequestItem } from '@/types/leave-request.types';

import type { LeaveRequestStatus } from '@prisma/client';

type AuthedRequest = NextApiRequest & { user: { id: number } };

/** 트랜잭션 안에서 규칙에 걸렸을 때 던져 롤백하고 400으로 돌려보낸다 */
class LeaveRuleError extends Error {}

/**
 * GET ?status=pending|decided: 휴회 신청 목록 (임원)
 * POST: 휴회 신청 (회원)
 */
export default withAuth(async function handler(
  req: AuthedRequest,
  res: NextApiResponse
) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({
      error: '허용되지 않는 메소드입니다',
      status: 405,
    });
  }

  const clubId = Number(req.query.id);
  if (!Number.isInteger(clubId) || clubId < 1) {
    return res.status(400).json({ error: '클럽 ID가 필요합니다', status: 400 });
  }

  return req.method === 'GET'
    ? listRequests(req, res, clubId)
    : createRequest(req, res, clubId);
});

/** 임원 목록의 보기. 대기와 처리됨(승인·거절·취소) */
const VIEW_STATUSES = new Map<unknown, LeaveRequestStatus[]>([
  ['pending', ['PENDING']],
  ['decided', ['APPROVED', 'REJECTED', 'CANCELED']],
]);

/** 임원이 보는 목록. 대기는 신청일 순, 처리됨은 처리일 최근 순 */
async function listRequests(
  req: AuthedRequest,
  res: NextApiResponse,
  clubId: number
) {
  try {
    await requireClubAdmin(req.user.id, clubId);

    const view = req.query.status;
    const statuses = VIEW_STATUSES.get(view);
    if (!statuses) {
      return res
        .status(400)
        .json({ error: '보기 값을 확인해주세요', status: 400 });
    }

    const members = await prisma.clubMember.findMany({
      where: { clubId },
      select: { id: true, userId: true, name: true },
    });
    const memberById = new Map(members.map((member) => [member.id, member]));
    const rows = await prisma.leaveRequest.findMany({
      where: {
        clubMemberId: { in: [...memberById.keys()] },
        status: { in: statuses },
      },
    });

    const time = (date: Date | null) => (date ? date.getTime() : 0);
    const sorted =
      view === 'pending'
        ? rows.sort(
            (a, b) => time(a.createdAt) - time(b.createdAt) || a.id - b.id
          )
        : rows.sort(
            (a, b) => time(b.decidedAt) - time(a.decidedAt) || b.id - a.id
          );

    const requests: AdminLeaveRequestItem[] = [];
    for (const row of sorted) {
      const member = memberById.get(row.clubMemberId);
      if (!member) continue;
      requests.push({
        ...toLeaveRequestItem(row),
        userId: member.userId,
        memberName: member.name,
        paidCount: await countPaidInRange(
          prisma,
          member.id,
          { year: row.startYear, month: row.startMonth },
          { year: row.endYear, month: row.endMonth }
        ),
        decidedByName:
          row.decidedById == null
            ? null
            : (memberById.get(row.decidedById)?.name ?? null),
      });
    }

    return res.status(200).json({
      data: { requests },
      status: 200,
      message: '조회했습니다',
    });
  } catch (error) {
    if (error instanceof ClubAuthError) {
      return res.status(error.status).json({
        error: error.message,
        status: error.status,
      });
    }
    console.error('Error in leave-requests GET:', error);
    return res.status(500).json({
      error: '처리 중 오류가 발생했습니다',
      status: 500,
    });
  }
}

/** 회원이 자기 휴회를 신청한다 */
async function createRequest(
  req: AuthedRequest,
  res: NextApiResponse,
  clubId: number
) {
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
}
