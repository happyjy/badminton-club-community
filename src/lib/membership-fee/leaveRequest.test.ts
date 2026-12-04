import { describe, expect, it } from '@jest/globals';

import {
  DEFAULT_LEAVE_REQUEST_MAX_MONTHS,
  formatLeaveRange,
  leaveMonthCount,
  leaveRequestBlockReason,
  parseYearMonth,
} from './leaveRequest';

const ym = (year: number, month: number) => ({ year, month });
/** 한국 시각 그날 00:00 */
const kstDate = (y: number, m: number, d: number) =>
  new Date(Date.UTC(y, m - 1, d) - 9 * 60 * 60 * 1000);

const OVERLAP = '이미 휴회 중이거나 신청한 달과 겹칩니다';

describe('parseYearMonth', () => {
  it('YYYY-MM 문자열을 연·월로 바꾼다', () => {
    expect(parseYearMonth('2026-12')).toEqual({ year: 2026, month: 12 });
  });

  it('월이 1~12를 벗어나면 null', () => {
    expect(parseYearMonth('2026-13')).toBeNull();
    expect(parseYearMonth('2026-00')).toBeNull();
  });

  it('두 자리가 아닌 월이나 문자열이 아닌 값은 null', () => {
    expect(parseYearMonth('2026-1')).toBeNull();
    expect(parseYearMonth(['2026-01'])).toBeNull();
    expect(parseYearMonth(undefined)).toBeNull();
  });

  it('연도가 네 자리가 아니거나 0000이면 null', () => {
    expect(parseYearMonth('26-01')).toBeNull();
    expect(parseYearMonth('0000-01')).toBeNull();
  });
});

describe('leaveMonthCount', () => {
  it('해를 넘어도 양끝을 포함해 센다', () => {
    expect(leaveMonthCount(ym(2026, 12), ym(2027, 1))).toBe(2);
  });

  it('같은 달이면 1', () => {
    expect(leaveMonthCount(ym(2026, 5), ym(2026, 5))).toBe(1);
  });
});

describe('formatLeaveRange', () => {
  it('시작과 끝을 YYYY.MM으로 보인다', () => {
    expect(formatLeaveRange(ym(2026, 12), ym(2027, 1))).toBe(
      '2026.12 ~ 2027.01'
    );
  });

  it('끝이 없으면 ~ 미정', () => {
    expect(formatLeaveRange(ym(2026, 12), null)).toBe('2026.12 ~ 미정');
  });
});

describe('DEFAULT_LEAVE_REQUEST_MAX_MONTHS', () => {
  it('기본 최대 개월 수는 2', () => {
    expect(DEFAULT_LEAVE_REQUEST_MAX_MONTHS).toBe(2);
  });
});

describe('leaveRequestBlockReason', () => {
  const base = {
    start: ym(2026, 12),
    end: ym(2027, 1),
    maxMonths: 2,
    feeStartAt: kstDate(2026, 1, 1),
    feeExcluded: false,
    leaves: [] as {
      startYear: number;
      startMonth: number;
      endYear: number | null;
      endMonth: number | null;
    }[],
    pendingRequests: [] as {
      startYear: number;
      startMonth: number;
      endYear: number;
      endMonth: number;
    }[],
  };

  it('해를 넘어도 2개월이면 통과', () => {
    expect(leaveRequestBlockReason(base)).toBeNull();
  });

  it('최대 개월 수를 넘으면 막는다', () => {
    expect(leaveRequestBlockReason({ ...base, end: ym(2027, 2) })).toBe(
      '한 번에 최대 2개월까지 신청할 수 있습니다'
    );
  });

  it('끝이 시작보다 빠르면 막는다', () => {
    expect(
      leaveRequestBlockReason({ ...base, start: ym(2027, 2), end: ym(2027, 1) })
    ).toBe('끝나는 달이 시작하는 달보다 빠릅니다');
  });

  it('끝이 시작보다 빠른 아주 긴 범위도 순서 오류를 먼저 알린다', () => {
    expect(
      leaveRequestBlockReason({ ...base, start: ym(2999, 1), end: ym(2026, 1) })
    ).toBe('끝나는 달이 시작하는 달보다 빠릅니다');
  });

  it('회비 시작월보다 앞선 달은 막는다', () => {
    expect(
      leaveRequestBlockReason({
        ...base,
        start: ym(2025, 12),
        end: ym(2025, 12),
      })
    ).toBe('회비를 내기 시작한 달보다 앞선 달은 신청할 수 없습니다');
  });

  it('회비 시작월이 1월 1일 00:00 KST(UTC로는 전년 12월)여도 1월 신청은 통과', () => {
    expect(
      leaveRequestBlockReason({ ...base, start: ym(2026, 1), end: ym(2026, 1) })
    ).toBeNull();
  });

  it('회비 시작월이 없으면 옛날 달도 통과', () => {
    expect(
      leaveRequestBlockReason({
        ...base,
        feeStartAt: null,
        start: ym(2020, 1),
        end: ym(2020, 1),
      })
    ).toBeNull();
  });

  it('끝이 있는 기존 휴회와 겹치면 막는다', () => {
    expect(
      leaveRequestBlockReason({
        ...base,
        leaves: [
          { startYear: 2027, startMonth: 1, endYear: 2027, endMonth: 3 },
        ],
      })
    ).toBe(OVERLAP);
  });

  it('끝 없는 기존 휴회와 겹치면 막는다', () => {
    expect(
      leaveRequestBlockReason({
        ...base,
        leaves: [
          { startYear: 2026, startMonth: 6, endYear: null, endMonth: null },
        ],
      })
    ).toBe(OVERLAP);
  });

  it('대기 중인 신청과 겹치면 막는다', () => {
    expect(
      leaveRequestBlockReason({
        ...base,
        pendingRequests: [
          { startYear: 2026, startMonth: 11, endYear: 2026, endMonth: 12 },
        ],
      })
    ).toBe(OVERLAP);
  });

  it('바로 앞달에 끝난 휴회는 겹치지 않는다', () => {
    expect(
      leaveRequestBlockReason({
        ...base,
        leaves: [
          { startYear: 2026, startMonth: 10, endYear: 2026, endMonth: 11 },
        ],
      })
    ).toBeNull();
  });

  it('바로 다음달에 시작하는 휴회는 겹치지 않는다', () => {
    expect(
      leaveRequestBlockReason({
        ...base,
        pendingRequests: [
          { startYear: 2027, startMonth: 2, endYear: 2027, endMonth: 3 },
        ],
      })
    ).toBeNull();
  });

  it('회비 대상이 아니면 가장 먼저 막는다', () => {
    expect(leaveRequestBlockReason({ ...base, feeExcluded: true })).toBe(
      '회비 대상이 아닌 회원입니다'
    );
  });

  it('지난 달도 고를 수 있다', () => {
    expect(
      leaveRequestBlockReason({ ...base, start: ym(2026, 3), end: ym(2026, 4) })
    ).toBeNull();
  });
});
