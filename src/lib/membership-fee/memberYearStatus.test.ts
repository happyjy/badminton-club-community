import { describe, expect, it } from '@jest/globals';

import {
  buildMemberYearStatus,
  type MemberYearInput,
  sortForExport,
} from './memberYearStatus';

/** 2026년 10월 10일에 본 2026년 현황 */
const today = new Date(2026, 9, 10);

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
/** 4월부터 면제 (연중에 임원이 된 경우) */
const FROM_APRIL = [4, 5, 6, 7, 8, 9, 10, 11, 12];

/** 3월부터 의무, 3·4·5월 납부 */
const input = (over: Partial<MemberYearInput> = {}): MemberYearInput => ({
  id: 1,
  userId: 11,
  name: '가나다',
  status: 'APPROVED',
  feeObligationStartAt: new Date(2026, 2, 1),
  leftAt: null,
  position: null,
  positionOrder: null,
  exemptMonths: [],
  isCouple: false,
  couplePartnerName: null,
  leavePeriods: [],
  paidMonths: new Set([3, 4, 5]),
  ...over,
});

const status = (over: Partial<MemberYearInput> = {}, year = 2026) =>
  buildMemberYearStatus(year, input(over), today);

describe('buildMemberYearStatus — 칸의 상태', () => {
  it('의무 시작 전은 해당없음, 납부한 달은 완납이다', () => {
    const { cells } = status();

    expect(cells[1]).toBe('NONE');
    expect(cells[2]).toBe('NONE');
    expect(cells[3]).toBe('PAID');
    expect(cells[5]).toBe('PAID');
  });

  it('안 낸 달은 이번 달까지 미납이고, 아직 오지 않은 달은 빈칸이다', () => {
    const { cells } = status();

    expect(cells[6]).toBe('UNPAID');
    expect(cells[10]).toBe('UNPAID');
    expect(cells[11]).toBe('FUTURE');
    expect(cells[12]).toBe('FUTURE');
  });

  it('미리 낸 달은 아직 오지 않았어도 완납이다', () => {
    const { cells } = status({ paidMonths: new Set([3, 4, 5, 12]) });

    expect(cells[12]).toBe('PAID');
  });

  it('휴회한 달은 병가이고 사유를 함께 싣는다 (아직 오지 않은 달도)', () => {
    const { cells, leaveReasons } = status({
      leavePeriods: [
        {
          startYear: 2026,
          startMonth: 6,
          endYear: 2026,
          endMonth: 7,
          reason: '무릎 부상',
        },
        { startYear: 2026, startMonth: 11, endYear: 2026, endMonth: 12 },
      ],
    });

    expect(cells[6]).toBe('LEAVE');
    expect(cells[7]).toBe('LEAVE');
    expect(leaveReasons[6]).toBe('무릎 부상');
    expect(cells[8]).toBe('UNPAID');
    expect(cells[11]).toBe('LEAVE');
    expect(leaveReasons[11]).toBeNull();
  });

  it('탈퇴한 달까지는 의무이고 그 뒤는 해당없음이다', () => {
    const { cells } = status({
      status: 'LEFT',
      leftAt: new Date(2026, 7, 20),
    });

    expect(cells[8]).toBe('UNPAID');
    expect(cells[9]).toBe('NONE');
    expect(cells[12]).toBe('NONE');
  });

  it('면제 기간 앞의 달은 일반 회원처럼, 면제 기간의 달은 아직 오지 않았어도 면제로 표시한다', () => {
    const { cells } = status({
      exemptMonths: FROM_APRIL,
      feeObligationStartAt: new Date(2025, 0, 1),
      paidMonths: new Set([1, 3]),
    });

    expect(cells[1]).toBe('PAID');
    expect(cells[2]).toBe('UNPAID');
    expect(cells[3]).toBe('PAID');
    expect(cells[4]).toBe('EXEMPT');
    expect(cells[10]).toBe('EXEMPT');
    expect(cells[11]).toBe('EXEMPT');
    expect(cells[12]).toBe('EXEMPT');
  });

  it('면제 기간의 달은 낸 기록이 있어도 면제이고, 이월할 납부로 보지 않는다', () => {
    const { cells, orphanPaidMonths } = status({
      exemptMonths: FROM_APRIL,
      feeObligationStartAt: new Date(2025, 0, 1),
      paidMonths: new Set(MONTHS),
    });

    expect(cells[3]).toBe('PAID');
    expect(cells[4]).toBe('EXEMPT');
    expect(cells[10]).toBe('EXEMPT');
    expect(orphanPaidMonths).toEqual([]);
  });

  it('지난 해를 보면 안 낸 달은 모두 미납이다', () => {
    const { cells } = status(
      { feeObligationStartAt: new Date(2024, 0, 1), paidMonths: new Set() },
      2025
    );

    expect(Object.values(cells).every((cell) => cell === 'UNPAID')).toBe(true);
  });

  it('의무가 없는 달에 납부가 걸려 있으면 따로 알려 준다', () => {
    const { orphanPaidMonths, cells } = status({
      paidMonths: new Set([2, 3, 4, 6]),
      leavePeriods: [
        { startYear: 2026, startMonth: 6, endYear: 2026, endMonth: 6 },
      ],
    });

    expect(cells[6]).toBe('LEAVE');
    expect(orphanPaidMonths).toEqual([2, 6]);
  });
});

