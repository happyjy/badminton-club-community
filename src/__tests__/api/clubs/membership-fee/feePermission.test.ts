import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import matchableMembersHandler from '@/pages/api/clubs/[id]/membership-fee/matchable-members';
import dashboardHandler from '@/pages/api/clubs/[id]/membership-fee/dashboard';
import bulkUnconfirmHandler from '@/pages/api/clubs/[id]/membership-fee/records/bulk-unconfirm';
import unpaidHandler from '@/pages/api/clubs/[id]/membership-fee/unpaid';

import { ADMIN_USER_ID, buildRes, CLUB_ID, fakeDb } from './fakeFeeDb';

import type { NextApiRequest, NextApiResponse } from 'next';

jest.mock('@/lib/prisma', () => ({
  prisma:
    jest.requireActual<typeof import('./fakeFeeDb')>('./fakeFeeDb').fakeDb
      .prisma,
}));

/** 요청한 사람. 기본은 임원 */
let mockUserId = 7;
jest.mock('@/lib/session', () => ({
  withAuth:
    (inner: (req: unknown, res: unknown) => unknown) =>
    (req: Record<string, unknown>, res: unknown) => {
      req.user = { id: mockUserId };
      return inner(req, res);
    },
}));

type Handler = (req: NextApiRequest, res: NextApiResponse) => unknown;

async function call(handler: Handler, method: string) {
  const res = buildRes();
  await handler(
    {
      method,
      query: { id: String(CLUB_ID), year: '2026', month: '3' },
      body: { recordIds: ['없는-내역'] },
    } as unknown as NextApiRequest,
    res as unknown as NextApiResponse
  );
  return res as unknown as {
    statusCode: number;
    body: { error?: string };
  };
}

beforeEach(() => {
  fakeDb.reset();
  mockUserId = ADMIN_USER_ID;
});

describe.each([
  ['dashboard', dashboardHandler, 'GET'],
  ['unpaid', unpaidHandler, 'GET'],
  ['matchable-members', matchableMembersHandler, 'GET'],
  ['bulk-unconfirm', bulkUnconfirmHandler, 'POST'],
] as [string, Handler, string][])(
  '%s — 회비 정산 영역',
  (_, handler, method) => {
    it('영역이 없는 관리자는 403 권한이 없습니다', async () => {
      fakeDb.state.members[0].permissions = [];
      const res = await call(handler, method);
      expect(res.statusCode).toBe(403);
      expect(res.body.error).toBe('권한이 없습니다');
    });

    it('영역이 있는 일반 회원은 쓸 수 있다', async () => {
      fakeDb.addMember({
        id: 5,
        name: '마바사',
        permissions: ['MEMBERSHIP_FEE'],
      });
      mockUserId = 1005;
      expect((await call(handler, method)).statusCode).toBe(200);
    });

    it('영역이 있어도 휴가 중이면 403', async () => {
      fakeDb.addMember({
        id: 5,
        name: '마바사',
        status: 'ON_LEAVE',
        permissions: ['MEMBERSHIP_FEE'],
      });
      mockUserId = 1005;
      expect((await call(handler, method)).statusCode).toBe(403);
    });
  }
);
