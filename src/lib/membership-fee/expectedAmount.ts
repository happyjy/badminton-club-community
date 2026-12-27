import {
  type CoupleHistoryRow,
  wasCoupleAt,
  yearMonthToStartedAt,
} from './coupleHistory';
import { type ExemptionPeriod, isMonthExempt } from './exemption';
import { isMonthObligated, type LeavePeriod } from './feeObligation';
import { ratesForYear } from './feeRates';

import type { FeeRateSettings } from './transactionClassifier';

/** 칸마다 내야 할 금액을 정하는 데 필요한 맥락. `PlannerContext`가 그대로 들어맞는다 */
export interface ExpectationContext {
  ratesByYear: Map<number, FeeRateSettings>;
  coupleHistories: CoupleHistoryRow[];
  memberStartAtMap: Map<number, Date | null>;
  memberLeftAtMap: Map<number, Date | null>;
  leaveMap: Map<number, LeavePeriod[]>;
  exemptionsByMember: Map<number, ExemptionPeriod[]>;
}

export interface MonthExpectation {
  /** 완납 기준. 부부 몫이면 부부 월 단가의 절반(내림) */
  due: number;
  /** 같은 달에 넣을 수 있는 최대 금액. 늘 일반 월 단가 */
  cap: number;
  isCoupleShare: boolean;
}

/**
 * 한 회원의 한 달에 내야 할 금액(`due`)과 넣을 수 있는 한도(`cap`).
 * 회원 본인의 의무·면제는 보지 않는다. 부르는 쪽이 의무이고 면제가 아닌 달에만 부른다.
 * 배우자가 그 달 휴회·면제·탈퇴면 부부 몫이 아니라 일반 단가다.
 */
export function monthExpectation(
  ctx: ExpectationContext,
  memberId: number,
  ym: { year: number; month: number }
): MonthExpectation | null {
  const picked = ratesForYear(ctx, ym.year);
  if (!picked) return null;
  const { regularMonthly, coupleMonthly } = picked.rates;

  const couple = wasCoupleAt(
    memberId,
    yearMonthToStartedAt(ym.year, ym.month),
    ctx.coupleHistories
  );
  const partnerPays =
    couple.isCouple &&
    isMonthObligated(
      ym.year,
      ym.month,
      ctx.memberStartAtMap.get(couple.partnerId) ?? null,
      ctx.leaveMap.get(couple.partnerId) ?? [],
      ctx.memberLeftAtMap.get(couple.partnerId) ?? null
    ) &&
    !isMonthExempt(
      ctx.exemptionsByMember.get(couple.partnerId),
      ym.year,
      ym.month
    );

  return partnerPays
    ? {
        due: Math.floor(coupleMonthly / 2),
        cap: regularMonthly,
        isCoupleShare: true,
      }
    : { due: regularMonthly, cap: regularMonthly, isCoupleShare: false };
}

/**
 * 한 칸이 부족이면 남은 금액(`due − 월납 합`), 아니면 null.
 * 회비 현황의 부족 칸(`buildMemberYearStatus`)과 입금 추천의 부족한 달(`shortfallMonths`)이 함께 쓴다.
 * 연납이 있는 달은 금액과 상관없이 완납이다. 의무·면제·휴회는 부르는 쪽이 거른다.
 */
export function monthShortfall(input: {
  monthlySum: number;
  hasAnnual: boolean;
  due: number;
}): number | null {
  if (input.hasAnnual) return null;
  return input.monthlySum < input.due ? input.due - input.monthlySum : null;
}
