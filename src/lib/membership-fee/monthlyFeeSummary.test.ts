import { describe, expect, it } from '@jest/globals';

import { kstDate } from './kst';
import {
  buildMemberYearStatus,
  type MemberYearInput,
} from './memberYearStatus';
import {
  type BankRecordInput,
  lastFilledMonth,
  summarizeBankFees,
  summarizeCollection,
} from './monthlyFeeSummary';

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
/** 2026년 4월 20일(한국 시각)에 내보낸다 */
const today = kstDate(2026, 4, 20);

const row = (over: Partial<MemberYearInput> = {}) =>
  buildMemberYearStatus(
    2026,
    {
      id: 1,
      userId: 1,
      name: '가나다',
      status: 'APPROVED',
      feeObligationStartAt: kstDate(2025, 1, 1),
      leftAt: null,
      position: null,
      positionOrder: null,
      exemptMonths: [],
      isCouple: false,
      couplePartnerName: null,
      leavePeriods: [],
      paidMonths: new Set<number>(),
      monthlyPaidAmounts: new Map<number, number>(),
      annualPaidMonths: new Set<number>(),
      dueByMonth: new Map(MONTHS.map((month) => [month, 25000])),
      ...over,
    },
    today
  );

describe('lastFilledMonth', () => {
  it('그 해면 반영일이 든 달까지 채운다', () => {
    expect(lastFilledMonth(2026, kstDate(2026, 4, 20))).toBe(4);
  });

  it('지난해는 12월까지, 다음 해는 한 달도 채우지 않는다', () => {
    expect(lastFilledMonth(2025, kstDate(2026, 4, 20))).toBe(12);
    expect(lastFilledMonth(2027, kstDate(2026, 4, 20))).toBe(0);
  });

  it('달은 한국 시각으로 읽는다', () => {
    // UTC로는 4월 30일 15:30이다
    expect(lastFilledMonth(2026, kstDate(2026, 5, 1, 0, 30))).toBe(5);
  });
});