describe('buildMemberYearStatus — 대시보드가 쓰는 값', () => {
  it('의무월·휴회월·납부 수를 본인 기준으로 계산한다', () => {
    const result = status({
      leavePeriods: [
        { startYear: 2026, startMonth: 7, endYear: 2026, endMonth: 8 },
      ],
    });

    expect(result).toMatchObject({
      id: 1,
      userId: 11,
      name: '가나다',
      type: 'regular',
      couplePartnerName: null,
      firstObligationMonth: 3,
      obligationMonths: [3, 4, 5, 6, 9, 10, 11, 12],
      leaveMonths: [7, 8],
      totalMonths: 8,
      paidCount: 3,
      feeObligationStartMonth: '2026.03',
      isLeft: false,
      leftAtFormatted: null,
    });
    expect(result.leftMonth).toBeUndefined();
    expect(result.payments[3]).toBe(true);
    expect(result.payments[6]).toBe(false);
    expect(result.payments[1]).toBe(false);
  });

  it('면제 달은 납부 수와 납부 대상 개월에서 빼고, 의무월에는 남긴다', () => {
    const result = status({
      exemptMonths: FROM_APRIL,
      feeObligationStartAt: new Date(2025, 0, 1),
      paidMonths: new Set(MONTHS),
    });

    expect(result).toMatchObject({
      paidCount: 3,
      totalMonths: 3,
      exemptMonths: FROM_APRIL,
      obligationMonths: MONTHS,
    });
  });

  it('1년 전체가 면제면 납부 대상 개월이 없다', () => {
    const result = status({
      exemptMonths: MONTHS,
      feeObligationStartAt: new Date(2025, 0, 1),
      paidMonths: new Set([1, 2]),
    });

    expect(result).toMatchObject({ paidCount: 0, totalMonths: 0 });
  });

  it('면제·부부·탈퇴를 구분한다', () => {
    expect(status({ exemptMonths: FROM_APRIL, isCouple: true })).toMatchObject({
      type: 'exempt',
      isCouple: true,
    });
    expect(status().isCouple).toBe(false);
    expect(
      status({ isCouple: true, couplePartnerName: '라마바' })
    ).toMatchObject({ type: 'couple', couplePartnerName: '라마바' });
    expect(
      status({ status: 'LEFT', leftAt: new Date(2026, 7, 20) })
    ).toMatchObject({ isLeft: true, leftMonth: 8, leftAtFormatted: '2026.08' });
  });

  it('탈퇴하지 않은 회원의 탈퇴일은 보지 않는다', () => {
    // 복귀한 회원에게 예전 탈퇴일이 남아 있는 경우
    const result = status({ leftAt: new Date(2026, 3, 1) });

    expect(result.isLeft).toBe(false);
    expect(result.obligationMonths).toContain(12);
  });

  it('이름이 없으면 자리표시 이름을 쓰고, 직책을 그대로 싣는다', () => {
    expect(status({ name: null }).name).toBe('(이름 없음)');
    expect(status({ position: '총무', positionOrder: 3 })).toMatchObject({
      position: '총무',
      positionOrder: 3,
    });
  });

  it('dues에 달마다 내야 할 금액을 싣는다', () => {
    expect(
      status({
        dueByMonth: new Map([
          [1, 25000],
          [2, 20000],
        ]),
      }).dues
    ).toEqual({ 1: 25000, 2: 20000 });
    expect(status().dues).toEqual({});
  });

  it('annualPaid에 연납으로 낸 달의 몫 금액을 싣는다', () => {
    expect(
      status({
        paidMonths: new Set([3, 4]),
        annualPaidMonths: new Set([3, 4]),
        annualPaidAmounts: new Map([
          [3, 22500],
          [4, 22500],
        ]),
      }).annualPaid
    ).toEqual({ 3: 22500, 4: 22500 });
    expect(status().annualPaid).toEqual({});
  });
});

