import { describe, it, expect } from '@jest/globals';

import {
  coupleMemberIdsAt,
  type CoupleHistoryRow,
  partnerAt,
  wasCoupleAt,
} from './coupleHistory';

const D = (s: string) => new Date(s);

describe('wasCoupleAt', () => {
  it('이력이 없으면 부부 아님', () => {
    expect(wasCoupleAt(1, D('2024-05-01'), [])).toEqual({ isCouple: false });
  });

  it('endedAt이 null인 active row가 있으면 부부 인정', () => {
    const histories: CoupleHistoryRow[] = [
      {
        clubMemberId: 1,
        partnerClubMemberId: 2,
        startedAt: D('2024-01-01'),
        endedAt: null,
      },
    ];
    expect(wasCoupleAt(1, D('2024-05-01'), histories)).toEqual({
      isCouple: true,
      partnerId: 2,
    });
  });

  it('거래일이 startedAt 이전이면 부부 아님', () => {
    const histories: CoupleHistoryRow[] = [
      {
        clubMemberId: 1,
        partnerClubMemberId: 2,
        startedAt: D('2024-01-01'),
        endedAt: null,
      },
    ];
    expect(wasCoupleAt(1, D('2023-12-31'), histories)).toEqual({
      isCouple: false,
    });
  });

  it('거래일이 endedAt 이후면 부부 아님', () => {
    const histories: CoupleHistoryRow[] = [
      {
        clubMemberId: 1,
        partnerClubMemberId: 2,
        startedAt: D('2024-01-01'),
        endedAt: D('2024-06-30'),
      },
    ];
    expect(wasCoupleAt(1, D('2024-07-01'), histories)).toEqual({
      isCouple: false,
    });
  });

  it('해체 이전 거래일은 부부로 인정 (탈퇴/해체 후 과거 입금 처리)', () => {
    const histories: CoupleHistoryRow[] = [
      {
        clubMemberId: 1,
        partnerClubMemberId: 2,
        startedAt: D('2024-01-01'),
        endedAt: D('2024-06-30'),
      },
    ];
    expect(wasCoupleAt(1, D('2024-05-15'), histories)).toEqual({
      isCouple: true,
      partnerId: 2,
    });
  });

  it('재결합 케이스: 끊겼다 다시 묶인 두 row가 있으면 거래일 구간에 따라 다른 row로 판정', () => {
    const histories: CoupleHistoryRow[] = [
      {
        clubMemberId: 1,
        partnerClubMemberId: 2,
        startedAt: D('2024-01-01'),
        endedAt: D('2024-06-30'),
      },
      {
        clubMemberId: 1,
        partnerClubMemberId: 2,
        startedAt: D('2025-03-01'),
        endedAt: null,
      },
    ];
    expect(wasCoupleAt(1, D('2024-05-15'), histories)).toEqual({
      isCouple: true,
      partnerId: 2,
    });
    expect(wasCoupleAt(1, D('2024-09-01'), histories)).toEqual({
      isCouple: false,
    });
    expect(wasCoupleAt(1, D('2025-04-01'), histories)).toEqual({
      isCouple: true,
      partnerId: 2,
    });
  });

  it('다른 partner로의 재결합도 거래일 구간으로 구분', () => {
    const histories: CoupleHistoryRow[] = [
      {
        clubMemberId: 1,
        partnerClubMemberId: 2,
        startedAt: D('2024-01-01'),
        endedAt: D('2024-06-30'),
      },
      {
        clubMemberId: 1,
        partnerClubMemberId: 3,
        startedAt: D('2025-03-01'),
        endedAt: null,
      },
    ];
    expect(wasCoupleAt(1, D('2024-05-15'), histories)).toEqual({
      isCouple: true,
      partnerId: 2,
    });
    expect(wasCoupleAt(1, D('2025-04-01'), histories)).toEqual({
      isCouple: true,
      partnerId: 3,
    });
  });

  it('다른 회원 id의 row는 영향 없음', () => {
    const histories: CoupleHistoryRow[] = [
      {
        clubMemberId: 99,
        partnerClubMemberId: 2,
        startedAt: D('2024-01-01'),
        endedAt: null,
      },
    ];
    expect(wasCoupleAt(1, D('2024-05-01'), histories)).toEqual({
      isCouple: false,
    });
  });
});

describe('coupleMemberIdsAt', () => {
  it('부부일 경우 self + partner 반환', () => {
    const histories: CoupleHistoryRow[] = [
      {
        clubMemberId: 1,
        partnerClubMemberId: 2,
        startedAt: D('2024-01-01'),
        endedAt: null,
      },
    ];
    expect(coupleMemberIdsAt(1, D('2024-05-01'), histories)).toEqual([1, 2]);
  });

  it('부부 아니면 빈 배열', () => {
    expect(coupleMemberIdsAt(1, D('2024-05-01'), [])).toEqual([]);
  });
});

