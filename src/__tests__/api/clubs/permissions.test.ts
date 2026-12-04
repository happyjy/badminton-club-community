import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

import putHandler from '@/pages/api/clubs/[id]/permissions/[clubMemberId]/index';
import logsHandler from '@/pages/api/clubs/[id]/permissions/[clubMemberId]/logs';
import candidatesHandler from '@/pages/api/clubs/[id]/permissions/candidates';
import listHandler from '@/pages/api/clubs/[id]/permissions/index';
import type {
  PermissionLogItem,
  PermissionMember,
  UpdateMemberAccessInput,
} from '@/types/clubPermission.types';

import {
  ADMIN_MEMBER_ID,
  ADMIN_USER_ID,
  buildRes,
  CLUB_ID,
  fakeDb,
} from './membership-fee/fakeFeeDb';

import type { NextApiRequest, NextApiResponse } from 'next';

jest.mock('@/lib/prisma', () => ({
  prisma: jest.requireActual<typeof import('./membership-fee/fakeFeeDb')>(
    './membership-fee/fakeFeeDb'
  ).fakeDb.prisma,
}));

let mockUserId = 7;
jest.mock('@/lib/session', () => ({
  withAuth:
    (inner: (req: unknown, res: unknown) => unknown) =>
    (req: Record<string, unknown>, res: unknown) => {
      req.user = { id: mockUserId };
      return inner(req, res);
    },
}));

type Res = {
  statusCode: number;
  body: {
    error?: string;
    message?: string;
    data: {
      members: PermissionMember[];
      candidates: PermissionMember[];
      member: PermissionMember;
      logs: PermissionLogItem[];
    };
  };
};

async function call(
  handler: (req: NextApiRequest, res: NextApiResponse) => unknown,
  method: string,
  query: Record<string, string>,
  body?: unknown
) {
  const res = buildRes();
  await handler(
    {
      method,
      query: { id: String(CLUB_ID), ...query },
      body,
    } as unknown as NextApiRequest,
    res as unknown as NextApiResponse
  );
  return res as unknown as Res;
}

const getList = () => call(listHandler, 'GET', {});
const getCandidates = (q?: string) =>
  call(candidatesHandler, 'GET', q === undefined ? {} : { q });
const getLogs = (id: number) =>
  call(logsHandler, 'GET', { clubMemberId: String(id) });
const putAccess = (id: number, body: UpdateMemberAccessInput | unknown) =>
  call(putHandler, 'PUT', { clubMemberId: String(id) }, body);

const saved = (id: number) =>
  fakeDb.state.members.find((m) => m.id === id) as Record<string, unknown>;

