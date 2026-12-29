import type { MemberPaymentStatus } from '@/types/membership-fee.types';

import { monthShortfall } from './expectedAmount';
import {
  getFirstObligationMonth,
  getObligationMonths,
  isMonthInLeave,
  isMonthObligated,
  type LeavePeriod,
} from './feeObligation';
import { kstYearMonth } from './kst';

/**
 * 한 회원의 한 해 납부 현황.
 * 회비 관리 대시보드와 납부현황 내보내기가 같은 계산을 쓰도록 여기에 모은다.
 */

/**
 * 달 한 칸의 상태 (재무의 납부현황표 범례와 같다)
 * - PAID 완납 / PARTIAL 부족(내야 할 금액보다 적게 냄) / UNPAID 미납 / EXEMPT 면제 / LEAVE 병가·휴회 / NONE 해당없음
 * - FUTURE 아직 오지 않은 달 (빈칸)
 */
export type CellStatus =
  'PAID' | 'PARTIAL' | 'UNPAID' | 'FUTURE' | 'EXEMPT' | 'LEAVE' | 'NONE';

export interface MemberYearInput {
  id: number;
  userId: number;
  name: string | null;
  status: string;
  feeObligationStartAt: Date | null;
  leftAt: Date | null;
  position: string | null;
  positionOrder: number | null;
  /** 그 해 면제 기간의 달. 면제가 없으면 빈 목록 */
  exemptMonths: number[];
  /** 현재 부부 그룹에 속했는지 */
  isCouple: boolean;
  couplePartnerName: string | null;
  leavePeriods: (LeavePeriod & { reason?: string | null })[];
  /** 그 해에 납부한 달 */
  paidMonths: Set<number>;
  /** 달 → 월납 금액 합(직접 추가 포함). 없으면 금액은 비교하지 않는다 */
  monthlyPaidAmounts?: Map<number, number>;
  /** 연납으로 낸 달. 금액과 상관없이 완납이다 */
  annualPaidMonths?: Set<number>;
  /** 달 → 연납 몫 금액 합. 연납 할인분을 셀 때 쓴다 */
  annualPaidAmounts?: Map<number, number>;
  /** 달 → 내야 할 금액. 없는 달은 금액을 비교하지 않는다 */
  dueByMonth?: Map<number, number>;
  /** 달 → 처리하지 않은 초과 금액 (입금이 들어간 마지막 달에 싣는다) */
  overpayByMonth?: Map<number, number>;
}

export interface MemberYearStatus extends MemberPaymentStatus {
  /** 그 해의 의무월 (휴회·가입 전·탈퇴 후 제외). 면제 달도 들어 있다 */
  obligationMonths: number[];
  exemptMonths: number[];
  /** 그 해의 휴회월 */
  leaveMonths: number[];
  /** 1~12월 칸의 상태 */
  cells: Record<number, CellStatus>;
  /** 부족한 달 → 남은 금액 */
  shortfalls: Record<number, number>;
  /** 달 → 내야 할 금액 (`dueByMonth`를 그대로 옮긴다. 금액을 모르는 달은 키가 없다) */
  dues: Record<number, number>;
  /** 연납으로 낸 달 → 그 달 몫 금액 (`annualPaidAmounts`를 그대로 옮긴다) */
  annualPaid: Record<number, number>;
  /** 처리하지 않은 초과가 있는 달 → 금액 */
  overpays: Record<number, number>;
  /** 휴회한 달의 사유 (없으면 null) */
  leaveReasons: Record<number, string | null>;
  orphanPaidMonths: number[];
  position: string | null;
  positionOrder: number | null;
  /** 현재 부부 그룹에 속했는지. 면제 회원이면 type이 'exempt'라 따로 싣는다 */
  isCouple: boolean;
}

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const yearMonthLabel = (date: Date) =>
  `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}`;