describe('partnerAt', () => {
  const row = (
    clubMemberId: number,
    partnerClubMemberId: number,
    startedAt: Date,
    endedAt: Date | null = null
  ): CoupleHistoryRow => ({
    clubMemberId,
    partnerClubMemberId,
    startedAt,
    endedAt,
  });
  const MAY = { year: 2026, month: 5 };
  const noGroups: { members: { clubMemberId: number }[] }[] = [];
  const at = (
    id: number,
    ym: { year: number; month: number },
    coupleHistories: CoupleHistoryRow[],
    coupleGroups = noGroups
  ) => partnerAt(id, ym, { coupleHistories, coupleGroups });

  it('반대 방향 row만 있어도 배우자를 찾는다', () => {
    expect(at(2, MAY, [row(1, 2, new Date(2026, 0, 1))])).toBe(1);
  });

  it('달 중간에 시작한 row도 그 달에 걸치면 찾는다', () => {
    expect(at(1, MAY, [row(1, 2, new Date(2026, 4, 20))])).toBe(2);
  });

  it('달이 유일한 row의 startedAt보다 이르면 null', () => {
    const rows = [row(1, 2, new Date(2026, 0, 1))];
    expect(at(1, { year: 2025, month: 11 }, rows)).toBeNull();
  });

  it('겹치는 row가 여럿이면 startedAt이 가장 늦은 것을 쓴다', () => {
    const rows = [
      row(1, 2, new Date(2026, 0, 1)),
      row(1, 3, new Date(2026, 3, 1)),
    ];
    expect(at(1, MAY, rows)).toBe(3);
  });

  it('endedAt 이후의 달이고 뒤 row가 없으면 null', () => {
    const rows = [row(1, 2, new Date(2026, 0, 1), new Date(2026, 2, 31))];
    expect(at(1, MAY, rows)).toBeNull();
  });

  it('이력이 없고 2명 그룹이면 다른 한 명', () => {
    const groups = [{ members: [{ clubMemberId: 1 }, { clubMemberId: 2 }] }];
    expect(at(1, MAY, [], groups)).toBe(2);
  });

  it('이력이 없고 1명 그룹이면 null', () => {
    expect(at(1, MAY, [], [{ members: [{ clubMemberId: 1 }] }])).toBeNull();
  });

  it('끝난 이력이 있으면 남은 그룹은 보지 않는다', () => {
    const rows = [row(1, 2, new Date(2026, 0, 1), new Date(2026, 2, 31))];
    const groups = [{ members: [{ clubMemberId: 1 }, { clubMemberId: 2 }] }];
    expect(at(1, MAY, rows, groups)).toBeNull();
  });

  /**
   * 운영 DB의 이력 시각은 저장한 곳마다 형태가 다르다. 서버(UTC)와 개발 PC(한국 시각)가
   * 같은 달로 읽도록, 프로세스 시간대가 아니라 저장된 순간(UTC)으로 고정해 본다.
   */
  describe('저장된 시각의 형태와 프로세스 시간대에 상관없이 같은 달로 읽는다', () => {
    const ym = (year: number, month: number) => ({ year, month });
    const since = (iso: string) => [row(1, 2, new Date(iso))];
    const until = (iso: string) => [
      row(1, 2, new Date('2025-01-01T00:00:00.000Z'), new Date(iso)),
    ];

    it('한국 시각 월초에 시작한 이력 (백필, 2026-01-01 00:00 KST)', () => {
      const rows = since('2025-12-31T15:00:00.000Z');
      expect(at(1, ym(2025, 12), rows)).toBeNull();
      expect(at(1, ym(2026, 1), rows)).toBe(2);
    });

    it('한국 시각 월말에 끝난 이력 (백필, 2026-03-31 23:59:59.999 KST)', () => {
      const rows = until('2026-03-31T14:59:59.999Z');
      expect(at(1, ym(2026, 3), rows)).toBe(2);
      expect(at(1, ym(2026, 4), rows)).toBeNull();
    });

    it('UTC 월초에 시작한 이력 (관리 화면 API)', () => {
      const rows = since('2026-05-01T00:00:00.000Z');
      expect(at(1, ym(2026, 4), rows)).toBeNull();
      expect(at(1, ym(2026, 5), rows)).toBe(2);
    });

    it('UTC 월말에 끝난 이력 (관리 화면 API)', () => {
      const rows = until('2026-05-31T23:59:59.999Z');
      expect(at(1, ym(2026, 5), rows)).toBe(2);
      expect(at(1, ym(2026, 6), rows)).toBeNull();
    });

    it('달 중간에 시작한 이력 (부부 그룹을 만든 시각)', () => {
      const rows = [row(1, 2, new Date(Date.UTC(2026, 4, 10, 15, 29, 13)))];
      expect(at(1, ym(2026, 4), rows)).toBeNull();
      expect(at(1, ym(2026, 5), rows)).toBe(2);
    });
  });
});
