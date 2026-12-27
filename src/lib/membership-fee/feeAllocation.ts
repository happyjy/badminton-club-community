import type { PaidMonth } from './confirmPlanner';

/**
 * 재무가 고른 달에 입금을 어떻게 나눠 넣을지 정한다 (스펙 5.3).
 * 고른 달을 앞에서부터 그 달 한도까지 채우고, 다 채우고 남는 금액은 초과로 남긴다.
 */

type YM = { year: number; month: number };

/** 칸(회원 하나, 고른 달 하나) */
export interface FillSlot {
  /** `memberIds` 안의 순서 */
  memberIndex: number;
  ym: YM;
  /** 같은 달에 넣을 수 있는 최대 금액 */
  limit: number;
  /** 한도 − 그 달 월납 합. 0 이하면 채울 자리가 없다 */
  room: number;
  /** 그 달에 연납 납부가 있다 (연납 달은 채우지 않는다) */
  hasAnnual: boolean;
}

/**
 * 회원·달마다 칸을 만든다. 순서는 회원 우선, 달은 `selections` 순서다 (`applyPlan`의 칸 순서와 같다).
 * 금액을 모르는 월납이 있는 달은 다 낸 것으로 본다 (자리 없음).
 */
export function fillSlots(params: {
  memberIds: number[];
  selections: YM[];
  paidByMember: Map<number, PaidMonth[]>;
  limitOf: (memberIndex: number, ym: YM) => number;
}): FillSlot[] {
  const { memberIds, selections, paidByMember, limitOf } = params;
  return memberIds.flatMap((memberId, memberIndex) => {
    const paid = paidByMember.get(memberId) ?? [];
    return selections.map((ym) => {
      const inMonth = paid.filter(
        (p) => p.year === ym.year && p.month === ym.month
      );
      const monthlySum = inMonth
        .filter((p) => p.period !== 'ANNUAL')
        .reduce((sum, p) => sum + (p.amount ?? Infinity), 0);
      const limit = limitOf(memberIndex, ym);
      return {
        memberIndex,
        ym,
        limit,
        room: limit - monthlySum,
        hasAnnual: inMonth.some((p) => p.period === 'ANNUAL'),
      };
    });
  });
}

/**
 * 회원마다 자기 몫(`shares[memberIndex]`)을 자기 칸에 앞에서부터 `room`까지 넣는다.
 * 몫이 먼저 떨어지면 뒤 칸은 0원이다. `amounts`는 `slots`와 같은 순서이고,
 * `leftover`는 칸을 다 채우고 남은 몫의 합이다.
 */
export function fillInOrder(
  shares: number[],
  slots: { memberIndex: number; room: number }[]
): { amounts: number[]; leftover: number } {
  const left = [...shares];
  const amounts = slots.map(({ memberIndex, room }) => {
    const amount = Math.max(0, Math.min(room, left[memberIndex] ?? 0));
    left[memberIndex] = (left[memberIndex] ?? 0) - amount;
    return amount;
  });
  return { amounts, leftover: left.reduce((sum, share) => sum + share, 0) };
}
