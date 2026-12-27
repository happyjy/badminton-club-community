import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, within } from '@testing-library/react';

import {
  leftoverAfterSelections,
  shortfallFillNotice,
  won,
} from '@/components/organisms/membership-fee/paymentRecordDisplay';
import { PaymentRecordSheet } from '@/components/organisms/membership-fee/PaymentRecordSheet';

import type { PaymentRecord } from '@/types/membership-fee.types';

const record = (over: Partial<PaymentRecord> = {}): PaymentRecord => ({
  id: 'r1',
  batchId: 'b1',
  clubId: 1,
  transactionDate: new Date(2026, 4, 10),
  depositorName: '가나다',
  amount: 25000,
  memo: null,
  matchedMemberId: 1,
  matchedMembers: [{ id: 'm1', clubMemberId: 1 }],
  status: 'MATCHED',
  errorReason: null,
  kind: 'FEE',
  kindReason: null,
  nonFeeAmount: 0,
  nonFeeKind: null,
  monthHints: null,
  needsReview: false,
  note: null,
  createdAt: new Date(2026, 4, 10),
  updatedAt: new Date(2026, 4, 10),
  ...over,
});

const renderSheet = (r: PaymentRecord, onConfirm = jest.fn()) =>
  render(
    <PaymentRecordSheet
      record={r}
      onClose={() => {}}
      members={[]}
      year={2026}
      onUpdateMember={() => {}}
      onUpdateRecord={() => {}}
      onAdvanceStartMonth={() => {}}
      onConfirm={onConfirm}
      onUnconfirm={() => {}}
      onSkip={() => {}}
      onUnskip={() => {}}
    />
  );

const sheet = () => within(screen.getByRole('dialog'));

describe('PaymentRecordSheet — 부족분 채우기와 초과 안내', () => {
  it('부족분 채우기 건을 열면 그 달이 골라져 있고 채울 금액을 알린다', () => {
    const onConfirm = jest.fn();
    renderSheet(
      record({
        amount: 5000,
        suggestedSelections: [{ year: 2026, month: 12 }],
        partialPaidMonth: { year: 2026, month: 12 },
        partialRemaining: 5000,
        monthlyCap: 25000,
      }),
      onConfirm
    );

    expect(
      sheet().getByText('2026년 12월 부족 5,000원을 채웁니다')
    ).toBeTruthy();
    expect(sheet().getByLabelText('확정할 연도·월').textContent).toContain(
      '2026년 12월'
    );
    // 기본 선택과 같은 일을 하는 버튼은 숨긴다
    expect(sheet().queryByRole('button', { name: /부족분 채우기/ })).toBeNull();
    // 남은 금액을 정확히 채우므로 초과는 없다
    expect(sheet().queryByText(/은 입금 건에 남습니다/)).toBeNull();
  });

  it('부족 안내를 납부월 아래에 보인다', () => {
    renderSheet(
      record({
        suggestedSelections: [{ year: 2026, month: 6 }],
        notices: ['2026년 5월 부족 5,000원이 남아 있음'],
      })
    );

    const section = sheet().getByRole('region', { name: '납부월' });
    expect(
      within(section).getByText('2026년 5월 부족 5,000원이 남아 있음').className
    ).toContain('text-caption');
  });

  it('초과가 생기는 선택이면 확정 전에 알린다', () => {
    renderSheet(
      record({
        amount: 30000,
        suggestedSelections: [{ year: 2026, month: 5 }],
        monthlyCap: 25000,
      })
    );

    expect(sheet().getByText('초과 5,000원은 입금 건에 남습니다')).toBeTruthy();
  });

  it('한도를 모르거나 회비가 아닌 금액이 있으면 초과를 알리지 않는다', () => {
    renderSheet(
      record({
        amount: 30000,
        suggestedSelections: [{ year: 2026, month: 5 }],
        monthlyCap: null,
      })
    );
    expect(sheet().queryByText(/은 입금 건에 남습니다/)).toBeNull();
  });

  it('회비가 아닌 금액이 있는 건은 고른 달이 다 받지 못해도 입금 건에 남는다고 하지 않는다', () => {
    renderSheet(
      record({
        amount: 35000,
        nonFeeAmount: 5000,
        nonFeeKind: 'JOINING_FEE',
        suggestedSelections: [{ year: 2026, month: 5 }],
        monthlyCap: 25000,
      })
    );
    expect(sheet().queryByText(/은 입금 건에 남습니다/)).toBeNull();
  });

  it('부족한 달과 다음 달을 고른 채우기 계획은 다 들어가면 초과를 알리지 않고 채우기 버튼을 보인다', () => {
    // 남은 5,000원 + 단가 25,000원 × 1개월
    renderSheet(
      record({
        amount: 30000,
        suggestedSelections: [
          { year: 2026, month: 5 },
          { year: 2026, month: 6 },
        ],
        partialPaidMonth: { year: 2026, month: 5 },
        partialRemaining: 5000,
        monthlyCap: 25000,
      })
    );

    expect(sheet().getByLabelText('확정할 연도·월').textContent).toContain(
      '2026년 5, 6월'
    );
    expect(
      sheet().getByText('2026년 5월 부족 5,000원을 채웁니다')
    ).toBeTruthy();
    expect(sheet().queryByText(/은 입금 건에 남습니다/)).toBeNull();
    expect(
      sheet().getByRole('button', { name: '2026년 5월 부족분 채우기' })
    ).toBeTruthy();
  });

  it('고른 달을 모두 빼면 초과를 알리지 않는다', () => {
    renderSheet(
      record({
        amount: 30000,
        suggestedSelections: [{ year: 2026, month: 5 }],
        monthlyCap: 25000,
      })
    );
    expect(sheet().getByText('초과 5,000원은 입금 건에 남습니다')).toBeTruthy();

    fireEvent.click(sheet().getByRole('button', { name: '2026년 5월 제거' }));

    expect(sheet().queryByText(/은 입금 건에 남습니다/)).toBeNull();
  });

  it('채우는 달을 선택에서 빼면 채운다는 안내를 숨긴다', () => {
    renderSheet(
      record({
        amount: 5000,
        suggestedSelections: [{ year: 2026, month: 12 }],
        partialPaidMonth: { year: 2026, month: 12 },
        partialRemaining: 5000,
        monthlyCap: 25000,
      })
    );

    fireEvent.click(sheet().getByRole('button', { name: '2026년 12월 제거' }));

    expect(sheet().queryByText(/을 채웁니다/)).toBeNull();
  });

  it('남은 금액보다 적게 들어오면 그중 채우는 금액만 알린다', () => {
    renderSheet(
      record({
        amount: 3000,
        suggestedSelections: [{ year: 2026, month: 5 }],
        partialPaidMonth: { year: 2026, month: 5 },
        partialRemaining: 5000,
        monthlyCap: 25000,
        reviewReasons: ['2026년 5월 부족분 일부 채움 (남은 2,000원)'],
      })
    );

    expect(
      sheet().getByText('2026년 5월 부족 5,000원 중 3,000원을 채웁니다')
    ).toBeTruthy();
    expect(
      sheet().queryByText('2026년 5월 부족 5,000원을 채웁니다')
    ).toBeNull();
  });

  it('부부 몫 달을 한도까지 채우는 입금은 남은 자리를 다 쓰므로 초과를 알리지 않는다', () => {
    // 부부 몫으로 2,500원, 한도로 5,000원이 남은 달에 5,000원
    renderSheet(
      record({
        amount: 5000,
        suggestedSelections: [{ year: 2026, month: 12 }],
        partialPaidMonth: { year: 2026, month: 12 },
        partialRemaining: 2500,
        partialRoom: 5000,
        monthlyCap: 25000,
      })
    );

    expect(
      sheet().getByText('2026년 12월 부족 2,500원을 채웁니다')
    ).toBeTruthy();
    expect(sheet().queryByText(/은 입금 건에 남습니다/)).toBeNull();
  });
});