beforeEach(() => {
  fakeDb.reset();
  mockUserId = ADMIN_USER_ID;
  fakeDb.state.members[0].permissions = ['MEMBERSHIP_FEE', 'PERMISSION_ADMIN'];
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('권한 관리 API — 누가 부르는가', () => {
  it('권한 관리가 없는 관리자는 네 API 모두 403', async () => {
    fakeDb.state.members[0].permissions = ['MEMBERSHIP_FEE'];
    fakeDb.addMember({ id: 1, name: '가나다' });
    const input = { position: null, isAdmin: false, permissions: [] };
    const responses = [
      await getList(),
      await getCandidates(),
      await getLogs(1),
      await putAccess(1, input),
    ];
    responses.forEach((res) => {
      expect(res.statusCode).toBe(403);
      expect(res.body.error).toBe('권한이 없습니다');
    });
    expect(saved(1).permissions).toEqual([]);
  });

  it('메소드가 틀리면 405, 회원 ID가 숫자가 아니면 400', async () => {
    expect(
      (await call(putHandler, 'GET', { clubMemberId: '1' })).statusCode
    ).toBe(405);
    expect((await call(listHandler, 'PUT', {})).statusCode).toBe(405);
    expect(
      (await call(putHandler, 'PUT', { clubMemberId: 'abc' }, {})).statusCode
    ).toBe(400);
    expect((await call(logsHandler, 'GET', {})).statusCode).toBe(400);
  });
});

describe('권한 관리 API — 표', () => {
  it('표에는 관리자·직책·영역이 있는 승인·휴가 회원만, 정해진 순서로 나온다', async () => {
    fakeDb.addMember({
      id: 1,
      name: '가나다',
      position: '재무',
      positionOrder: 2,
    });
    fakeDb.addMember({
      id: 2,
      name: '라마바',
      position: '회장',
      positionOrder: 1,
    });
    fakeDb.addMember({
      id: 3,
      name: '사아자',
      permissions: ['LESSON'],
      status: 'ON_LEAVE',
    });
    fakeDb.addMember({ id: 4, name: '차카타' });
    fakeDb.addMember({
      id: 5,
      name: '파하가',
      position: '이사',
      status: 'LEFT',
    });
    const res = await getList();
    expect(res.statusCode).toBe(200);
    expect(res.body.data.members.map((m) => m.name)).toEqual([
      '라마바',
      '가나다',
      '관리자',
      '사아자',
    ]);
    expect(res.body.data.members[0]).toMatchObject({
      clubMemberId: 2,
      position: '회장',
      positionOrder: 1,
      permissions: [],
    });
  });
});

describe('권한 관리 API — 저장', () => {
  it('관리자·직책·영역을 저장하고 바뀐 칸마다 기록한다', async () => {
    fakeDb.addMember({ id: 1, name: '가나다' });
    const res = await putAccess(1, {
      position: '재무',
      isAdmin: true,
      permissions: ['MEMBERSHIP_FEE'],
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.message).toBe('권한을 저장했습니다');
    expect(res.body.data.member).toMatchObject({
      clubMemberId: 1,
      role: 'ADMIN',
      position: '재무',
      permissions: ['MEMBERSHIP_FEE'],
    });
    expect(saved(1)).toMatchObject({
      role: 'ADMIN',
      position: '재무',
      permissions: ['MEMBERSHIP_FEE'],
    });
    expect(fakeDb.state.permissionLogs.map((l) => l.field)).toEqual([
      'ROLE',
      'POSITION',
      'PERMISSION',
    ]);
    expect(fakeDb.state.permissionLogs[0].actorMemberId).toBe(ADMIN_MEMBER_ID);
  });

  it('바뀐 것이 없으면 기록하지 않는다', async () => {
    fakeDb.addMember({ id: 1, name: '가나다' });
    const input = { position: '재무', isAdmin: true, permissions: ['LESSON'] };
    await putAccess(1, input);
    const count = fakeDb.state.permissionLogs.length;
    expect(count).toBe(3);
    expect((await putAccess(1, input)).statusCode).toBe(200);
    expect(fakeDb.state.permissionLogs).toHaveLength(count);
  });

  it('영역은 중복을 합치고 정해진 순서로 저장한다', async () => {
    fakeDb.addMember({ id: 1, name: '가나다' });
    await putAccess(1, {
      position: null,
      isAdmin: false,
      permissions: ['LESSON', 'MEMBERSHIP_FEE', 'LESSON'],
    });
    expect(saved(1).permissions).toEqual(['MEMBERSHIP_FEE', 'LESSON']);
  });

  it('목록 밖 직책은 400 직책을 목록에서 골라주세요', async () => {
    fakeDb.addMember({ id: 1, name: '가나다' });
    const res = await putAccess(1, {
      position: '고문',
      isAdmin: false,
      permissions: [],
    });
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('직책을 목록에서 골라주세요');
    expect(saved(1).position).toBeNull();
  });

  it('이미 저장된 옛 직책은 그대로 보내면 영역을 바꿀 수 있다', async () => {
    fakeDb.addMember({ id: 1, name: '가나다', position: '고문' });
    const res = await putAccess(1, {
      position: '고문',
      isAdmin: false,
      permissions: ['LESSON'],
    });
    expect(res.statusCode).toBe(200);
    expect(saved(1)).toMatchObject({
      position: '고문',
      permissions: ['LESSON'],
    });
  });

  it('모르는 영역은 400 알 수 없는 권한입니다', async () => {
    fakeDb.addMember({ id: 1, name: '가나다' });
    const res = await putAccess(1, {
      position: null,
      isAdmin: false,
      permissions: ['ROOT'],
    });
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('알 수 없는 권한입니다');
    expect(saved(1).permissions).toEqual([]);
  });

  it('자기 권한 관리를 빼서 0명이 되면 400이고 아무것도 저장하지 않는다', async () => {
    const res = await putAccess(ADMIN_MEMBER_ID, {
      position: null,
      isAdmin: true,
      permissions: ['MEMBERSHIP_FEE'],
    });
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe(
      '권한 관리를 가진 사람이 한 명은 있어야 합니다'
    );
    expect(fakeDb.state.members[0].permissions).toEqual([
      'MEMBERSHIP_FEE',
      'PERMISSION_ADMIN',
    ]);
    expect(fakeDb.state.permissionLogs).toEqual([]);
  });

  it('다른 사람이 권한 관리를 가졌으면 내 것을 빼도 된다', async () => {
    fakeDb.addMember({
      id: 1,
      name: '가나다',
      permissions: ['PERMISSION_ADMIN'],
    });
    const res = await putAccess(ADMIN_MEMBER_ID, {
      position: null,
      isAdmin: true,
      permissions: ['MEMBERSHIP_FEE'],
    });
    expect(res.statusCode).toBe(200);
  });

  it('잠금 쿼리가 남은 사람 세기보다 먼저 실행된다', async () => {
    const order: string[] = [];
    jest.spyOn(fakeDb.prisma, '$queryRaw').mockImplementation(async () => {
      order.push('lock');
      return [];
    });
    const original = fakeDb.prisma.clubMember.count;
    jest
      .spyOn(fakeDb.prisma.clubMember, 'count')
      .mockImplementation(async (args) => {
        order.push('count');
        return original(args);
      });
    // 대상이 지금 권한 관리를 가진 사람이라야 세기가 실제로 돈다
    const res = await putAccess(ADMIN_MEMBER_ID, {
      position: null,
      isAdmin: true,
      permissions: ['MEMBERSHIP_FEE', 'PERMISSION_ADMIN', 'LESSON'],
    });
    expect(res.statusCode).toBe(200);
    expect(order).toContain('lock');
    expect(order).toContain('count');
    expect(order.indexOf('lock')).toBeLessThan(order.indexOf('count'));
  });

  describe('잠근 뒤 다시 읽은 대상으로 판단한다', () => {
    /** 잠금 쿼리가 도는 사이 다른 요청이 대상 행을 바꿔 커밋한 것을 흉내 낸다 */
    const changeDuringLock = (change: () => void) =>
      jest.spyOn(fakeDb.prisma, '$queryRaw').mockImplementation(async () => {
        change();
        return [];
      });

    it('기록의 이전 값은 잠근 뒤 다시 읽은 값이다', async () => {
      fakeDb.addMember({ id: 1, name: '가나다' });
      changeDuringLock(() => {
        saved(1).permissions = ['LESSON'];
      });
      // 미리 읽은 값(빈 영역)과 비교했다면 PERMISSION 기록이 한 줄 생긴다
      const res = await putAccess(1, {
        position: null,
        isAdmin: false,
        permissions: ['LESSON'],
      });
      expect(res.statusCode).toBe(200);
      expect(fakeDb.state.permissionLogs).toEqual([]);
    });

    it('잠그는 사이 대상이 탈퇴했으면 404이고 저장하지 않는다', async () => {
      fakeDb.addMember({ id: 1, name: '가나다' });
      changeDuringLock(() => {
        saved(1).status = 'LEFT';
      });
      const res = await putAccess(1, {
        position: null,
        isAdmin: false,
        permissions: ['LESSON'],
      });
      expect(res.statusCode).toBe(404);
      expect(res.body.error).toBe('회원을 찾을 수 없습니다');
      expect(saved(1).permissions).toEqual([]);
      expect(fakeDb.state.permissionLogs).toEqual([]);
    });

    it('옛 직책 허용도 잠근 뒤의 직책으로 따진다', async () => {
      fakeDb.addMember({ id: 1, name: '가나다', position: '고문' });
      changeDuringLock(() => {
        saved(1).position = null;
      });
      const res = await putAccess(1, {
        position: '고문',
        isAdmin: false,
        permissions: [],
      });
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('직책을 목록에서 골라주세요');
    });

    it('잠금은 대상 행 번호와 함께 요청한다', async () => {
      fakeDb.addMember({ id: 1, name: '가나다' });
      const spy = jest
        .spyOn(fakeDb.prisma, '$queryRaw')
        .mockImplementation(async () => []);
      await putAccess(1, { position: null, isAdmin: false, permissions: [] });
      const values = (spy.mock.calls[0] as unknown[]).slice(1);
      expect(values).toEqual([CLUB_ID, 1]);
    });
  });

  it('모양이 틀린 요청은 400과 한국어 메시지', async () => {
    fakeDb.addMember({ id: 1, name: '가나다' });
    const wrongType = await putAccess(1, {
      position: null,
      isAdmin: 'yes',
      permissions: [],
    });
    expect(wrongType.statusCode).toBe(400);
    expect(wrongType.body.error).toBe('잘못된 요청입니다');

    const missing = await putAccess(1, { position: null });
    expect(missing.statusCode).toBe(400);
    expect(missing.body.error).toBe('잘못된 요청입니다');

    const tooLong = await putAccess(1, {
      position: '가'.repeat(21),
      isAdmin: false,
      permissions: [],
    });
    expect(tooLong.statusCode).toBe(400);
    expect(tooLong.body.error).toBe('직책은 20자 이내로 입력해주세요');
  });

  it('탈퇴 회원은 404', async () => {
    fakeDb.addMember({ id: 1, name: '가나다', status: 'LEFT' });
    const res = await putAccess(1, {
      position: null,
      isAdmin: false,
      permissions: [],
    });
    expect(res.statusCode).toBe(404);
    expect(res.body.error).toBe('회원을 찾을 수 없습니다');
  });

  it('없는 회원도 404', async () => {
    const res = await putAccess(999, {
      position: null,
      isAdmin: false,
      permissions: [],
    });
    expect(res.statusCode).toBe(404);
  });
});

describe('권한 관리 API — 기록', () => {
  it('기록은 새것부터, 바꾼 사람 이름과 함께. 처음 설정은 이름이 null', async () => {
    fakeDb.addMember({ id: 1, name: '가나다' });
    fakeDb.state.permissionLogs.push(
      {
        id: 1,
        clubId: CLUB_ID,
        targetMemberId: 1,
        actorMemberId: null,
        field: 'PERMISSION',
        before: '',
        after: 'LESSON',
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
      {
        id: 2,
        clubId: CLUB_ID,
        targetMemberId: 1,
        actorMemberId: ADMIN_MEMBER_ID,
        field: 'ROLE',
        before: 'MEMBER',
        after: 'ADMIN',
        createdAt: new Date('2026-02-01T00:00:00Z'),
      },
      {
        id: 3,
        clubId: CLUB_ID,
        targetMemberId: 2,
        actorMemberId: ADMIN_MEMBER_ID,
        field: 'ROLE',
        before: 'MEMBER',
        after: 'ADMIN',
        createdAt: new Date('2026-03-01T00:00:00Z'),
      }
    );
    const res = await getLogs(1);
    expect(res.statusCode).toBe(200);
    const logs = res.body.data.logs;
    expect(logs.map((l) => l.id)).toEqual([2, 1]);
    expect(logs[0]).toMatchObject({
      field: 'ROLE',
      before: 'MEMBER',
      after: 'ADMIN',
      actorName: '관리자',
      createdAt: '2026-02-01T00:00:00.000Z',
    });
    expect(logs[1].actorName).toBeNull();
  });

  it('한 번 저장한 기록은 새 저장이 먼저, 한 저장 안에서는 권한·직책·관리자 순', async () => {
    fakeDb.addMember({ id: 1, name: '가나다' });
    await putAccess(1, {
      position: '재무',
      isAdmin: true,
      permissions: ['LESSON'],
    });
    await putAccess(1, { position: '총무', isAdmin: false, permissions: [] });
    const logs = (await getLogs(1)).body.data.logs;
    // 둘째 저장(권한·직책·관리자 순)이 먼저, 첫째 저장이 그 뒤
    expect(logs.map((l) => l.field)).toEqual([
      'PERMISSION',
      'POSITION',
      'ROLE',
      'PERMISSION',
      'POSITION',
      'ROLE',
    ]);
    expect(new Set(logs.map((l) => l.id)).size).toBe(6);
    expect(logs.slice(0, 3).every((l) => l.after !== '재무')).toBe(true);
  });

  it('최근 20건만 준다', async () => {
    for (let i = 1; i <= 25; i++) {
      fakeDb.state.permissionLogs.push({
        id: i,
        clubId: CLUB_ID,
        targetMemberId: 1,
        actorMemberId: null,
        field: 'POSITION',
        before: null,
        after: '회장',
        createdAt: new Date(2026, 0, i),
      });
    }
    expect((await getLogs(1)).body.data.logs).toHaveLength(20);
  });
});

describe('권한 관리 API — 사람 추가 검색', () => {
  it('승인 회원만 이름으로 최대 20명', async () => {
    for (let i = 1; i <= 25; i++) {
      fakeDb.addMember({ id: i, name: `가${String(i).padStart(2, '0')}` });
    }
    fakeDb.addMember({ id: 30, name: '나가가' });
    fakeDb.addMember({ id: 31, name: '다라마' });
    fakeDb.addMember({ id: 32, name: '가탈퇴', status: 'LEFT' });
    fakeDb.addMember({ id: 33, name: '가대기', status: 'PENDING' });

    const all = await getCandidates('');
    expect(all.statusCode).toBe(200);
    expect(all.body.data.candidates).toHaveLength(20);

    const blank = await getCandidates('   ');
    expect(blank.body.data.candidates).toHaveLength(20);

    const ga = (await getCandidates(' 가 ')).body.data.candidates;
    expect(ga).toHaveLength(20);
    expect(ga.every((c) => c.name?.includes('가'))).toBe(true);
    expect(ga.map((c) => c.name)).not.toContain('가탈퇴');
    expect(ga.map((c) => c.name)).not.toContain('가대기');

    const dara = (await getCandidates('라마')).body.data.candidates;
    expect(dara.map((c) => c.name)).toEqual(['다라마']);
  });

  it('표에 이미 있는 사람도 나온다', async () => {
    const res = await getCandidates('관리');
    expect(res.body.data.candidates.map((c) => c.name)).toEqual(['관리자']);
  });
});
