import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import handler from '@/pages/api/clubs/[id]/custom/fee';

import {
  ADMIN_USER_ID,
  buildRes,
  CLUB_ID,
  fakeDb,
} from '../membership-fee/fakeFeeDb';

import type { NextApiRequest, NextApiResponse } from 'next';

jest.mock('@/lib/prisma', () => ({
  prisma: jest.requireActual<typeof import('../membership-fee/fakeFeeDb')>(
    '../membership-fee/fakeFeeDb'
  ).fakeDb.prisma,
}));

/** 요청한 사람. null이면 로그인하지 않음 */
let mockUserId: number | null = ADMIN_USER_ID;
jest.mock('@/lib/session', () => ({
  getAuthUser: async () => (mockUserId === null ? null : { id: mockUserId }),
}));

type Body = { error?: string; feeBankAccount?: string | null } & Record<
  string,
  unknown
>;

async function call(
  method: string,
  body?: unknown,
  id: string | undefined = String(CLUB_ID)
) {
  const res = buildRes();
  await handler(
    { method, query: { id }, body, cookies: {} } as unknown as NextApiRequest,
    res as unknown as NextApiResponse
  );
  return res as unknown as { statusCode: number; body: Body };
}

const saved = () =>
  fakeDb.prisma.clubCustomSettings.findUnique({ where: { clubId: CLUB_ID } });

beforeEach(() => {
  fakeDb.reset();
  mockUserId = ADMIN_USER_ID;
  fakeDb.addMember({ id: 1, name: '가나다' });
});

describe('custom/fee — 조회', () => {
  it('설정 행이 없으면 계좌 null, 휴회 최대 2개월', async () => {
    const res = await call('GET');
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      feeBankAccount: null,
      leaveRequestMaxMonths: 2,
    });
  });

  it('저장된 값을 돌려준다', async () => {
    fakeDb.setCustomSettings({
      feeBankAccount: '카카오뱅크 0000',
      leaveRequestMaxMonths: 5,
    });
    const res = await call('GET');
    expect(res.body).toEqual({
      feeBankAccount: '카카오뱅크 0000',
      leaveRequestMaxMonths: 5,
    });
  });

  it('로그인하지 않으면 401', async () => {
    mockUserId = null;
    expect((await call('GET')).statusCode).toBe(401);
  });

  it('임원이 아니면 403이고 계좌를 내려주지 않는다', async () => {
    fakeDb.setCustomSettings({ feeBankAccount: '카카오뱅크 0000' });
    mockUserId = 1001;
    const res = await call('GET');
    expect(res.statusCode).toBe(403);
    expect(res.body.feeBankAccount).toBeUndefined();
  });
});

describe('custom/fee — 저장', () => {
  it('행이 없으면 새로 만들어 저장한다', async () => {
    const res = await call('PUT', {
      feeBankAccount: '카카오뱅크 0000',
      leaveRequestMaxMonths: 3,
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      feeBankAccount: '카카오뱅크 0000',
      leaveRequestMaxMonths: 3,
    });
    expect(await saved()).toMatchObject({
      clubId: CLUB_ID,
      feeBankAccount: '카카오뱅크 0000',
      leaveRequestMaxMonths: 3,
    });
  });

  it('행이 있으면 고친다', async () => {
    fakeDb.setCustomSettings({ feeBankAccount: '카카오뱅크 1111' });
    await call('PUT', {
      feeBankAccount: '카카오뱅크 0000',
      leaveRequestMaxMonths: 4,
    });
    expect(await saved()).toMatchObject({
      feeBankAccount: '카카오뱅크 0000',
      leaveRequestMaxMonths: 4,
    });
  });

  it('다른 클럽의 설정은 건드리지 않는다', async () => {
    fakeDb.setCustomSettings({
      clubId: 2,
      feeBankAccount: '카카오뱅크 9999',
      leaveRequestMaxMonths: 6,
    });
    await call('PUT', {
      feeBankAccount: '카카오뱅크 0000',
      leaveRequestMaxMonths: 3,
    });
    expect(
      await fakeDb.prisma.clubCustomSettings.findUnique({
        where: { clubId: 2 },
      })
    ).toMatchObject({
      feeBankAccount: '카카오뱅크 9999',
      leaveRequestMaxMonths: 6,
    });
  });

  it('계좌 앞뒤 공백은 자르고 저장한다', async () => {
    const res = await call('PUT', {
      feeBankAccount: '  카카오뱅크 0000  ',
      leaveRequestMaxMonths: 2,
    });
    expect(res.body.feeBankAccount).toBe('카카오뱅크 0000');
    expect((await saved())?.feeBankAccount).toBe('카카오뱅크 0000');
  });

  it.each(['', '   ', null])('계좌가 %j이면 null로 저장한다', async (value) => {
    fakeDb.setCustomSettings({ feeBankAccount: '카카오뱅크 0000' });
    const res = await call('PUT', {
      feeBankAccount: value,
      leaveRequestMaxMonths: 2,
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.feeBankAccount).toBeNull();
    expect((await saved())?.feeBankAccount).toBeNull();
  });

  it('계좌는 공백을 자른 뒤 100자까지 쓸 수 있다', async () => {
    const ok = await call('PUT', {
      feeBankAccount: ` ${'가'.repeat(100)} `,
      leaveRequestMaxMonths: 2,
    });
    expect(ok.statusCode).toBe(200);

    const tooLong = await call('PUT', {
      feeBankAccount: '가'.repeat(101),
      leaveRequestMaxMonths: 2,
    });
    expect(tooLong.statusCode).toBe(400);
    expect(tooLong.body.error).toBe('계좌는 100자까지 쓸 수 있습니다');
  });

  it.each([1, 12])('휴회 최대 개월 수 %i는 받는다', async (months) => {
    const res = await call('PUT', {
      feeBankAccount: null,
      leaveRequestMaxMonths: months,
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.leaveRequestMaxMonths).toBe(months);
  });

  it.each([0, 13, 1.5, -1, '3', null, NaN, undefined])(
    '휴회 최대 개월 수 %j는 400이고 저장하지 않는다',
    async (months) => {
      const res = await call('PUT', {
        feeBankAccount: '카카오뱅크 0000',
        leaveRequestMaxMonths: months,
      });
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('휴회 최대 개월 수는 1~12 사이로 정해주세요');
      expect(await saved()).toBeNull();
    }
  );

  it('body가 없어도 400', async () => {
    const res = await call('PUT', undefined);
    expect(res.statusCode).toBe(400);
  });

  it('로그인하지 않으면 401이고 저장하지 않는다', async () => {
    mockUserId = null;
    const res = await call('PUT', {
      feeBankAccount: null,
      leaveRequestMaxMonths: 3,
    });
    expect(res.statusCode).toBe(401);
    expect(await saved()).toBeNull();
  });

  it('임원이 아니면 403이고 저장하지 않는다', async () => {
    mockUserId = 1001;
    const res = await call('PUT', {
      feeBankAccount: null,
      leaveRequestMaxMonths: 3,
    });
    expect(res.statusCode).toBe(403);
    expect(await saved()).toBeNull();
  });
});

describe('custom/fee — 요청 형식', () => {
  it('클럽 ID가 양의 정수가 아니면 400', async () => {
    for (const id of ['abc', '0', '-1', '1.5']) {
      const res = await call('GET', undefined, id);
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('클럽 ID가 필요합니다');
    }
  });

  it('GET·PUT 말고는 405', async () => {
    const res = await call('POST', {});
    expect(res.statusCode).toBe(405);
  });
});
