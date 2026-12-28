import { isMonthExempt, type ExemptionPeriod } from './exemption';
import { isMonthObligated, type LeavePeriod } from './feeObligation';

/**
 * 납부 직접 추가: 통장 입금 없이 낸 것으로 칠 달(다른 계좌로 보냄·현금 등)을 넣는다.
 * 입금이 없는 납부(MembershipPayment.paymentRecordId = null)로 저장한다.
 */

const won = (amount: number) => `${amount.toLocaleString('ko-KR')}원`;

/** 고를 수 있는 사유. 기타면 관리자가 쓴 글을 저장한다 */
export const MANUAL_PAYMENT_REASONS = [
  '다른 계좌로 보냄',
  '현금으로 받음',
  '기타',
] as const;

export interface ManualPaymentTarget {
  status: string;
  feeObligationStartAt: Date | null;
  leftAt: Date | null;
  leavePeriods: LeavePeriod[];
  exemptions: ExemptionPeriod[];
  /** 이미 납부가 있는 달 (입금이든 직접 추가든) */
  paidMonths: { year: number; month: number; amount: number }[];
}

/** 넣을 수 없으면 그 까닭(화면에 보일 문구), 넣을 수 있으면 null */
export function manualPaymentBlockReason(
  target: ManualPaymentTarget,
  year: number,
  month: number,
  fill?: { amount: number; cap: number | null; due: number | null }
): string | null {
  const paidInMonth = target.paidMonths.filter(
    (paid) => paid.year === year && paid.month === month
  );
  if (paidInMonth.length > 0) {
    // 덜 낸 달(합 < due)에만 한도(cap)까지 더 넣을 수 있다. 완납이거나 기준을 모르면 막는다.
    const sum = paidInMonth.reduce((total, paid) => total + paid.amount, 0);
    if (
      !fill ||
      fill.cap == null ||
      fill.due == null ||
      sum >= fill.due ||
      fill.cap - sum <= 0
    ) {
      return '이미 납부가 있는 달입니다';
    }
    if (sum + fill.amount > fill.cap) {
      return `이 달에 더 넣을 수 있는 금액은 ${won(fill.cap - sum)}입니다`;
    }
  }
  // 다시 돌아온 회원에게 예전 탈퇴일이 남아 있을 수 있어, 탈퇴 상태일 때만 본다 (memberYearStatus와 같다).
  const leftAt = target.status === 'LEFT' ? target.leftAt : null;
  if (
    !isMonthObligated(
      year,
      month,
      target.feeObligationStartAt,
      target.leavePeriods,
      leftAt
    )
  ) {
    return '회비 의무가 없는 달입니다';
  }
  if (isMonthExempt(target.exemptions, year, month)) {
    return '면제 기간인 달입니다';
  }
  return null;
}
