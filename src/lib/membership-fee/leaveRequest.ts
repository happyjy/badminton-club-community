import { isMonthInLeave } from './feeObligation';
import { kstYearMonth } from './kst';

import type { LeavePeriod } from './feeObligation';

/**
 * 회원이 내는 휴회 신청의 기간 규칙.
 * 미리보기·신청 API와 화면이 같은 판정을 쓰도록 순수 함수로 둔다.
 */

export type YearMonth = { year: number; month: number };

/** 클럽 설정에 값이 없을 때 한 번에 신청할 수 있는 최대 개월 수 */
export const DEFAULT_LEAVE_REQUEST_MAX_MONTHS = 2;

/** 'YYYY-MM' 문자열만 받는다. 월은 1~12, 연도는 1 이상 */
export function parseYearMonth(value: unknown): YearMonth | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 1 || month < 1 || month > 12) return null;
  return { year, month };
}

/** 시작·끝을 모두 포함한 개월 수 */
export function leaveMonthCount(start: YearMonth, end: YearMonth): number {
  return (end.year - start.year) * 12 + (end.month - start.month) + 1;
}

function formatYearMonth({ year, month }: YearMonth): string {
  return `${year}.${String(month).padStart(2, '0')}`;
}

/** "2026.12 ~ 2027.01". 끝이 없으면 "2026.12 ~ 미정" */
export function formatLeaveRange(
  start: YearMonth,
  end: YearMonth | null
): string {
  return `${formatYearMonth(start)} ~ ${end ? formatYearMonth(end) : '미정'}`;
}

export interface LeaveRequestRuleInput {
  start: YearMonth;
  end: YearMonth;
  maxMonths: number;
  feeStartAt: Date | null;
  feeExcluded: boolean;
  /** 그 회원의 MemberLeave (끝 없는 것 포함) */
  leaves: LeavePeriod[];
  pendingRequests: {
    startYear: number;
    startMonth: number;
    endYear: number;
    endMonth: number;
  }[];
}

/** 신청할 수 없으면 사유를, 신청할 수 있으면 null */
export function leaveRequestBlockReason(
  input: LeaveRequestRuleInput
): string | null {
  const { start, end, maxMonths, feeStartAt, feeExcluded } = input;

  if (feeExcluded) return '회비 대상이 아닌 회원입니다';

  const count = leaveMonthCount(start, end);
  if (count < 1) return '끝나는 달이 시작하는 달보다 빠릅니다';
  if (count > maxMonths) {
    return `한 번에 최대 ${maxMonths}개월까지 신청할 수 있습니다`;
  }

  if (feeStartAt) {
    const feeStart = kstYearMonth(feeStartAt);
    const before =
      start.year < feeStart.year ||
      (start.year === feeStart.year && start.month < feeStart.month);
    if (before) return '회비를 내기 시작한 달보다 앞선 달은 신청할 수 없습니다';
  }

  // 여기까지 왔으면 범위는 maxMonths 이하라 달마다 돌아도 부담이 없다
  const existing: LeavePeriod[] = [...input.leaves, ...input.pendingRequests];
  let year = start.year;
  let month = start.month;
  for (let i = 0; i < count; i += 1) {
    if (existing.some((p) => isMonthInLeave(year, month, p))) {
      return '이미 휴회 중이거나 신청한 달과 겹칩니다';
    }
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return null;
}
