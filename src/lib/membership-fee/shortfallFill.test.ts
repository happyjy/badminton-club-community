import { describe, expect, it } from '@jest/globals';

import { loadPlannerContext } from './confirmPlanner';
import { buildMemberYearStatus } from './memberYearStatus';
import { loadMemberYearData } from './memberYearStatusLoader';
import { shortfallMonths } from './shortfallFill';

import type { PaidMonth } from './confirmPlanner';
import type { ExpectationContext } from './expectedAmount';

const rates = {
  regularMonthly: 25000,
  coupleMonthly: 45000,
  regularAnnual: 275000,
  coupleAnnual: 495000,
  joiningFeeAmounts: [100000],
};
const start = new Date(2025, 0, 1);

/** 1번: 일반 회원. 2·3번: 부부. 모두 2025년 1월부터 의무 */
const ctx = (
  paid: PaidMonth[],
  over: Partial<ExpectationContext> = {}
): ExpectationContext & { paidByMember: Map<number, PaidMonth[]> } => ({
  ratesByYear: new Map([
    [2025, rates],
    [2026, rates],
  ]),
  coupleHistories: [
    {
      clubMemberId: 2,
      partnerClubMemberId: 3,
      startedAt: start,
      endedAt: null,
    },
    {
      clubMemberId: 3,
      partnerClubMemberId: 2,
      startedAt: start,
      endedAt: null,
    },
  ],
  memberStartAtMap: new Map<number, Date | null>([
    [1, start],
    [2, start],
    [3, start],
  ]),
  memberLeftAtMap: new Map<number, Date | null>([
    [1, null],
    [2, null],
    [3, null],
  ]),
  coupleGroups: [],
  leaveMap: new Map(),
  exemptionsByMember: new Map(),
  paidByMember: new Map([
    [1, paid],
    [2, paid],
  ]),
  ...over,
});

const ym = (year: number, month: number, amount: number): PaidMonth => ({
  year,
  month,
  amount,
});

describe('shortfallMonths', () => {
  it('월납 합이 내야 할 금액보다 적은 달을 이른 달부터 돌려준다', () => {
    const context = ctx([
      ym(2026, 5, 20000),
      ym(2026, 3, 25000),
      ym(2025, 12, 10000),
      ym(2026, 2, 15000),
      ym(2026, 2, 5000),
    ]);

    expect(shortfallMonths(context, 1)).toEqual([
      {
        ym: { year: 2025, month: 12 },
        remaining: 15000,
        cap: 25000,
        room: 15000,
      },
      { ym: { year: 2026, month: 2 }, remaining: 5000, cap: 25000, room: 5000 },
      { ym: { year: 2026, month: 5 }, remaining: 5000, cap: 25000, room: 5000 },
    ]);
  });

  it('연납이 있는 달은 금액을 비교하지 않는다', () => {
    const context = ctx([
      { year: 2026, month: 5, amount: 22916, period: 'ANNUAL' },
      { year: 2026, month: 6, amount: 22916, period: 'MONTHLY' },
    ]);

    expect(shortfallMonths(context, 1)).toEqual([
      { ym: { year: 2026, month: 6 }, remaining: 2084, cap: 25000, room: 2084 },
    ]);
  });

  it('면제인 달은 뺀다', () => {
    const context = ctx([ym(2026, 5, 20000), ym(2026, 7, 20000)], {
      exemptionsByMember: new Map([
        [1, [{ year: 2026, startMonth: 5, endMonth: 6 }]],
      ]),
    });

    expect(shortfallMonths(context, 1).map((s) => s.ym)).toEqual([
      { year: 2026, month: 7 },
    ]);
  });

  it('의무가 없는 달(휴회·가입 전)은 뺀다', () => {
    const context = ctx(
      [ym(2026, 2, 20000), ym(2026, 5, 20000), ym(2026, 8, 20000)],
      {
        memberStartAtMap: new Map<number, Date | null>([
          [1, new Date(2026, 2, 1)],
        ]),
        leaveMap: new Map([
          [1, [{ startYear: 2026, startMonth: 5, endYear: 2026, endMonth: 6 }]],
        ]),
      }
    );

    expect(shortfallMonths(context, 1).map((s) => s.ym)).toEqual([
      { year: 2026, month: 8 },
    ]);
  });

  it('부부 몫인 달은 부부 몫과 비교해 남은 금액을 정하고, 더 넣을 수 있는 자리는 한도로 정한다', () => {
    const context = ctx([ym(2026, 5, 10000), ym(2026, 6, 22500)]);

    expect(shortfallMonths(context, 2)).toEqual([
      {
        ym: { year: 2026, month: 5 },
        remaining: 12500,
        cap: 25000,
        room: 15000,
      },
    ]);
  });

  it('금액을 모르는 납부가 있는 달은 비교하지 않는다', () => {
    const context = ctx([ym(2026, 5, 20000), { year: 2026, month: 5 }]);

    expect(shortfallMonths(context, 1)).toEqual([]);
  });
});

describe('shortfallMonths — 회비 현황의 부족 칸과 대조', () => {
  it('같은 납부를 넣으면 현황표의 부족 칸과 같은 달·같은 금액을 부족으로 본다', async () => {
    const payment = (month: number, amount: number, period = 'MONTHLY') => ({
      clubMemberId: 1,
      year: 2026,
      month,
      amount,
      period,
      paymentRecordId: `r${month}`,
    });
    // 1번 회원: 6월 면제, 7월 휴회
    const fakePrisma = {
      clubMember: {
        findMany: async () => [
          {
            id: 1,
            userId: 11,
            name: '가나다',
            status: 'APPROVED',
            feeObligationStartAt: start,
            leftAt: null,
            position: null,
            positionOrder: null,
          },
        ],
      },
      feeType: {
        findMany: async () => [
          {
            name: '일반',
            rates: [
              { year: 2026, period: 'MONTHLY', amount: 25000 },
              { year: 2026, period: 'ANNUAL', amount: 275000 },
            ],
          },
        ],
      },
      coupleHistory: { findMany: async () => [] },
      coupleGroup: { findMany: async () => [] },
      paymentRecord: { findMany: async () => [] },
      feeExemption: {
        findMany: async () => [
          { clubMemberId: 1, year: 2026, startMonth: 6, endMonth: 6 },
        ],
      },
      memberLeave: {
        findMany: async () => [
          {
            clubMemberId: 1,
            startYear: 2026,
            startMonth: 7,
            endYear: 2026,
            endMonth: 7,
            reason: null,
          },
        ],
      },
      membershipPayment: {
        findMany: async () => [
          payment(2, 20000), // 월납 부족
          payment(3, 25000), // 완납
          payment(4, 15000), // 두 번 나눠 냈지만 모자람
          payment(4, 7000),
          payment(5, 22916, 'ANNUAL'), // 연납
          payment(6, 10000), // 면제 달
          payment(7, 10000), // 휴회 달
          payment(8, 30000), // 더 낸 달
        ],
      },
    };

    const data = await loadMemberYearData(fakePrisma as never, 1, 2026);
    const table = buildMemberYearStatus(
      2026,
      data.members[0],
      new Date(2026, 11, 31)
    ).shortfalls;
    const planner = await loadPlannerContext(fakePrisma as never, 1);
    const suggested = Object.fromEntries(
      shortfallMonths(planner, 1).map((s) => [s.ym.month, s.remaining])
    );

    expect(table).toEqual({ 2: 5000, 4: 3000 });
    expect(suggested).toEqual(table);
  });
});
