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

/** start~end(양끝 포함) 안의 납부 건수. 해를 넘는 기간도 센다 */
function countInRange(
  payments: YearMonth[],
  start: YearMonth,
  end: YearMonth
): number {
  const startKey = start.year * 12 + start.month;
  const endKey = end.year * 12 + end.month;
  return payments.filter((p) => {
    const key = p.year * 12 + p.month;
    return key >= startKey && key <= endKey;
  }).length;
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
  return countInRange(payments, start, end);
}

/** 신청마다 그 기간 안에 낸 납부 건수 (신청 id → 건수). 신청이 몇 건이어도 조회는 한 번이다 */
export async function countPaidByRequest(
  db: Db,
  requests: LeaveRequestRow[]
): Promise<Map<number, number>> {
  if (requests.length === 0) return new Map();

  const payments = await db.membershipPayment.findMany({
    where: {
      clubMemberId: { in: [...new Set(requests.map((r) => r.clubMemberId))] },
      year: {
        gte: Math.min(...requests.map((r) => r.startYear)),
        lte: Math.max(...requests.map((r) => r.endYear)),
      },
    },
    select: { clubMemberId: true, year: true, month: true },
  });
  const paymentsOf = new Map<number, YearMonth[]>();
  for (const payment of payments) {
    const own = paymentsOf.get(payment.clubMemberId) ?? [];
    own.push(payment);
    paymentsOf.set(payment.clubMemberId, own);
  }

  return new Map(
    requests.map((r) => [
      r.id,
      countInRange(
        paymentsOf.get(r.clubMemberId) ?? [],
        { year: r.startYear, month: r.startMonth },
        { year: r.endYear, month: r.endMonth }
      ),
    ])
  );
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
