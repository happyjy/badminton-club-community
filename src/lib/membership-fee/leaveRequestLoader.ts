import type { LeaveRequestItem } from '@/types/leave-request.types';

import {
  DEFAULT_LEAVE_REQUEST_MAX_MONTHS,
  leaveMonthCount,
} from './leaveRequest';

import type { LeaveRequestRuleInput, YearMonth } from './leaveRequest';
import type {
  LeaveRequest as LeaveRequestRow,
  Prisma,
  PrismaClient,
} from '@prisma/client';

type Db = Prisma.TransactionClient | PrismaClient;

/** 휴회 신청 규칙 판정에 필요한 자료를 읽는다. 미리보기·신청·임원 목록이 같이 쓴다 */
export async function loadLeaveRuleContext(
  db: Db,
  clubId: number,
  member: {
    id: number;
    feeObligationStartAt: Date | null;
    feeExcluded: boolean;
  }
): Promise<Omit<LeaveRequestRuleInput, 'start' | 'end'>> {
  const [settings, leaves, pending] = await Promise.all([
    db.clubCustomSettings.findUnique({ where: { clubId } }),
    db.memberLeave.findMany({ where: { clubMemberId: member.id } }),
    db.leaveRequest.findMany({
      where: { clubMemberId: member.id, status: 'PENDING' },
    }),
  ]);
  return {
    maxMonths:
      settings?.leaveRequestMaxMonths ?? DEFAULT_LEAVE_REQUEST_MAX_MONTHS,
    feeStartAt: member.feeObligationStartAt,
    feeExcluded: member.feeExcluded,
    leaves,
    pendingRequests: pending,
  };
}

/** 그 회원이 start~end(양끝 포함) 안에 이미 낸 달 수. 해를 넘는 기간도 센다 */
export async function countPaidInRange(
  db: Db,
  clubMemberId: number,
  start: YearMonth,
  end: YearMonth
): Promise<number> {
  const payments = await db.membershipPayment.findMany({
    where: {
      clubMemberId,
      year: { gte: start.year, lte: end.year },
    },
  });
  const startKey = start.year * 12 + start.month;
  const endKey = end.year * 12 + end.month;
  return payments.filter((p) => {
    const key = p.year * 12 + p.month;
    return key >= startKey && key <= endKey;
  }).length;
}

export function toLeaveRequestItem(row: LeaveRequestRow): LeaveRequestItem {
  return {
    id: row.id,
    startYear: row.startYear,
    startMonth: row.startMonth,
    endYear: row.endYear,
    endMonth: row.endMonth,
    months: leaveMonthCount(
      { year: row.startYear, month: row.startMonth },
      { year: row.endYear, month: row.endMonth }
    ),
    reason: row.reason,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    rejectReason: row.rejectReason,
  };
}
