import { describe, expect, it, jest } from '@jest/globals';
import { render, screen, within } from '@testing-library/react';

import {
  leftoverAfterSelections,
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

  it('회비가 아닌 금액이 있으면 null이다', () => {
    expect(
      leftoverAfterSelections({ ...base, nonFeeAmount: 5000 }, [
        { year: 2026, months: [6] },
      ])
    ).toBeNull();
  });
});
