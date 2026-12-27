import { isMonthExempt } from './exemption';
import {
  type ExpectationContext,
  monthExpectation,
  monthShortfall,
} from './expectedAmount';
import { isMonthObligated } from './feeObligation';
import { kstYearMonth } from './kst';
import { prepayCheckReason } from './monthAssigner';

import type { PaidMonth } from './confirmPlanner';

/**
 * 회원의 부족한 달을 찾고, 입금이 그 달을 채우는지 계획한다 (스펙 5.3).
 *
 * 부족한 달은 회비 현황의 "부족" 칸(`buildMemberYearStatus`의 PARTIAL)과 같은 규칙으로 고른다.
 * 표에 "부족 N원"으로 보이는 달이 곧 확정이 채우려는 달이어야 하기 때문이다.
 */

type YM = { year: number; month: number };

export type ShortfallContext = ExpectationContext & {
  paidByMember: Map<number, PaidMonth[]>;
};

export interface ShortfallMonth {
  ym: YM;
  /** 내야 할 금액 − 그 달 월납 합 */
  remaining: number;
  /** 그 달에 넣을 수 있는 한도 (일반 월 단가) */
  cap: number;
  /**
   * 그 달에 더 넣을 수 있는 금액 (한도 − 월납 합).
   * 일반 회원은 `remaining`과 같고, 부부 몫인 달은 한도가 부부 몫보다 커서 그보다 크다.
   */
  room: number;
}

const won = (amount: number) => `${amount.toLocaleString('ko-KR')}원`;
const monthIndex = (ym: YM) => ym.year * 12 + ym.month;
const label = (ym: YM) => `${ym.year}년 ${ym.month}월`;

function isObligated(ctx: ShortfallContext, memberId: number, ym: YM) {
  return isMonthObligated(
    ym.year,
    ym.month,
    ctx.memberStartAtMap.get(memberId) ?? null,
    ctx.leaveMap.get(memberId) ?? [],
    ctx.memberLeftAtMap.get(memberId) ?? null
  );
}

/**
 * 월납 합이 내야 할 금액(`due`)보다 적은 달을 이른 달부터 돌려준다.
 * 금액 규칙(연납 달은 완납, 월납 합 < due면 부족)은 회비 현황과 같은 `monthShortfall`이다.
 * 의무가 없는 달, 면제인 달은 뺀다.
 * 금액을 모르는 납부가 있는 달도 뺀다 (얼마를 냈는지 모르면 부족이라고 할 수 없다).
 */
export function shortfallMonths(
  ctx: ShortfallContext,
  memberId: number
): ShortfallMonth[] {
  const byMonth = new Map<
    number,
    { ym: YM; monthly: number; hasAnnual: boolean; amountKnown: boolean }
  >();
  for (const paid of ctx.paidByMember.get(memberId) ?? []) {
    const key = monthIndex(paid);
    const entry = byMonth.get(key) ?? {
      ym: { year: paid.year, month: paid.month },
      monthly: 0,
      hasAnnual: false,
      amountKnown: true,
    };
    if (paid.period === 'ANNUAL') entry.hasAnnual = true;
    else if (paid.amount == null) entry.amountKnown = false;
    else entry.monthly += paid.amount;
    byMonth.set(key, entry);
  }

  const result: ShortfallMonth[] = [];
  const months = [...byMonth.values()].sort(
    (a, b) => monthIndex(a.ym) - monthIndex(b.ym)
  );
  for (const { ym, monthly, hasAnnual, amountKnown } of months) {
    if (!amountKnown || !isObligated(ctx, memberId, ym)) continue;
    if (isMonthExempt(ctx.exemptionsByMember.get(memberId), ym.year, ym.month))
      continue;
    const expectation = monthExpectation(ctx, memberId, ym);
    if (!expectation) continue;
    const remaining = monthShortfall({
      monthlySum: monthly,
      hasAnnual,
      due: expectation.due,
    });
    if (remaining != null) {
      result.push({
        ym,
        remaining,
        cap: expectation.cap,
        room: expectation.cap - monthly,
      });
    }
  }
  return result;
}

