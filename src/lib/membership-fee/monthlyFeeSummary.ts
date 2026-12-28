import { kstYearMonth } from './kst';
import { type MemberYearStatus } from './memberYearStatus';

/**
 * 엑셀 「월별 회비」 시트의 숫자를 계산한다.
 * 설계: docs/superpowers/specs/2026-12-29-monthly-fee-sheet-design.md
 *
 * - 걷힘 확인용: 그 달 몫 기준. 받아야 할 돈 가운데 얼마를 받았고 얼마가 덜 들어왔는지
 */

/** 걷힘 확인용 표의 한 달 */
export interface CollectionMonth {
  month: number;
  /** 그 달 회비를 내야 하는 회원 수 */
  members: number;
  /** 받아야 할 돈 */
  due: number;
  /** 받은 돈 = 받아야 할 돈 − 덜 받은 돈 */
  received: number;
  /** 덜 받은 돈 — 남은 회원 몫 */
  shortStaying: number;
  /** 덜 받은 돈 — 탈퇴한 회원 몫 */
  shortLeft: number;
}

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** 표를 채우는 마지막 달. 지난해는 12월, 다음 해 이후는 0(채우지 않음) */
export function lastFilledMonth(year: number, today: Date): number {
  const now = kstYearMonth(today);
  if (year < now.year) return 12;
  if (year > now.year) return 0;
  return now.month;
}

/**
 * 달마다 받아야 할 돈과 덜 받은 돈. 길이 12, 인덱스는 `month - 1`이다.
 * `lastMonth` 뒤의 달은 `null`이다.
 *
 * 칸 상태(`cells`)로 대상을 고른다. 휴회(LEAVE)·의무 없음(NONE)·면제(EXEMPT)는
 * `buildMemberYearStatus`가 이미 가려 두므로 PAID·PARTIAL·UNPAID만 센다.
 * 미리 낸 회원의 앞으로 올 달은 PAID라서, 대상은 달(`lastMonth`)로 먼저 자른다.
 */
export function summarizeCollection(
  rows: MemberYearStatus[],
  lastMonth: number
): (CollectionMonth | null)[] {
  return MONTHS.map((month) => {
    if (month > lastMonth) return null;
    const summary: CollectionMonth = {
      month,
      members: 0,
      due: 0,
      received: 0,
      shortStaying: 0,
      shortLeft: 0,
    };
    for (const row of rows) {
      const cell = row.cells[month];
      if (cell !== 'PAID' && cell !== 'PARTIAL' && cell !== 'UNPAID') {
        continue;
      }
      const due = row.dues[month] ?? 0;
      // 회원마다 따로 구한다. 더 낸 회원의 몫이 다른 회원의 덜 낸 몫을 가리지 않는다
      const short =
        cell === 'UNPAID'
          ? due
          : cell === 'PARTIAL'
            ? (row.shortfalls[month] ?? 0)
            : 0;
      summary.members += 1;
      summary.due += due;
      if (row.isLeft) summary.shortLeft += short;
      else summary.shortStaying += short;
    }
    summary.received = summary.due - summary.shortStaying - summary.shortLeft;
    return summary;
  });
}