describe('leftoverAfterSelections', () => {
  const base = record({
    amount: 30000,
    monthlyCap: 25000,
    partialPaidMonth: { year: 2026, month: 5 },
    partialRemaining: 5000,
  });

  it('부족분 채우기 달은 남은 금액으로, 다른 달은 한도로 센다', () => {
    expect(leftoverAfterSelections(base, [{ year: 2026, months: [5] }])).toBe(
      25000
    );
    expect(
      leftoverAfterSelections(base, [{ year: 2026, months: [5, 6] }])
    ).toBeNull();
    expect(won(25000)).toBe('25,000원');
  });

  it('채우는 달에 남은 자리가 있으면 남은 금액 대신 그 자리로 센다', () => {
    const couple = { ...base, partialRemaining: 2500, partialRoom: 5000 };
    expect(
      leftoverAfterSelections({ ...couple, amount: 5000 }, [
        { year: 2026, months: [5] },
      ])
    ).toBeNull();
    expect(
      leftoverAfterSelections({ ...couple, amount: 8000 }, [
        { year: 2026, months: [5] },
      ])
    ).toBe(3000);
  });

  it('고른 달이 없으면 null이다', () => {
    expect(leftoverAfterSelections(base, [])).toBeNull();
    expect(leftoverAfterSelections(base, [{ year: 2026, months: [] }])).toBe(
      null
    );
  });

  it('회비가 아닌 금액이 있으면 null이다', () => {
    expect(
      leftoverAfterSelections({ ...base, nonFeeAmount: 5000 }, [
        { year: 2026, months: [6] },
      ])
    ).toBeNull();
  });
});

describe('shortfallFillNotice', () => {
  const base = record({
    amount: 5000,
    partialPaidMonth: { year: 2026, month: 5 },
    partialRemaining: 5000,
  });
  const may = [{ year: 2026, months: [5] }];

  it('채우는 달을 고르면 남은 금액을 채운다고 알린다', () => {
    expect(shortfallFillNotice(base, may)).toBe(
      '2026년 5월 부족 5,000원을 채웁니다'
    );
    expect(
      shortfallFillNotice({ ...base, amount: 30000 }, [
        { year: 2026, months: [5, 6] },
      ])
    ).toBe('2026년 5월 부족 5,000원을 채웁니다');
  });

  it('회비 금액이 남은 금액보다 적으면 그중 채우는 금액을 적는다', () => {
    expect(shortfallFillNotice({ ...base, amount: 3000 }, may)).toBe(
      '2026년 5월 부족 5,000원 중 3,000원을 채웁니다'
    );
    // 회비 금액은 회비가 아닌 금액을 뗀 나머지다
    expect(
      shortfallFillNotice({ ...base, amount: 13000, nonFeeAmount: 10000 }, may)
    ).toBe('2026년 5월 부족 5,000원 중 3,000원을 채웁니다');
  });

  it('채우는 달을 고르지 않았거나 채우는 달이 없으면 null이다', () => {
    expect(shortfallFillNotice(base, [])).toBeNull();
    expect(shortfallFillNotice(base, [{ year: 2026, months: [6] }])).toBeNull();
    expect(shortfallFillNotice({ ...base, partialPaidMonth: null }, may)).toBe(
      null
    );
    expect(shortfallFillNotice({ ...base, partialRemaining: null }, may)).toBe(
      null
    );
  });
});
