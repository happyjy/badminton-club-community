/**
 * 거래일 시점 부부 관계 판정 (CoupleHistory 기반).
 *
 * 배경: CoupleGroup은 "현재 시점의 부부"만 표현해, 한쪽이 탈퇴하거나 해체되면
 * 데이터가 사라진다. 그러면 해체 이전 거래일의 입금이 부부 단가로 확정되어야 하는데
 * 판정할 근거가 없어진다. CoupleHistory는 등록·해체 시점을 누적해 보존해 거래일
 * 시점의 부부 여부를 안정적으로 판정한다.
 */

import { kstDate } from './kst';

/** 한 회원의 본인 row 1건. partnerClubMemberId는 그 시점의 배우자. */
export interface CoupleHistoryRow {
  clubMemberId: number;
  partnerClubMemberId: number;
  startedAt: Date;
  /** null이면 현재 진행 중 */
  endedAt: Date | null;
}

export type CoupleAtResult =
  { isCouple: true; partnerId: number } | { isCouple: false };

/**
 * 거래일 시점에 회원이 부부 상태였는지 판정.
 *
 * - histories는 같은 clubMember(또는 같은 클럽 전체) 범위면 됨
 * - 거래일이 [startedAt, endedAt) 범위에 있는 row가 active로 인정
 *   (endedAt이 null이면 startedAt 이후 모두 active)
 * - 해체 직후 같은 일자에 재결합한 경계 케이스도 허용 (>=, <=)
 */
export function wasCoupleAt(
  clubMemberId: number,
  transactionDate: Date,
  histories: CoupleHistoryRow[]
): CoupleAtResult {
  const active = histories.find(
    (h) =>
      h.clubMemberId === clubMemberId &&
      h.startedAt.getTime() <= transactionDate.getTime() &&
      (h.endedAt == null || transactionDate.getTime() <= h.endedAt.getTime())
  );
  if (!active) return { isCouple: false };
  return { isCouple: true, partnerId: active.partnerClubMemberId };
}

/**
 * 거래일 시점 부부 그룹을 (자기 자신 + 배우자) 멤버 ID 목록으로 반환.
 * 부부가 아니거나 history가 없으면 빈 배열.
 */
export function coupleMemberIdsAt(
  clubMemberId: number,
  transactionDate: Date,
  histories: CoupleHistoryRow[]
): number[] {
  const result = wasCoupleAt(clubMemberId, transactionDate, histories);
  if (!result.isCouple) return [];
  return [clubMemberId, result.partnerId];
}

/**
 * 관리 화면 입력의 연·월을 startedAt(해당월 1일 00:00:00) 으로 변환.
 * 회비 정산이 월 단위라 일자 정밀도를 입력받지 않는다.
 */
export function yearMonthToStartedAt(year: number, month: number): Date {
  return new Date(year, month - 1, 1, 0, 0, 0, 0);
}

/**
 * 관리 화면 입력의 연·월을 endedAt(해당월 마지막 일 23:59:59.999) 으로 변환.
 * 거래일 active 판정 [startedAt, endedAt]가 해당 월의 모든 거래를 포함하도록 한다.
 */
export function yearMonthToEndedAt(year: number, month: number): Date {
  // 다음 달 1일 → 1ms 차감 = 해당 월 마지막 ms
  return new Date(new Date(year, month, 1, 0, 0, 0, 0).getTime() - 1);
}

/** Date에서 (year, month) 추출. 관리 화면에서 startedAt/endedAt 표시·편집용. */
export function dateToYearMonth(d: Date): { year: number; month: number } {
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

const HALF_DAY_MS = 12 * 60 * 60 * 1000;

/**
 * 이력이 그 달에 걸치는지 볼 때 쓰는 그 달의 구간 [시작, 끝] (ms).
 * 한국 시각 그 달 1일 00:00에서 12시간 뒤부터, 다음 달 1일 00:00의 12시간 전까지다.
 *
 * 저장된 이력 시각은 형태가 섞여 있다: 백필은 한국 시각 월초·월말, 관리 화면 API는
 * 서버(UTC)의 월초·월말, 부부 그룹 생성·해체는 그때의 시각이다. 월 경계를 프로세스 시간대로 잡으면
 * 운영(UTC)과 개발 PC(한국 시각)가 같은 이력을 다른 달로 읽는다. 경계에서 12시간씩 안으로 들이면
 * 한국 시각·UTC의 월초(00:00)와 월말(23:59:59.999)이 모두 그 달에 들고, 앞뒤 달에는 걸리지 않는다.
 */
function monthWindow(ym: { year: number; month: number }): {
  start: number;
  end: number;
} {
  const next =
    ym.month === 12
      ? { year: ym.year + 1, month: 1 }
      : { year: ym.year, month: ym.month + 1 };
  return {
    start: kstDate(ym.year, ym.month, 1).getTime() + HALF_DAY_MS,
    end: kstDate(next.year, next.month, 1).getTime() - HALF_DAY_MS,
  };
}

/**
 * 그 달의 배우자. 입금 판정(`isCouplePayment`)의 "부부 한 쌍" 규칙만큼 넓게 본다.
 * 1) 어느 방향이든 그 달에 걸친 이력 (여럿이면 startedAt이 가장 늦은 것)
 * 2) 이력이 아예 없고 2명짜리 부부 그룹에 속하면 그 상대
 * 3) 아니면 null (이력이 있는데 그 달에 걸치지 않으면 그룹은 보지 않는다)
 * "그 달에 걸친다"는 프로세스 시간대와 상관없는 `monthWindow`로 판정한다.
 */
export function partnerAt(
  memberId: number,
  ym: { year: number; month: number },
  couples: {
    coupleHistories: CoupleHistoryRow[];
    coupleGroups: { members: { clubMemberId: number }[] }[];
  }
): number | null {
  const { start: monthStart, end: monthEnd } = monthWindow(ym);
  const mine = couples.coupleHistories
    .filter(
      (h) => h.clubMemberId === memberId || h.partnerClubMemberId === memberId
    )
    .map((h) => ({
      h,
      partner:
        h.clubMemberId === memberId ? h.partnerClubMemberId : h.clubMemberId,
    }));

  const overlapping = mine
    .filter(
      ({ h }) =>
        h.startedAt.getTime() <= monthEnd &&
        (h.endedAt == null || h.endedAt.getTime() >= monthStart)
    )
    .sort((a, b) => b.h.startedAt.getTime() - a.h.startedAt.getTime());
  if (overlapping.length > 0) return overlapping[0].partner;

  if (mine.length > 0) return null;
  const group = couples.coupleGroups.find(
    (g) =>
      g.members.length === 2 &&
      g.members.some((m) => m.clubMemberId === memberId)
  );
  return (
    group?.members.find((m) => m.clubMemberId !== memberId)?.clubMemberId ??
    null
  );
}
