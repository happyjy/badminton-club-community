import { describe, expect, it } from '@jest/globals';

import {
  type ExpectationContext,
  monthExpectation,
  monthShortfall,
} from './expectedAmount';

const RATES = {
  regularMonthly: 25000,
  coupleMonthly: 45000,
  regularAnnual: 275000,
  coupleAnnual: 495000,
  joiningFeeAmounts: [100000],
};

function ctx(
  opts: {
    couple?: boolean;
    coupleEndedAt?: Date;
    leaves2?: ExpectationContext['leaveMap'];
    exemptions2?: ExpectationContext['exemptionsByMember'];
    left2?: Date | null;
    rates?: Map<number, typeof RATES>;
    coupleMonthly?: number;
  } = {}
): ExpectationContext {
  const start = new Date(2025, 0, 1);
  const coupleOn = opts.couple !== false;
  return {
    ratesByYear:
      opts.rates ??
      new Map([
        [
          2026,
          {
            ...RATES,
            coupleMonthly: opts.coupleMonthly ?? RATES.coupleMonthly,
          },
        ],
      ]),
    coupleHistories: coupleOn
      ? [
          {
            clubMemberId: 1,
            partnerClubMemberId: 2,
            startedAt: start,
            endedAt: opts.coupleEndedAt ?? null,
          },
          {
            clubMemberId: 2,
            partnerClubMemberId: 1,
            startedAt: start,
            endedAt: opts.coupleEndedAt ?? null,
          },
        ]
      : [],
    memberStartAtMap: new Map([
      [1, start],
      [2, start],
    ]),
    memberLeftAtMap: new Map([
      [1, null],
      [2, opts.left2 ?? null],
    ]),
    coupleGroups: [],
    leaveMap: opts.leaves2 ?? new Map(),
    exemptionsByMember: opts.exemptions2 ?? new Map(),
  };
}

const JUN = { year: 2026, month: 6 };

describe('monthExpectation', () => {
  const SHARE = { due: 22500, cap: 25000, isCoupleShare: true };

  it('이력이 배우자 방향에만 있어도 부부 몫이다', () => {
    const c = ctx();
    c.coupleHistories = [c.coupleHistories[1]];
    expect(monthExpectation(c, 1, JUN)).toEqual(SHARE);
  });

  it('이력 없이 2명 부부 그룹만 있어도 부부 몫이다', () => {
    const c = ctx({ couple: false });
    c.coupleGroups = [{ members: [{ clubMemberId: 1 }, { clubMemberId: 2 }] }];
    expect(monthExpectation(c, 1, JUN)).toEqual(SHARE);
  });

  it('이력 시작 전 달은 일반 단가다', () => {
    const c = ctx();
    c.coupleHistories = c.coupleHistories.map((h) => ({
      ...h,
      startedAt: new Date(2026, 6, 1),
    }));
    expect(monthExpectation(c, 1, JUN)).toEqual({
      due: 25000,
      cap: 25000,
      isCoupleShare: false,
    });
  });

  it('일반 회원은 일반 월 단가를 내야 하고 한도도 같다', () => {
    expect(monthExpectation(ctx({ couple: false }), 1, JUN)).toEqual({
      due: 25000,
      cap: 25000,
      isCoupleShare: false,
    });
  });

  it('부부이고 배우자도 그 달 의무면 부부 월 단가의 절반을 내야 하고, 한도는 일반 단가다', () => {
    expect(monthExpectation(ctx(), 1, JUN)).toEqual({
      due: 22500,
      cap: 25000,
      isCoupleShare: true,
    });
  });

  it('배우자가 그 달 휴회면 일반 단가다', () => {
    const c = ctx({
      leaves2: new Map([
        [2, [{ startYear: 2026, startMonth: 6, endYear: 2026, endMonth: 6 }]],
      ]),
    });
    expect(monthExpectation(c, 1, JUN)).toEqual({
      due: 25000,
      cap: 25000,
      isCoupleShare: false,
    });
    expect(monthExpectation(c, 1, { year: 2026, month: 7 })).toEqual({
      due: 22500,
      cap: 25000,
      isCoupleShare: true,
    });
  });

  it('배우자가 그 달 면제면 일반 단가다', () => {
    const c = ctx({
      exemptions2: new Map([
        [2, [{ year: 2026, startMonth: 6, endMonth: 12 }]],
      ]),
    });
    expect(monthExpectation(c, 1, JUN)).toEqual({
      due: 25000,
      cap: 25000,
      isCoupleShare: false,
    });
  });

  it('배우자가 탈퇴한 뒤의 달은 일반 단가다', () => {
    const c = ctx({ left2: new Date(2026, 4, 31) });
    expect(monthExpectation(c, 1, JUN)).toEqual({
      due: 25000,
      cap: 25000,
      isCoupleShare: false,
    });
  });

  it('부부 이력이 끝난 뒤의 달은 일반 단가다', () => {
    const c = ctx({ coupleEndedAt: new Date(2026, 4, 31) });
    expect(monthExpectation(c, 1, JUN)).toEqual({
      due: 25000,
      cap: 25000,
      isCoupleShare: false,
    });
  });

  it('그 해 단가가 없으면 가장 가까운 앞 해 단가를 쓴다', () => {
    const c = ctx({ couple: false, rates: new Map([[2025, RATES]]) });
    expect(monthExpectation(c, 1, JUN)).toEqual({
      due: 25000,
      cap: 25000,
      isCoupleShare: false,
    });
  });

  it('앞 해에도 단가가 없으면 null이다', () => {
    expect(monthExpectation(ctx({ rates: new Map() }), 1, JUN)).toBeNull();
  });

  it('부부 월 단가가 홀수면 내림한 몫을 내야 한다', () => {
    expect(monthExpectation(ctx({ coupleMonthly: 45001 }), 1, JUN)?.due).toBe(
      22500
    );
  });
});

describe('monthShortfall', () => {
  it('월납 합이 내야 할 금액보다 적으면 남은 금액이다', () => {
    expect(
      monthShortfall({ monthlySum: 20000, hasAnnual: false, due: 25000 })
    ).toBe(5000);
  });

  it('내야 할 금액 이상이면 부족이 아니다', () => {
    expect(
      monthShortfall({ monthlySum: 25000, hasAnnual: false, due: 25000 })
    ).toBeNull();
    expect(
      monthShortfall({ monthlySum: 30000, hasAnnual: false, due: 25000 })
    ).toBeNull();
  });

  it('연납이 있는 달은 금액과 상관없이 부족이 아니다', () => {
    expect(
      monthShortfall({ monthlySum: 0, hasAnnual: true, due: 25000 })
    ).toBeNull();
  });
});