export function buildMemberYearStatus(
  year: number,
  member: MemberYearInput,
  today: Date = new Date()
): MemberYearStatus {
  const isLeft = member.status === 'LEFT';
  // 복귀한 회원에게 예전 탈퇴일이 남아 있을 수 있어, 탈퇴 상태일 때만 본다.
  const leftAt = isLeft ? member.leftAt : null;
  const {
    feeObligationStartAt: startAt,
    leavePeriods,
    paidMonths,
    exemptMonths,
  } = member;

  const obligationMonths = getObligationMonths(
    year,
    startAt,
    leavePeriods,
    leftAt
  );
  // 의무월 가운데 면제가 아닌 달. 납부 수와 납부 대상 개월은 이 달로 센다.
  const payableMonths = obligationMonths.filter(
    (month) => !exemptMonths.includes(month)
  );
  const firstObligation = getFirstObligationMonth(
    year,
    startAt,
    leavePeriods,
    leftAt
  );

  // 휴회월: 의무 시작월~탈퇴월 사이에서 의무 목록에 없는 달
  const rawFirst = getFirstObligationMonth(year, startAt, []);
  const lastMonth =
    leftAt && leftAt.getFullYear() === year ? leftAt.getMonth() + 1 : 12;
  const leaveMonths =
    rawFirst == null
      ? []
      : MONTHS.filter(
          (month) =>
            month >= rawFirst &&
            month <= lastMonth &&
            !obligationMonths.includes(month)
        );

  // 내야 할 금액보다 적게 낸 달. 연납한 달은 비교하지 않는다.
  // 의무가 있고 면제가 아닌 달만 부족이 될 수 있다 (칸의 PARTIAL과 같다).
  const shortfalls: Record<number, number> = {};
  const shortfallOf = (month: number): number | null => {
    const due = member.dueByMonth?.get(month);
    if (due == null || !paidMonths.has(month)) return null;
    return monthShortfall({
      monthlySum: member.monthlyPaidAmounts?.get(month) ?? 0,
      hasAnnual: member.annualPaidMonths?.has(month) ?? false,
      due,
    });
  };

  const payments: Record<number, boolean> = {};
  const cells: Record<number, CellStatus> = {};
  const leaveReasons: Record<number, string | null> = {};
  const now = kstYearMonth(today);
  for (const month of MONTHS) {
    const obligated = isMonthObligated(
      year,
      month,
      startAt,
      leavePeriods,
      leftAt
    );
    const hasCome =
      year < now.year || (year === now.year && month <= now.month);
    if (leaveMonths.includes(month)) {
      cells[month] = 'LEAVE';
      leaveReasons[month] =
        leavePeriods.find((period) => isMonthInLeave(year, month, period))
          ?.reason ?? null;
    } else if (!obligated) {
      cells[month] = 'NONE';
    } else if (exemptMonths.includes(month)) {
      // 면제 기간의 달은 낸 기록이 있어도 면제다 (미리 낸 연납을 돌려준 임원 등).
      // 면제는 기간을 정해 미리 등록하므로 아직 오지 않은 달도 면제로 칠한다 (재무의 표와 같다).
      cells[month] = 'EXEMPT';
    } else if (shortfallOf(month) != null) {
      cells[month] = 'PARTIAL';
      shortfalls[month] = shortfallOf(month) as number;
    } else if (paidMonths.has(month)) {
      cells[month] = 'PAID';
    } else {
      cells[month] = hasCome ? 'UNPAID' : 'FUTURE';
    }
    payments[month] =
      obligated && paidMonths.has(month) && cells[month] !== 'PARTIAL';
  }

  return {
    id: member.id,
    userId: member.userId,
    name: member.name || '(이름 없음)',
    type:
      exemptMonths.length > 0
        ? 'exempt'
        : member.isCouple
          ? 'couple'
          : 'regular',
    couplePartnerName: member.couplePartnerName,
    payments,
    paidCount: payableMonths.filter(
      (month) => paidMonths.has(month) && cells[month] !== 'PARTIAL'
    ).length,
    totalMonths: payableMonths.length,
    firstObligationMonth: firstObligation ?? 1,
    obligationMonths,
    exemptMonths,
    leaveMonths,
    feeObligationStartMonth: startAt ? yearMonthLabel(startAt) : null,
    isLeft,
    leftMonth:
      leftAt && leftAt.getFullYear() === year
        ? leftAt.getMonth() + 1
        : undefined,
    leftAtFormatted: leftAt ? yearMonthLabel(leftAt) : null,
    cells,
    shortfalls,
    dues: Object.fromEntries(member.dueByMonth ?? []),
    annualPaid: Object.fromEntries(member.annualPaidAmounts ?? []),
    overpays: Object.fromEntries(member.overpayByMonth ?? []),
    leaveReasons,
    orphanPaidMonths: MONTHS.filter(
      (month) => paidMonths.has(month) && !obligationMonths.includes(month)
    ),
    position: member.position,
    positionOrder: member.positionOrder,
    isCouple: member.isCouple,
  };
}

const byName = (a: MemberYearStatus, b: MemberYearStatus) =>
  a.name.localeCompare(b.name, 'ko-KR');

/** 내보내기 순서: 직책이 있는 회원을 정한 순서대로 먼저, 나머지는 가나다순 */
export function sortForExport(rows: MemberYearStatus[]): MemberYearStatus[] {
  const officers = rows
    .filter((row) => row.position)
    .sort(
      (a, b) =>
        (a.positionOrder ?? Infinity) - (b.positionOrder ?? Infinity) ||
        byName(a, b)
    );
  const others = rows.filter((row) => !row.position).sort(byName);
  return [...officers, ...others];
}
