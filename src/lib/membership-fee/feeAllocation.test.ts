import { describe, expect, it } from '@jest/globals';

import { fillInOrder, fillSlots } from './feeAllocation';

import type { PaidMonth } from './confirmPlanner';

describe('fillInOrder', () => {
  it('앞 칸을 자리만큼 채우고 남은 몫을 다음 칸에 넣는다', () => {
    expect(
      fillInOrder(
        [20000],
        [
          { memberIndex: 0, room: 5000 },
          { memberIndex: 0, room: 25000 },
        ]
      )
    ).toEqual({ amounts: [5000, 15000], leftover: 0 });
  });

  it('칸을 다 채우고 남은 몫은 leftover다', () => {
    expect(fillInOrder([20000], [{ memberIndex: 0, room: 5000 }])).toEqual({
      amounts: [5000],
      leftover: 15000,
    });
  });

  it('회원마다 자기 몫으로 자기 칸을 채운다', () => {
    expect(
      fillInOrder(
        [22500, 22500],
        [
          { memberIndex: 0, room: 22500 },
          { memberIndex: 1, room: 22500 },
        ]
      )
    ).toEqual({ amounts: [22500, 22500], leftover: 0 });
  });

  it('몫이 모자라면 뒤 칸은 0원이다', () => {
    expect(
      fillInOrder(
        [5000],
        [
          { memberIndex: 0, room: 5000 },
          { memberIndex: 0, room: 25000 },
        ]
      )
    ).toEqual({ amounts: [5000, 0], leftover: 0 });
  });
});

describe('fillSlots', () => {
  const MAY = { year: 2026, month: 5 };
  const JUNE = { year: 2026, month: 6 };
  const paidByMember = (entries: [number, PaidMonth[]][]) => new Map(entries);

  it('회원 우선, 달은 주어진 순서로 칸을 만들고 한도에서 그 달 월납 합을 뺀다', () => {
    const slots = fillSlots({
      memberIds: [1, 2],
      selections: [MAY, JUNE],
      paidByMember: paidByMember([
        [1, [{ ...MAY, amount: 20000, period: 'MONTHLY' }]],
        [2, [{ ...JUNE, amount: 10000 }]],
      ]),
      limitOf: (memberIndex) => (memberIndex === 0 ? 22500 : 22501),
    });

    expect(slots).toEqual([
      { memberIndex: 0, ym: MAY, limit: 22500, room: 2500, hasAnnual: false },
      { memberIndex: 0, ym: JUNE, limit: 22500, room: 22500, hasAnnual: false },
      { memberIndex: 1, ym: MAY, limit: 22501, room: 22501, hasAnnual: false },
      { memberIndex: 1, ym: JUNE, limit: 22501, room: 12501, hasAnnual: false },
    ]);
  });

  it('연납 납부는 월납 합에 넣지 않고 연납 달로 표시한다', () => {
    const [slot] = fillSlots({
      memberIds: [1],
      selections: [MAY],
      paidByMember: paidByMember([
        [1, [{ ...MAY, amount: 22916, period: 'ANNUAL' }]],
      ]),
      limitOf: () => 25000,
    });

    expect(slot).toMatchObject({ room: 25000, hasAnnual: true });
  });

  it('금액을 모르는 납부가 있는 달은 자리가 없다', () => {
    const [slot] = fillSlots({
      memberIds: [1],
      selections: [MAY],
      paidByMember: paidByMember([[1, [{ ...MAY }]]]),
      limitOf: () => 25000,
    });

    expect(slot.room).toBeLessThanOrEqual(0);
  });
});
