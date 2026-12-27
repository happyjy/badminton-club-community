import type { PaidMonth } from './confirmPlanner';

/**
 * 재무가 고른 달에 입금을 어떻게 나눠 넣을지 정한다 (스펙 5.3).
 * 고른 달을 앞에서부터 그 달 한도까지 채우고, 다 채우고 남는 금액은 초과로 남긴다.
 * 내야 할 금액이 한도보다 작은 달(부부 몫)이 있으면 모든 칸을 내야 할 금액까지 먼저 채운다.
 * 맞게 낸 달이 부족으로 보이지 않게 하려는 것이다. 같은 이유로, 여러 명 입금에서 한 사람 칸에
 * 남은 몫은 초과로 남기기 전에 덜 찬 다른 사람 칸에 넣는다.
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
  /** 내야 할 금액 − 그 달 월납 합 (0 이상, `room` 이하). 이만큼 넣으면 그 달이 완납이다 */
  dueRoom: number;
  /** 이번 확정 전에 그 달에 낸 월납 합. 금액을 모르는 납부가 있으면 Infinity */
  monthlySum: number;
  /** 그 달에 연납 납부가 있다 (연납 달은 채우지 않는다) */
  hasAnnual: boolean;
}

/**
 * 회원·달마다 칸을 만든다. 순서는 회원 우선, 달은 `selections` 순서다 (`applyPlan`의 칸 순서와 같다).
 * 금액을 모르는 월납이 있는 달은 다 낸 것으로 본다 (자리 없음).
 * `dueOf`가 없으면 내야 할 금액은 한도와 같다.
 * 확정 전 월납 합(`monthlySum`)을 함께 실어, 부르는 쪽이 이미 다 낸 달(합 ≥ 내야 할 금액)을 알아보게 한다.
 */
export function fillSlots(params: {
  memberIds: number[];
  selections: YM[];
  paidByMember: Map<number, PaidMonth[]>;
  limitOf: (memberIndex: number, ym: YM) => number;
  dueOf?: (memberIndex: number, ym: YM) => number;
}): FillSlot[] {
  const { memberIds, selections, paidByMember, limitOf, dueOf } = params;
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
      const due = dueOf ? dueOf(memberIndex, ym) : limit;
      const room = limit - monthlySum;
      return {
        memberIndex,
        ym,
        limit,
        room,
        dueRoom: Math.min(room, Math.max(0, due - monthlySum)),
        monthlySum,
        hasAnnual: inMonth.some((p) => p.period === 'ANNUAL'),
      };
    });
  });
}

/**
 * 회원마다 자기 몫(`shares[memberIndex]`)을 자기 칸에 앞에서부터 넣는다. 네 번 돈다.
 *  1) 자기 몫으로 자기 칸을 `dueRoom`(없으면 `room`)까지 — 고른 달을 먼저 완납으로 만든다.
 *  2) 남은 몫을 모아 아직 `dueRoom`에 못 미친 칸에 앞 칸부터 — 여러 명 입금에서 한 사람 칸에
 *     남은 몫이 덜 찬 다른 사람 칸으로 간다. 몫은 앞 회원의 것부터 쓴다.
 *  3) 남은 자기 몫으로 자기 칸을 `room`까지.
 *  4) 남은 몫을 모아 아직 `room`에 못 미친 칸에 앞 칸부터.
 * 회원 1명이거나 회원마다 자기 칸에 몫이 맞으면 2)·4)는 넣을 것이 없다.
 * 몫이 먼저 떨어지면 뒤 칸은 덜 채워지거나 0원이다. `amounts`는 `slots`와 같은 순서이고,
 * `leftover`는 칸을 다 채우고 남은 몫의 합이다.
 */
export function fillInOrder(
  shares: number[],
  slots: { memberIndex: number; room: number; dueRoom?: number }[]
): { amounts: number[]; leftover: number } {
  type Slot = (typeof slots)[number];
  const left = [...shares];
  const amounts = slots.map(() => 0);
  const fillUpTo = (
    upTo: (slot: Slot) => number,
    payers: (slot: Slot) => number[]
  ) =>
    slots.forEach((slot, k) => {
      for (const payer of payers(slot)) {
        const share = left[payer] ?? 0;
        const amount = Math.max(0, Math.min(upTo(slot) - amounts[k], share));
        amounts[k] += amount;
        left[payer] = share - amount;
      }
    });
  const toDue = (slot: Slot) => Math.min(slot.dueRoom ?? slot.room, slot.room);
  const toRoom = (slot: Slot) => slot.room;
  const own = (slot: Slot) => [slot.memberIndex];
  const anyone = () => shares.map((_, payer) => payer);

  fillUpTo(toDue, own);
  fillUpTo(toDue, anyone);
  fillUpTo(toRoom, own);
  fillUpTo(toRoom, anyone);
  return { amounts, leftover: left.reduce((sum, share) => sum + share, 0) };
}