/** `after` 다음 달부터 `lastYear` 12월까지, 의무이고 납부가 없는 달을 `count`개까지 */
function emptyObligatedMonthsAfter(
  ctx: ShortfallContext,
  memberId: number,
  after: YM,
  count: number,
  lastYear: number
): YM[] {
  const paid = new Set(
    (ctx.paidByMember.get(memberId) ?? []).map((ym) => monthIndex(ym))
  );
  const found: YM[] = [];
  for (let year = after.year; year <= lastYear; year++) {
    const first = year === after.year ? after.month + 1 : 1;
    for (let month = first; month <= 12; month++) {
      if (found.length === count) return found;
      const ym = { year, month };
      if (isObligated(ctx, memberId, ym) && !paid.has(monthIndex(ym))) {
        found.push(ym);
      }
    }
  }
  return found;
}

export type ShortfallFillPlan =
  | {
      kind: 'fill';
      /** 채우는 부족한 달 (가장 이른 부족한 달) */
      target: ShortfallMonth;
      selections: YM[];
      /** selections와 같은 순서의 칸별 금액 */
      amounts: number[];
      reviewReasons: string[];
    }
  | {
      kind: 'notice';
      /** 검토로 만들지 않는 안내 */
      notice: string;
    };

/**
 * 회원 1명의 입금이 가장 이른 부족한 달 `S`를 채우는지 본다. 부족한 달이 없으면 null이다.
 * - 입금 = 남은 금액: `S`에 넣는다.
 * - 입금 < 남은 금액: `S`에 넣고 덜 채운다는 검토 사유를 단다.
 * - 입금 = 남은 자리(한도 − 월납 합): `S`에 한도까지 넣는다. 부부 몫인 달에서만 남은 금액과 다르다
 *   (예: 부부 회원이 20,000원을 낸 달에 5,000원 — 부부 몫으로는 2,500원, 한도로는 5,000원이 남았다).
 * - 입금 = 남은 금액 + 단가 × k: `S`를 채우고 그다음 빈 의무월 k개에 단가씩 넣는다.
 *   그 첫 달이 거래월보다 멀면 평소 배정(`assignMonths`)과 같이 선납이 맞는지 확인하게 한다.
 * - 그 밖: 채우지 않고 `S`가 부족하다는 안내만 돌려준다 (배정은 지금 규칙대로).
 *   연납 금액(`period = 'ANNUAL'`)은 위 셋에 맞아도 연납으로 두고 안내만 한다.
 *
 * `rate`는 거래일 해의 일반 월 단가다. 빈 의무월은 `assignMonths`와 같이 거래일의 다음 해까지 찾는다.
 */
export function planShortfallFill(
  ctx: ShortfallContext,
  params: {
    memberId: number;
    feeAmount: number;
    period: 'MONTHLY' | 'ANNUAL';
    rate: number;
    txDate: Date;
  }
): ShortfallFillPlan | null {
  const { memberId, feeAmount, period, rate, txDate } = params;
  // 회비가 0원인 건(전부 회비가 아닌 금액)은 채울 돈이 없다
  if (feeAmount <= 0) return null;
  const [target] = shortfallMonths(ctx, memberId);
  if (!target) return null;
  const { ym, remaining } = target;
  const notice: ShortfallFillPlan = {
    kind: 'notice',
    notice: `${label(ym)} 부족 ${won(remaining)}이 남아 있음`,
  };
  if (period === 'ANNUAL') return notice;

  if (feeAmount <= remaining) {
    return {
      kind: 'fill',
      target,
      selections: [ym],
      amounts: [feeAmount],
      reviewReasons:
        feeAmount < remaining
          ? [
              `${label(ym)} 부족분 일부 채움 (남은 ${won(remaining - feeAmount)})`,
            ]
          : [],
    };
  }

  // 한도까지 채워도 그 달의 한도 안이라 초과가 없고, 부족으로 남지도 않는다
  if (feeAmount === target.room) {
    return {
      kind: 'fill',
      target,
      selections: [ym],
      amounts: [feeAmount],
      reviewReasons: [],
    };
  }

  const rest = feeAmount - remaining;
  if (rate > 0 && rest % rate === 0) {
    const k = rest / rate;
    const lastYear = kstYearMonth(txDate).year + 1;
    const next = emptyObligatedMonthsAfter(ctx, memberId, ym, k, lastYear);
    const reviewReasons: string[] = [];
    if (next.length < k) {
      reviewReasons.push(`배정할 의무월이 ${k - next.length}개월 모자람`);
    }
    const prepay = next.length > 0 ? prepayCheckReason(next[0], txDate) : null;
    if (prepay) reviewReasons.push(prepay);
    return {
      kind: 'fill',
      target,
      selections: [ym, ...next],
      amounts: [remaining, ...next.map(() => rate)],
      reviewReasons,
    };
  }

  return notice;
}
