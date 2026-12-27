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

  describe('내야 할 금액까지의 자리(dueRoom)가 있으면', () => {
    const coupleShareMonth = { memberIndex: 0, room: 25000, dueRoom: 22500 };

    it('모든 칸을 내야 할 금액까지 먼저 채운다', () => {
      expect(
        fillInOrder([45000], [coupleShareMonth, coupleShareMonth])
      ).toEqual({ amounts: [22500, 22500], leftover: 0 });
    });

    it('내야 할 금액을 채우고 남은 몫은 한도까지 앞 칸부터 넣는다', () => {
      expect(
        fillInOrder([5000], [{ memberIndex: 0, room: 5000, dueRoom: 2500 }])
      ).toEqual({ amounts: [5000], leftover: 0 });
    });

    it('몫이 모자라면 뒤 칸이 덜 채워진다', () => {
      expect(
        fillInOrder([30000], [coupleShareMonth, coupleShareMonth])
      ).toEqual({ amounts: [22500, 7500], leftover: 0 });
    });
  });

  describe('여러 명의 몫', () => {
    // A는 그 달에 2,500원 남았고 B는 비어 있다
    const topUpA = { memberIndex: 0, room: 2500, dueRoom: 2500 };
    const emptyB = { memberIndex: 1, room: 22500, dueRoom: 22500 };

    it('한 사람 칸에 남은 몫은 덜 찬 다른 사람 칸에 넣는다', () => {
      expect(fillInOrder([12500, 12500], [topUpA, emptyB])).toEqual({
        amounts: [2500, 22500],
        leftover: 0,
      });
    });

    it('모두 내야 할 금액까지 채우고도 남으면 초과다', () => {
      expect(fillInOrder([15000, 15000], [topUpA, emptyB])).toEqual({
        amounts: [2500, 22500],
        leftover: 5000,
      });
    });

    it('내야 할 금액을 다 채운 뒤 남은 몫은 다른 사람 칸도 한도까지 넣는다', () => {
      expect(
        fillInOrder(
          [15000, 15000],
          [topUpA, { memberIndex: 1, room: 25000, dueRoom: 22500 }]
        )
      ).toEqual({ amounts: [2500, 25000], leftover: 2500 });
    });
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

    // 내야 할 금액을 주지 않으면 한도까지가 곧 내야 할 금액까지다
    const slot = (
      memberIndex: number,
      ym: typeof MAY,
      limit: number,
      room: number
    ) => ({
      memberIndex,
      ym,
      limit,
      room,
      dueRoom: room,
      monthlySum: limit - room,
      hasAnnual: false,
    });
    expect(slots).toEqual([
      slot(0, MAY, 22500, 2500),
      slot(0, JUNE, 22500, 22500),
      slot(1, MAY, 22501, 22501),
      slot(1, JUNE, 22501, 12501),
    ]);
  });

  it('내야 할 금액을 주면 그 금액까지의 자리(dueRoom)를 함께 싣는다', () => {
    const [may, june] = fillSlots({
      memberIds: [1],
      selections: [MAY, JUNE],
      paidByMember: paidByMember([
        [1, [{ ...MAY, amount: 23000, period: 'MONTHLY' }]],
      ]),
      limitOf: () => 25000,
      dueOf: () => 22500,
    });

    // 이미 내야 할 금액을 넘게 낸 달은 0이다
    expect(may).toMatchObject({ room: 2000, dueRoom: 0 });
    expect(june).toMatchObject({ room: 25000, dueRoom: 22500 });
  });

  it('확정 전에 그 달에 낸 월납 합을 함께 싣는다', () => {
    const [may, june] = fillSlots({
      memberIds: [1],
      selections: [MAY, JUNE],
      paidByMember: paidByMember([
        [
          1,
          [
            { ...MAY, amount: 15000, period: 'MONTHLY' },
            { ...MAY, amount: 7500, period: 'MONTHLY' },
            { ...JUNE, amount: 22916, period: 'ANNUAL' },
          ],
        ],
      ]),
      limitOf: () => 25000,
      dueOf: () => 22500,
    });

    expect(may.monthlySum).toBe(22500);
    // 연납은 월납 합에 넣지 않는다
    expect(june.monthlySum).toBe(0);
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