describe('summarizeCollection', () => {
  it('덜 낸 칸은 모자란 금액만, 안 낸 칸은 내야 할 금액 전부를 덜 받은 돈에 넣는다', () => {
    const result = summarizeCollection(
      [
        row({
          paidMonths: new Set([1]),
          monthlyPaidAmounts: new Map([[1, 20000]]),
        }),
        row({ id: 2, name: '김가온' }),
      ],
      4
    );

    expect(result[0]).toEqual({
      month: 1,
      members: 2,
      due: 50000,
      received: 20000,
      shortStaying: 30000,
      shortLeft: 0,
      annualDiscount: 0,
    });
  });

  it('더 낸 회원의 몫이 다른 회원의 덜 낸 몫을 가리지 않는다', () => {
    const result = summarizeCollection(
      [
        row({
          paidMonths: new Set([1]),
          monthlyPaidAmounts: new Map([[1, 50000]]),
        }),
        row({ id: 2, name: '김가온' }),
      ],
      4
    );

    expect(result[0]).toMatchObject({
      due: 50000,
      received: 25000,
      shortStaying: 25000,
    });
  });

  it('탈퇴한 회원의 덜 받은 돈은 탈퇴 회원 칸으로 간다', () => {
    const result = summarizeCollection(
      [
        row({
          name: '이나래',
          status: 'LEFT',
          leftAt: kstDate(2026, 2, 20),
        }),
      ],
      4
    );

    expect(result[0]).toMatchObject({ shortStaying: 0, shortLeft: 25000 });
    expect(result[1]).toMatchObject({ shortStaying: 0, shortLeft: 25000 });
    expect(result[2]).toEqual({
      month: 3,
      members: 0,
      due: 0,
      received: 0,
      shortStaying: 0,
      shortLeft: 0,
      annualDiscount: 0,
    });
  });

  it('면제 달과 휴회 달은 받아야 할 돈에 넣지 않는다', () => {
    const result = summarizeCollection(
      [
        // 면제 달인 2월에 낸 기록이 있다
        row({ exemptMonths: [2], paidMonths: new Set([2]) }),
        row({
          id: 2,
          name: '김가온',
          leavePeriods: [
            { startYear: 2026, startMonth: 3, endYear: 2026, endMonth: 3 },
          ],
        }),
      ],
      4
    );

    expect(result[1]).toMatchObject({ month: 2, members: 1, due: 25000 });
    expect(result[2]).toMatchObject({ month: 3, members: 1, due: 25000 });
  });

  it('반영일 뒤의 달은 미리 낸 회원이 있어도 비운다', () => {
    const result = summarizeCollection(
      [
        row({
          paidMonths: new Set(MONTHS),
          annualPaidMonths: new Set(MONTHS),
        }),
      ],
      4
    );

    expect(result).toHaveLength(12);
    expect(result[3]).toMatchObject({ month: 4, members: 1, due: 25000 });
    expect(result.slice(4)).toEqual(Array(8).fill(null));
  });

  it('내야 할 금액이 없는 달은 회원 수에만 센다', () => {
    const result = summarizeCollection([row({ dueByMonth: new Map() })], 4);

    expect(result[0]).toEqual({
      month: 1,
      members: 1,
      due: 0,
      received: 0,
      shortStaying: 0,
      shortLeft: 0,
      annualDiscount: 0,
    });
  });

  it('연납 회원은 월 회비로 세고, 할인분을 달마다 따로 센다', () => {
    const result = summarizeCollection(
      [
        row({
          paidMonths: new Set(MONTHS),
          annualPaidMonths: new Set(MONTHS),
          annualPaidAmounts: new Map(MONTHS.map((month) => [month, 22500])),
        }),
        row({
          id: 2,
          name: '김가온',
          paidMonths: new Set([1]),
          monthlyPaidAmounts: new Map([[1, 25000]]),
        }),
      ],
      4
    );

    expect(result[0]).toMatchObject({
      due: 50000,
      received: 50000,
      annualDiscount: 2500,
    });
    // 김가온은 2월부터 안 냈다. 할인분은 연납 칸에서만 센다
    expect(result[1]).toMatchObject({
      due: 50000,
      shortStaying: 25000,
      annualDiscount: 2500,
    });
  });

  it('연납 몫이 내야 할 금액보다 크면 할인분으로 세지 않는다', () => {
    const result = summarizeCollection(
      [
        row({
          paidMonths: new Set([1]),
          annualPaidMonths: new Set([1]),
          annualPaidAmounts: new Map([[1, 30000]]),
        }),
      ],
      4
    );

    expect(result[0]).toMatchObject({ annualDiscount: 0 });
  });
});

/** 따로 적지 않으면 회비로 확정한 입금이다. 금액은 걸린 납부의 합이다 */
const record = (
  transactionDate: Date,
  payments: [year: number, month: number][],
  over: Partial<BankRecordInput> = {}
): BankRecordInput => ({
  transactionDate,
  amount: payments.length * 25000,
  status: 'CONFIRMED',
  kind: 'FEE',
  nonFeeAmount: 0,
  nonFeeKind: null,
  payments: payments.map(([year, month]) => ({ year, month, amount: 25000 })),
  ...over,
});

const bank = (records: BankRecordInput[], manual = { count: 0, amount: 0 }) =>
  summarizeBankFees({ year: 2026, lastMonth: 4, records, manual });