describe('sortForExport', () => {
  it('직책이 있는 회원을 정한 순서대로 먼저, 나머지는 가나다순으로 둔다', () => {
    const rows = [
      status({ id: 3, name: '다라마' }),
      status({ id: 2, name: '나다라', position: '총무', positionOrder: 2 }),
      status({ id: 5, name: '하하하', position: '이사' }),
      status({ id: 1, name: '마바사', position: '회장', positionOrder: 1 }),
      status({ id: 4, name: '가나다' }),
    ];

    expect(sortForExport(rows).map((row) => row.name)).toEqual([
      '마바사',
      '나다라',
      '하하하',
      '가나다',
      '다라마',
    ]);
  });
});

describe('buildMemberYearStatus — 부족', () => {
  const amounts = (entries: Record<number, number>) =>
    new Map(Object.entries(entries).map(([m, v]) => [Number(m), v]));
  const due25k = new Map(
    [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => [m, 25000])
  );

  it('내야 할 금액보다 적게 낸 달은 부족이고, 남은 금액을 싣는다', () => {
    const result = status({
      monthlyPaidAmounts: amounts({ 3: 25000, 4: 25000, 5: 20000 }),
      dueByMonth: due25k,
    });

    expect(result.cells[5]).toBe('PARTIAL');
    expect(result.shortfalls).toEqual({ 5: 5000 });
  });

  it('내야 할 금액 이상이면 완납이다 (더 낸 달도 완납)', () => {
    const result = status({
      monthlyPaidAmounts: amounts({ 3: 25000, 4: 25000, 5: 39286 }),
      dueByMonth: due25k,
    });

    expect(result.cells[5]).toBe('PAID');
    expect(result.shortfalls).toEqual({});
  });

  it('연납한 달은 금액과 상관없이 완납이다', () => {
    const result = status({
      monthlyPaidAmounts: amounts({ 3: 25000, 4: 25000 }),
      annualPaidMonths: new Set([5]),
      dueByMonth: due25k,
    });

    expect(result.cells[5]).toBe('PAID');
    expect(result.shortfalls).toEqual({});
  });

  it('부족한 달은 낸 달로 세지 않는다', () => {
    const result = status({
      monthlyPaidAmounts: amounts({ 3: 25000, 4: 25000, 5: 20000 }),
      dueByMonth: due25k,
    });

    expect(result.paidCount).toBe(2);
    expect(result.payments[5]).toBe(false);
  });

  it('내야 할 금액을 모르면 지금처럼 완납이다', () => {
    const result = status({
      monthlyPaidAmounts: amounts({ 3: 25000, 4: 25000, 5: 20000 }),
    });

    expect(result.cells[5]).toBe('PAID');
    expect(result.shortfalls).toEqual({});
    expect(result.paidCount).toBe(3);
  });

  it('면제 달에 모자란 금액이 있어도 면제 칸이고 부족을 싣지 않는다', () => {
    const result = status({
      exemptMonths: [5],
      monthlyPaidAmounts: amounts({ 3: 25000, 4: 25000, 5: 20000 }),
      dueByMonth: due25k,
    });

    expect(result.cells[5]).toBe('EXEMPT');
    expect(result.shortfalls).toEqual({});
  });

  it('의무 시작 전 달에 모자란 금액이 있어도 부족을 싣지 않는다', () => {
    const result = status({
      paidMonths: new Set([2, 3, 4, 5]),
      monthlyPaidAmounts: amounts({ 2: 10000, 3: 25000, 4: 25000, 5: 25000 }),
      dueByMonth: new Map([[2, 25000], ...due25k]),
    });

    expect(result.cells[2]).toBe('NONE');
    expect(result.shortfalls).toEqual({});
    expect(result.payments[2]).toBe(false);
  });
});

describe('buildMemberYearStatus — 초과', () => {
  it('처리하지 않은 초과 금액을 그 달에 싣는다', () => {
    const result = status({
      monthlyPaidAmounts: new Map([
        [3, 25000],
        [4, 25000],
        [5, 25000],
      ]),
      dueByMonth: new Map([
        [3, 25000],
        [4, 25000],
        [5, 25000],
      ]),
      overpayByMonth: new Map([[5, 5000]]),
    });

    expect(result.overpays).toEqual({ 5: 5000 });
    expect(result.cells[5]).toBe('PAID');
  });

  it('초과를 모르면 비어 있다', () => {
    expect(status({}).overpays).toEqual({});
  });
});
