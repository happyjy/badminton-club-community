import { describe, expect, it } from '@jest/globals';

import {
  approvalConfirmLines,
  approvalToastMessage,
} from './leaveApprovalMessage';

const moved = (...to: Array<[number, number]>) =>
  to.map(([year, month]) => ({
    from: { year: 2026, month: 1 },
    to: { year, month },
    amount: 25000,
  }));

describe('approvalToastMessage', () => {
  it('같은 해의 달은 첫 달에만 연도를 쓴다', () => {
    expect(approvalToastMessage(moved([2027, 2], [2027, 3]))).toBe(
      '승인했어요 · 낸 회비 2건을 2027년 2월·3월로 넘겼어요'
    );
  });

  it('해가 바뀌면 그 달에 연도를 다시 쓴다', () => {
    expect(approvalToastMessage(moved([2026, 12], [2027, 1]))).toBe(
      '승인했어요 · 낸 회비 2건을 2026년 12월·2027년 1월로 넘겼어요'
    );
  });

  it('같은 달로 옮긴 건은 한 번만 쓰고 건수는 옮긴 건 수다', () => {
    expect(approvalToastMessage(moved([2027, 3], [2027, 2], [2027, 3]))).toBe(
      '승인했어요 · 낸 회비 3건을 2027년 2월·3월로 넘겼어요'
    );
  });

  it('옮긴 게 없으면 승인만 알린다', () => {
    expect(approvalToastMessage([])).toBe('휴회를 승인했어요');
  });
});

describe('approvalConfirmLines', () => {
  it('줄마다 달·금액(천 단위 쉼표)·사유를 쓴다', () => {
    expect(
      approvalConfirmLines([
        { year: 2026, month: 12, amount: 25000, reason: '옮길 달이 없어요' },
        { year: 2027, month: 1, amount: 50000, reason: '이미 납부했어요' },
      ])
    ).toBe(
      '• 2026년 12월 25,000원: 옮길 달이 없어요\n• 2027년 1월 50,000원: 이미 납부했어요'
    );
  });
});
