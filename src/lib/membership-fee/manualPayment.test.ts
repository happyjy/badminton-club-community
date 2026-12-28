import { describe, expect, it } from '@jest/globals';

import {
  manualPaymentBlockReason as block,
  type ManualPaymentTarget,
} from './manualPayment';

/** 2026년 1월부터 의무인 활동 회원. 휴회·면제·납부 없음 */
const target = (
  over: Partial<ManualPaymentTarget> = {}
): ManualPaymentTarget => ({
  status: 'APPROVED',
  feeObligationStartAt: new Date(2026, 0, 1),
  leftAt: null,
  leavePeriods: [],
  exemptions: [],
  paidMonths: [],
  ...over,
});

describe('manualPaymentBlockReason', () => {
  it('의무가 있고 납부가 없는 달은 넣을 수 있다', () => {
    expect(block(target(), 2026, 9)).toBeNull();
  });

  it('이미 납부가 있는 달은 막는다', () => {
    expect(
      block(
        target({ paidMonths: [{ year: 2026, month: 9, amount: 25000 }] }),
        2026,
        9
      )
    ).toBe('이미 납부가 있는 달입니다');
  });

  it('부족한 달에는 한도까지 직접 추가할 수 있다', () => {
    const partial = target({
      paidMonths: [{ year: 2026, month: 5, amount: 20000 }],
    });
    expect(
      block(partial, 2026, 5, { amount: 5000, cap: 25000, due: 25000 })
    ).toBeNull();
  });

  it('한도를 넘으면 더 넣을 수 있는 금액을 알린다', () => {
    const partial = target({
      paidMonths: [{ year: 2026, month: 5, amount: 20000 }],
    });
    expect(
      block(partial, 2026, 5, { amount: 10000, cap: 25000, due: 25000 })
    ).toBe('이 달에 더 넣을 수 있는 금액은 5,000원입니다');
  });

  it('한도가 없거나 이미 한도까지 찼으면 지금 문구로 막는다', () => {
    const partial = target({
      paidMonths: [{ year: 2026, month: 5, amount: 20000 }],
    });
    expect(
      block(partial, 2026, 5, { amount: 5000, cap: null, due: 25000 })
    ).toBe('이미 납부가 있는 달입니다');
    const full = target({
      paidMonths: [{ year: 2026, month: 5, amount: 25000 }],
    });
    expect(block(full, 2026, 5, { amount: 1000, cap: 25000, due: 25000 })).toBe(
      '이미 납부가 있는 달입니다'
    );
  });

  it('부부 몫 달은 완납이면 더 넣을 수 없고, 덜 냈으면 한도까지 넣을 수 있다', () => {
    const paid = (amount: number) =>
      target({ paidMonths: [{ year: 2026, month: 5, amount }] });
    const fill = (amount: number) => ({ amount, cap: 25000, due: 22500 });
    expect(block(paid(22500), 2026, 5, fill(2500))).toBe(
      '이미 납부가 있는 달입니다'
    );
    expect(block(paid(20000), 2026, 5, fill(5000))).toBeNull();
    expect(block(paid(20000), 2026, 5, fill(6000))).toBe(
      '이 달에 더 넣을 수 있는 금액은 5,000원입니다'
    );
  });

  it('다른 해의 같은 달 납부는 막지 않는다', () => {
    expect(
      block(
        target({ paidMonths: [{ year: 2025, month: 9, amount: 25000 }] }),
        2026,
        9
      )
    ).toBeNull();
  });

  it('가입 전·휴회 달은 의무가 없어 막는다', () => {
    expect(
      block(target({ feeObligationStartAt: new Date(2026, 9, 1) }), 2026, 9)
    ).toBe('회비 의무가 없는 달입니다');
    expect(
      block(
        target({
          leavePeriods: [
            { startYear: 2026, startMonth: 9, endYear: 2026, endMonth: 9 },
          ],
        }),
        2026,
        9
      )
    ).toBe('회비 의무가 없는 달입니다');
  });

  it('탈퇴 회원은 탈퇴월 뒤를 막고, 다시 돌아온 회원은 예전 탈퇴일을 보지 않는다', () => {
    expect(
      block(target({ status: 'LEFT', leftAt: new Date(2026, 7, 20) }), 2026, 9)
    ).toBe('회비 의무가 없는 달입니다');
    expect(
      block(
        target({ status: 'APPROVED', leftAt: new Date(2026, 7, 20) }),
        2026,
        9
      )
    ).toBeNull();
  });

  it('면제 기간의 달은 막는다', () => {
    expect(
      block(
        target({ exemptions: [{ year: 2026, startMonth: 4, endMonth: 12 }] }),
        2026,
        9
      )
    ).toBe('면제 기간인 달입니다');
  });
});
