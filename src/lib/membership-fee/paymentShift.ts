import { isMonthExempt } from './exemption';
import { isMonthObligated, type LeavePeriod } from './feeObligation';

import type { PlannerContext } from './confirmPlanner';

/**
 * 납부월 이월.
 *
 * 회비를 낸 뒤에 그 달이 휴회가 되거나(“4월 병가, 5월로 이월”), 탈퇴·시작월 변경으로
 * 의무가 없어지면 그 납부는 주인 없는 달에 걸려 있다. 다음 미납 의무월로 옮긴다.
 */

type YM = { year: number; month: number };

export type ShiftContext = Pick<
  PlannerContext,
  'memberStartAtMap' | 'memberLeftAtMap' | 'leaveMap' | 'exemptionsByMember'
> & { paidByMember: Map<number, YM[]> };

/** 이보다 멀리는 찾지 않는다 (탈퇴 회원·종료 없는 휴회에서 끝없이 돌지 않게) */
const MAX_MONTHS_AHEAD = 24;

const index = (ym: YM) => ym.year * 12 + ym.month;
const next = ({ year, month }: YM): YM =>
  month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };

function isObligated(ctx: ShiftContext, memberId: number, ym: YM): boolean {
  return isMonthObligated(
    ym.year,
    ym.month,
    ctx.memberStartAtMap.get(memberId) ?? null,
    ctx.leaveMap.get(memberId) ?? [],
    ctx.memberLeftAtMap.get(memberId) ?? null
  );
}

/** `from` 다음의 첫 미납 의무월. 없으면 null */
export function nextShiftTarget(
  ctx: ShiftContext,
  memberId: number,
  from: YM
): YM | null {
  const paid = new Set((ctx.paidByMember.get(memberId) ?? []).map(index));
  let candidate = from;
  for (let i = 0; i < MAX_MONTHS_AHEAD; i++) {
    candidate = next(candidate);
    if (
      isObligated(ctx, memberId, candidate) &&
      !isMonthExempt(
        ctx.exemptionsByMember.get(memberId),
        candidate.year,
        candidate.month
      ) &&
      !paid.has(index(candidate))
    ) {
      return candidate;
    }
  }
  return null;
}

export interface ShiftablePayment extends YM {
  id: string;
  clubMemberId: number;
}

export interface ShiftPlan<T extends ShiftablePayment> {
  moves: { payment: T; to: YM }[];
  failed: { paymentId: string; reason: string }[];
}

/**
 * 납부를 옮길 달을 정한다. 같은 회원·같은 연월의 납부(부족분 충당으로 나뉜 여러 건)는
 * 한 묶음으로 같은 달에 함께 옮긴다. 앞 달의 묶음부터 차례로 정해,
 * 같은 회원의 다른 달 납부가 같은 달로 몰리지 않게 한다.
 */
export function planPaymentShifts<T extends ShiftablePayment>(
  ctx: ShiftContext,
  payments: T[]
): ShiftPlan<T> {
  const paidByMember = new Map(
    [...ctx.paidByMember].map(([memberId, months]) => [memberId, [...months]])
  );
  const working: ShiftContext = { ...ctx, paidByMember };
  const plan: ShiftPlan<T> = { moves: [], failed: [] };

  const groups = new Map<string, T[]>();
  for (const payment of payments) {
    const key = `${payment.clubMemberId}-${payment.year}-${payment.month}`;
    groups.set(key, [...(groups.get(key) ?? []), payment]);
  }
  const ordered = [...groups.values()].sort(
    (a, b) => index(a[0]) - index(b[0])
  );

  for (const group of ordered) {
    const [first] = group;
    const failGroup = (reason: string) => {
      for (const payment of group) {
        plan.failed.push({ paymentId: payment.id, reason });
      }
    };

    if (isObligated(working, first.clubMemberId, first)) {
      failGroup('의무가 있는 달의 납부는 옮길 수 없습니다');
      continue;
    }
    const to = nextShiftTarget(working, first.clubMemberId, first);
    if (!to) {
      failGroup('옮길 의무월이 없습니다');
      continue;
    }
    for (const payment of group) plan.moves.push({ payment, to });
    paidByMember.set(first.clubMemberId, [
      ...(paidByMember.get(first.clubMemberId) ?? []),
      to,
    ]);
  }

  return plan;
}

/** 의무가 없는 달(휴회·가입 전·탈퇴 후)에 걸려 있는 납부 */
export function findOrphanPayments<T extends YM>(
  member: {
    feeObligationStartAt: Date | null;
    leftAt: Date | null;
    leavePeriods: LeavePeriod[];
  },
  payments: T[]
): T[] {
  return payments.filter(
    (payment) =>
      !isMonthObligated(
        payment.year,
        payment.month,
        member.feeObligationStartAt,
        member.leavePeriods,
        member.leftAt
      )
  );
}
