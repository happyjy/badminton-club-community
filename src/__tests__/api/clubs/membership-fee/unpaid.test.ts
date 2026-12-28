import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import handler from '@/pages/api/clubs/[id]/membership-fee/unpaid';

import { ADMIN_MEMBER_ID, buildRes, CLUB_ID, fakeDb } from './fakeFeeDb';

import type { NextApiRequest, NextApiResponse } from 'next';

jest.mock('@/lib/prisma', () => ({
  prisma:
    jest.requireActual<typeof import('./fakeFeeDb')>('./fakeFeeDb').fakeDb
      .prisma,
}));

jest.mock('@/lib/session', () => ({
  withAuth:
    (inner: (req: unknown, res: unknown) => unknown) =>
    (req: Record<string, unknown>, res: unknown) => {
      req.user = { id: 7 };
      return inner(req, res);
    },
}));

async function unpaidList(month: number) {
  const res = buildRes();
  await handler(
    {
      method: 'GET',
      query: { id: String(CLUB_ID), year: '2026', month: String(month) },
    } as unknown as NextApiRequest,
    res as unknown as NextApiResponse
  );
  const body = res.body as {
    data: {
      unpaidMembers: { name: string; shortfall: number | null }[];
    };
  };
  return body.data.unpaidMembers;
}

async function unpaidNames(month: number) {
  return (await unpaidList(month)).map((member) => member.name);
}

/**
 * 가나다: 일반 회원, 낸 달 없음
 * 나다라: 4월부터 면제 (연중에 임원이 됨), 낸 달 없음
 * 다라마: 1년 전체 면제
 */
beforeEach(() => {
  fakeDb.reset();
  // 테스트의 관리자 회원은 헷갈리지 않게 면제로 둔다
  fakeDb.state.exemptions.push({ clubMemberId: ADMIN_MEMBER_ID, year: 2026 });

  fakeDb.addMember({ id: 1, name: '가나다' });
  fakeDb.addMember({ id: 2, name: '나다라' });
  fakeDb.addMember({ id: 3, name: '다라마' });
  fakeDb.state.exemptions.push(
    { clubMemberId: 2, year: 2026, startMonth: 4, endMonth: 12 },
    { clubMemberId: 3, year: 2026, startMonth: 1, endMonth: 12 }
  );
});

describe('GET /api/clubs/[id]/membership-fee/unpaid', () => {
  it('면제 기간 앞의 달에 안 냈으면 미납 목록에 든다', async () => {
    expect(await unpaidNames(3)).toEqual(['가나다', '나다라']);
  });

  it('면제 기간의 달에는 미납 목록에 들지 않는다', async () => {
    expect(await unpaidNames(5)).toEqual(['가나다']);
  });

  it('회비 대상 아님 회원은 미납자 목록에 없다', async () => {
    fakeDb.addMember({ id: 4, name: '라코치', feeExcluded: true });

    expect(await unpaidNames(3)).toEqual(['가나다', '나다라']);
  });

  it('대기 중인 휴회 신청이 있어도 미납 목록은 그대로다', async () => {
    const before = await unpaidNames(3);
    fakeDb.addLeaveRequest({
      clubMemberId: 1,
      startYear: 2026,
      startMonth: 3,
      endYear: 2026,
      endMonth: 3,
      reason: '출장',
    });

    expect(before).toContain('가나다');
    expect(await unpaidNames(3)).toEqual(before);
  });

  it('덜 낸 회원은 남은 금액과 함께 미납 목록에 나온다', async () => {
    fakeDb.addPayment({ clubMemberId: 1, year: 2026, month: 5, amount: 20000 });

    expect(await unpaidList(5)).toEqual([
      expect.objectContaining({ name: '가나다', shortfall: 5000 }),
    ]);
  });

  it('한 달도 안 낸 회원은 shortfall이 null이다', async () => {
    expect(await unpaidList(3)).toEqual([
      expect.objectContaining({ name: '가나다', shortfall: null }),
      expect.objectContaining({ name: '나다라', shortfall: null }),
    ]);
  });

  it('다 낸 회원과 연납 달은 목록에 없다', async () => {
    fakeDb.addPayment({ clubMemberId: 1, year: 2026, month: 5 });
    expect(await unpaidNames(5)).toEqual([]);

    fakeDb.addPayment({
      clubMemberId: 1,
      year: 2026,
      month: 6,
      amount: 22916,
      period: 'ANNUAL',
    });
    expect(await unpaidNames(6)).toEqual([]);
  });
});
