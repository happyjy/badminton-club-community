import type { LeaveApprovalResult } from '@/types/leave-request.types';

/**
 * 승인 결과를 임원에게 알리는 글.
 * 화면과 테스트가 같은 문구를 쓰도록 순수 함수로 둔다.
 */

/** 옮겨 간 달을 겹침 없이 오름차순으로. 첫 달만 연도를 쓰고, 해가 바뀐 달에 다시 쓴다 */
function formatMovedMonths(moved: LeaveApprovalResult['moved']): string {
  const keys = Array.from(
    new Set(moved.map(({ to }) => to.year * 12 + (to.month - 1)))
  ).sort((a, b) => a - b);

  let previousYear: number | null = null;
  return keys
    .map((key) => {
      const year = Math.floor(key / 12);
      const month = (key % 12) + 1;
      const text =
        year === previousYear ? `${month}월` : `${year}년 ${month}월`;
      previousYear = year;
      return text;
    })
    .join('·');
}

/** 승인 토스트. 옮긴 납부가 없으면 승인만 알린다 */
export function approvalToastMessage(
  moved: LeaveApprovalResult['moved']
): string {
  if (moved.length === 0) return '휴회를 승인했어요';
  return `승인했어요 · 낸 회비 ${moved.length}건을 ${formatMovedMonths(moved)}로 넘겼어요`;
}

/** 넘기지 못한 납부 확인창의 본문. 한 건이 한 줄 */
export function approvalConfirmLines(
  notMoved: LeaveApprovalResult['notMoved']
): string {
  return notMoved
    .map(
      ({ year, month, amount, reason }) =>
        `• ${year}년 ${month}월 ${amount.toLocaleString('ko-KR')}원: ${reason}`
    )
    .join('\n');
}