describe('summarizeBankFees', () => {
  it('1월에 들어온 연납은 이번 달 회비와 미리 낸 회비로 나뉜다', () => {
    const { months } = bank([
      record(
        kstDate(2026, 1, 5),
        MONTHS.map((month) => [2026, month])
      ),
    ]);

    expect(months[0]).toEqual({
      month: 1,
      total: 300000,
      current: 25000,
      arrears: 0,
      advance: 275000,
    });
  });

  it('앞선 달 몫은 밀린 회비, 뒤 달과 다음 해 몫은 미리 낸 회비다', () => {
    const { months } = bank([
      record(kstDate(2026, 2, 3), [
        [2025, 12],
        [2026, 1],
        [2026, 2],
        [2027, 1],
      ]),
    ]);

    expect(months[1]).toEqual({
      month: 2,
      total: 100000,
      current: 25000,
      arrears: 50000,
      advance: 25000,
    });
  });

  it('회비가 아닌 종류, 확정하지 않은 입금, 건너뛴 입금은 표에 넣지 않는다', () => {
    const { months, notes } = bank([
      record(kstDate(2026, 1, 5), [[2026, 1]], { kind: 'EVENT' }),
      record(kstDate(2026, 1, 6), [[2026, 1]], {
        status: 'PENDING',
        amount: 30000,
      }),
      record(kstDate(2026, 1, 7), [[2026, 1]], {
        status: 'SKIPPED',
        amount: 40000,
      }),
    ]);

    expect(months[0]).toEqual({
      month: 1,
      total: 0,
      current: 0,
      arrears: 0,
      advance: 0,
    });
    expect(notes.unconfirmed).toEqual({ count: 1, amount: 30000 });
  });

  it('매칭됨·오류 입금도 확정하지 않은 입금으로 센다', () => {
    const { notes } = bank([
      record(kstDate(2026, 2, 1), [], { status: 'MATCHED', amount: 25000 }),
      record(kstDate(2026, 3, 1), [], { status: 'ERROR', amount: 6000 }),
    ]);

    expect(notes.unconfirmed).toEqual({ count: 2, amount: 31000 });
  });

  it('회비가 아닌 몫은 빼고, 초과 몫만 메모로 보낸다', () => {
    const { months, notes } = bank([
      record(kstDate(2026, 1, 5), [[2026, 1]], {
        amount: 30000,
        nonFeeAmount: 5000,
        nonFeeKind: 'OVERPAY',
      }),
      record(kstDate(2026, 1, 6), [[2026, 1]], {
        amount: 31000,
        nonFeeAmount: 6000,
        nonFeeKind: 'EVENT',
      }),
    ]);

    expect(months[0]?.total).toBe(50000);
    expect(notes.unassignedOverpay).toBe(5000);
  });

  it('한국 시각 1월 1일 0시 앞의 입금은 전년이다', () => {
    const { months, notes } = bank([
      record(kstDate(2025, 12, 31, 23, 59), [
        [2026, 1],
        [2025, 12],
      ]),
      record(kstDate(2026, 1, 1, 0, 0), [[2026, 1]]),
    ]);

    expect(notes.prepaidFromLastYear).toBe(25000);
    expect(months[0]?.total).toBe(25000);
  });

  it('전년 입금은 확정한 회비만 미리 받은 몫으로 센다', () => {
    const { notes } = bank([
      record(kstDate(2025, 12, 20), [[2026, 1]], { status: 'PENDING' }),
      record(kstDate(2025, 12, 21), [[2026, 2]], { kind: 'OTHER' }),
    ]);

    expect(notes.prepaidFromLastYear).toBe(0);
    expect(notes.unconfirmed).toEqual({ count: 0, amount: 0 });
  });

  it('두 해 앞서 들어온 입금은 세지 않는다', () => {
    const { notes } = bank([record(kstDate(2024, 12, 20), [[2026, 1]])]);

    expect(notes.prepaidFromLastYear).toBe(0);
  });

  it('반영일 뒤의 달은 비운다', () => {
    const { months } = bank([]);

    expect(months).toHaveLength(12);
    expect(months[3]).toEqual({
      month: 4,
      total: 0,
      current: 0,
      arrears: 0,
      advance: 0,
    });
    expect(months.slice(4)).toEqual(Array(8).fill(null));
  });

  it('직접 추가한 회비는 메모로 그대로 넘긴다', () => {
    const { notes } = bank([], { count: 2, amount: 50000 });

    expect(notes.manual).toEqual({ count: 2, amount: 50000 });
  });
});
