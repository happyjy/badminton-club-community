import { PaymentRecordStatus } from '@prisma/client';

import {
  NON_FEE_KIND_LABEL,
  PAYMENT_KIND_LABEL,
} from '@/lib/membership-fee/paymentKind';
import { PaymentRecord } from '@/types/membership-fee.types';

export { NON_FEE_KIND_LABEL, PAYMENT_KIND_LABEL };

type YearMonth = { year: number; month: number };

export type YearMonthSelection = { year: number; months: number[] };

export type PaymentRecordSortBy =
  'transactionDate' | 'depositorName' | 'amount' | 'matchedMember' | 'status';

export interface PaymentRecordMember {
  id: number;
  /** 회원 상세·의무 시작월 수정에 쓴다 */
  userId?: number;
  name: string | null;
  status?: string;
  leftAt?: string | null;
}

export const FEE_RECORD_STATUS_LABEL: Record<PaymentRecordStatus, string> = {
  PENDING: '대기',
  MATCHED: '매칭됨',
  CONFIRMED: '확정',
  ERROR: '에러',
  SKIPPED: '건너뜀',
};

export function getRecordMemberIds(record: PaymentRecord): number[] {
  if (record.matchedMembers && record.matchedMembers.length > 0) {
    return record.matchedMembers.map((m) => m.clubMemberId);
  }
  if (record.matchedMemberId) {
    return [record.matchedMemberId];
  }
  return [];
}

export function formatMatchedMembers(record: PaymentRecord): string {
  if (record.matchedMembers && record.matchedMembers.length > 0) {
    return record.matchedMembers
      .map((m) => m.clubMember?.name ?? '(이름 없음)')
      .join(', ');
  }
  return record.matchedMember?.name ?? '';
}

/** "2025년 5월, 6월 / 2026년 1월" */
export function formatConfirmedMonths(record: PaymentRecord): string {
  const payments = record.payments ?? [];
  if (payments.length === 0) return '';

  const byYear = new Map<number, number[]>();
  for (const p of payments) {
    const months = byYear.get(p.year) ?? [];
    if (!months.includes(p.month)) months.push(p.month);
    byYear.set(p.year, months);
  }

  return Array.from(byYear.entries())
    .sort(([a], [b]) => a - b)
    .map(([y, months]) => {
      months.sort((a, b) => a - b);
      return `${y}년 ${months.map((m) => `${m}월`).join(', ')}`;
    })
    .join(' / ');
}

export function confirmedLabel(record: PaymentRecord): string {
  const months = formatConfirmedMonths(record);
  return months ? `확정됨 (${months})` : '확정됨';
}

/** 최종 납부월 + 1개월 (차기월) 계산 */
export function getNextMonth(ym: { year: number; month: number }): {
  year: number;
  month: number;
} {
  if (ym.month === 12) return { year: ym.year + 1, month: 1 };
  return { year: ym.year, month: ym.month + 1 };
}

export function formatTransactionDate(date: Date | string): string {
  return new Date(date).toLocaleDateString('ko-KR');
}

export const won = (amount: number) => `${amount.toLocaleString('ko-KR')}원`;

/**
 * 입금액. 회비가 아닌 금액을 뗐으면 "회비 25,000원 + 가입비 100,000원"처럼 나눠 적는다.
 */
export function formatFeeAmount(record: PaymentRecord): string {
  if (!record.nonFeeAmount) return won(record.amount);
  const kind = record.nonFeeKind
    ? NON_FEE_KIND_LABEL[record.nonFeeKind]
    : '회비 아님';
  return `회비 ${won(record.amount - record.nonFeeAmount)} + ${kind} ${won(record.nonFeeAmount)}`;
}

/** 연·월 목록을 확정 요청의 모양(연도별 달 목록)으로 묶는다 */
export function groupSelectionsByYear(
  months: YearMonth[]
): YearMonthSelection[] {
  const byYear = new Map<number, number[]>();
  for (const { year, month } of months) {
    const list = byYear.get(year) ?? [];
    if (!list.includes(month)) list.push(month);
    byYear.set(year, list);
  }
  return Array.from(byYear.entries())
    .sort(([a], [b]) => a - b)
    .map(([year, list]) => ({ year, months: list.sort((a, b) => a - b) }));
}

/** "2026년 6, 7월", 해가 다르면 "2025년 12월 / 2026년 1월" */
export function formatYearMonths(months: YearMonth[]): string {
  return groupSelectionsByYear(months)
    .map(({ year, months: list }) => `${year}년 ${list.join(', ')}월`)
    .join(' / ');
}

const isSelected = (selections: YearMonthSelection[], ym: YearMonth) =>
  selections.some(
    ({ year, months }) => year === ym.year && months.includes(ym.month)
  );

/**
 * 고른 달에 넣고도 입금 건에 남는 금액. 알 수 없거나 남지 않으면 null.
 * 부족분을 채우는 달은 그 달에 더 넣을 수 있는 금액(없으면 남은 금액)으로, 나머지 달은 한 달 한도로 센다.
 * 부부 몫인 달은 확정이 한도까지 채우므로 남은 금액보다 더 들어간다.
 * 고른 달이 없으면 아직 넣을 곳을 정하지 않은 것이라 null이다.
 * 서버는 회비가 아닌 금액이 없는 건만 남은 금액을 초과로 기록하므로 그때만 알린다.
 */
export function leftoverAfterSelections(
  record: PaymentRecord,
  selections: YearMonthSelection[]
): number | null {
  const cap = record.monthlyCap;
  if (cap == null || record.nonFeeAmount !== 0) return null;
  if (selections.every(({ months }) => months.length === 0)) return null;
  const partial = record.partialPaidMonth;
  const filled = partial ? partial.year * 12 + partial.month : null;
  const fillRoom = record.partialRoom ?? record.partialRemaining ?? 0;
  const used = selections.reduce(
    (sum, { year, months }) =>
      sum +
      months.reduce(
        (acc, month) => acc + (year * 12 + month === filled ? fillRoom : cap),
        0
      ),
    0
  );
  const leftover = record.amount - used;
  return leftover > 0 ? leftover : null;
}

/**
 * 고른 달에 부족분을 채우는 달이 있을 때 그 달에 채우는 금액을 알린다. 아니면 null.
 * 회비 금액이 남은 금액보다 적으면 남은 금액 중 얼마를 채우는지 적는다.
 */
export function shortfallFillNotice(
  record: PaymentRecord,
  selections: YearMonthSelection[]
): string | null {
  const partial = record.partialPaidMonth;
  const remaining = record.partialRemaining;
  if (!partial || remaining == null || !isSelected(selections, partial)) {
    return null;
  }
  const fill = Math.min(record.amount - record.nonFeeAmount, remaining);
  if (fill <= 0) return null;
  const month = `${partial.year}년 ${partial.month}월`;
  return fill === remaining
    ? `${month} 부족 ${won(remaining)}을 채웁니다`
    : `${month} 부족 ${won(remaining)} 중 ${won(fill)}을 채웁니다`;
}
