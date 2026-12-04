import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

import approveHandler from '@/pages/api/clubs/[id]/leave-requests/[requestId]/approve';
import rejectHandler from '@/pages/api/clubs/[id]/leave-requests/[requestId]/reject';
import indexHandler from '@/pages/api/clubs/[id]/leave-requests/index';

import {
  ADMIN_MEMBER_ID,
  ADMIN_USER_ID,
  buildRes,
  CLUB_ID,
  fakeDb,
} from './fakeFeeDb';

import type { NextApiRequest, NextApiResponse } from 'next';

jest.mock('@/lib/prisma', () => ({
  prisma:
    jest.requireActual<typeof import('./fakeFeeDb')>('./fakeFeeDb').fakeDb
      .prisma,
}));

/** 요청한 사람. 기본은 임원(관리자) */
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
  body: { error?: string; status?: number; message?: string; data?: any };
};
type Handler = (req: NextApiRequest, res: NextApiResponse) => unknown;
type AsyncFn = (...args: unknown[]) => Promise<unknown>;

async function call(
  handler: unknown,
  req: { method?: string; query?: Record<string, string>; body?: unknown }
): Promise<Res> {
  const res = buildRes();
  await (handler as Handler)(
    {
      method: 'GET',
      headers: { host: 'localhost:3000' },
      ...req,
      query: { id: String(CLUB_ID), ...req.query },
    } as unknown as NextApiRequest,
    res as unknown as NextApiResponse
  );
  return res as unknown as Res;
}

const approve = (requestId: number | string) =>
  call(approveHandler, {
    method: 'POST',
    query: { requestId: String(requestId) },
  });
const reject = (requestId: number | string, body: unknown) =>
  call(rejectHandler, {
    method: 'POST',
    query: { requestId: String(requestId) },
    body,
  });
const list = (status?: string) =>
  call(indexHandler, { query: status === undefined ? {} : { status } });

const NOW = '2026-11-20T03:00:00.000Z';

/** 2026.12 ~ 2027.01 */
const RANGE = { startYear: 2026, startMonth: 12, endYear: 2027, endMonth: 1 };
const addRequest = (data: Record<string, unknown> = {}) =>
  fakeDb.addLeaveRequest({
    clubMemberId: 1,
    ...RANGE,
    reason: '해외 출장',
    ...data,
  });

const ym = (year: number, month: number) => ({ year, month });
const monthOf = (paymentId: string) => {
  const { year, month } = fakeDb.payment(paymentId);
  return { year, month };
};
const request = (id: number) =>
  fakeDb.state.leaveRequests.find((r) => r.id === id) as Record<
    string,
    unknown
  >;

/** 승인이 바꿀 수 있는 표의 사본. 아무것도 안 바뀌었는지 통째로 비교한다 */
const snapshot = () =>
  structuredClone({
    leaves: fakeDb.state.leaves,
    payments: fakeDb.state.payments,
    leaveRequests: fakeDb.state.leaveRequests,
  });

/**
 * 실제 Prisma처럼 읽은 행의 사본을 준다.
 * 메모리 DB는 행을 그대로 줘서, 먼저 읽은 행에 나중에 바뀐 값이 비쳐 보인다.
 */
function returnCopies(model: unknown, method: string) {
  const target = model as Record<string, AsyncFn>;
  const original = target[method];
  jest
    .spyOn(target, method)
    .mockImplementation(async (...args: unknown[]) =>
      structuredClone(await original(...args))
    );
}

/** 잠그는 순간에 일어난 일을 흉내 낸다 (먼저 잠근 요청이 커밋하고 간 상황) */
function whileWaitingForLock(change: () => void) {
  jest.spyOn(fakeDb.prisma, '$queryRaw').mockImplementationOnce(async () => {
    change();
    return [];
  });
}

beforeEach(() => {
  // jest.setup.js가 console.error를 모의 함수로 바꿔 두어, 앞 테스트의 호출이 남는다
  jest.clearAllMocks();
  fakeDb.reset();
  mockUserId = ADMIN_USER_ID;
  jest.useFakeTimers({ now: new Date(NOW) });
  fakeDb.addMember({
    id: 1,
    name: '가나다',
    feeObligationStartAt: new Date(2026, 0, 1),
  });
  const { clubMember, leaveRequest, memberLeave, membershipPayment } =
    fakeDb.prisma;
  for (const method of ['findFirst', 'findUnique', 'findMany']) {
    returnCopies(clubMember, method);
    returnCopies(leaveRequest, method);
  }
  returnCopies(memberLeave, 'findMany');
  returnCopies(membershipPayment, 'findMany');
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('휴회 승인 POST', () => {
  it('휴회를 등록하고 기간 안의 납부를 다음 의무월로 옮긴다', async () => {
    const payment = fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });
    const id = addRequest();
    const other = addRequest({
      startYear: 2027,
      startMonth: 5,
      endMonth: 5,
    });

    const res = await approve(id);

    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe(200);
    expect(res.body.message).toBe('휴회를 승인했습니다');
    expect(res.body.data).toEqual({
      request: {
        id,
        ...RANGE,
        months: 2,
        reason: '해외 출장',
        status: 'APPROVED',
        createdAt: new Date(2026, 10, 1).toISOString(),
        decidedAt: NOW,
        rejectReason: null,
      },
      moved: [{ from: ym(2026, 12), to: ym(2027, 2), amount: 25000 }],
      notMoved: [],
    });
    expect(fakeDb.state.leaves).toHaveLength(1);
    expect(fakeDb.state.leaves[0]).toMatchObject({
      clubMemberId: 1,
      ...RANGE,
      reason: '해외 출장',
    });
    expect(monthOf(payment)).toEqual(ym(2027, 2));
    expect(request(id)).toMatchObject({
      status: 'APPROVED',
      decidedById: ADMIN_MEMBER_ID,
      decidedAt: new Date(NOW),
      memberLeaveId: fakeDb.state.leaves[0].id,
      rejectReason: null,
    });
    expect(request(other)).toMatchObject({
      status: 'PENDING',
      decidedById: null,
      decidedAt: null,
      memberLeaveId: null,
    });
  });

  it('기간에 낸 회비가 없으면 휴회만 등록한다', async () => {
    const payment = fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 11) });
    const res = await approve(addRequest());
    expect(res.statusCode).toBe(200);
    expect(res.body.data).toMatchObject({ moved: [], notMoved: [] });
    expect(fakeDb.state.leaves).toHaveLength(1);
    expect(monthOf(payment)).toEqual(ym(2026, 11));
  });

  it('기간 밖의 의무 없는 납부는 건드리지 않는다', async () => {
    fakeDb.addLeave(1, ym(2026, 3));
    const inOldLeave = fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 3) });
    const beforeStart = fakeDb.addPayment({
      clubMemberId: 1,
      ...ym(2025, 12),
    });
    const afterRange = fakeDb.addPayment({ clubMemberId: 1, ...ym(2027, 2) });

    const res = await approve(addRequest());

    expect(res.statusCode).toBe(200);
    expect(res.body.data).toMatchObject({ moved: [], notMoved: [] });
    expect(monthOf(inOldLeave)).toEqual(ym(2026, 3));
    expect(monthOf(beforeStart)).toEqual(ym(2025, 12));
    expect(monthOf(afterRange)).toEqual(ym(2027, 2));
  });

  it('해를 넘는 기간의 납부는 앞 달부터 차례로 옮긴다', async () => {
    // 읽은 차례와 상관없이 앞 달부터 돌려준다
    const january = fakeDb.addPayment({
      clubMemberId: 1,
      ...ym(2027, 1),
      amount: 30000,
    });
    const december = fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });

    const res = await approve(addRequest());

    expect(res.body.data.moved).toEqual([
      { from: ym(2026, 12), to: ym(2027, 2), amount: 25000 },
      { from: ym(2027, 1), to: ym(2027, 3), amount: 30000 },
    ]);
    expect(monthOf(december)).toEqual(ym(2027, 2));
    expect(monthOf(january)).toEqual(ym(2027, 3));
  });

  it('같은 달 두 건은 같은 달로 함께 옮긴다', async () => {
    const first = fakeDb.addPayment({
      clubMemberId: 1,
      ...ym(2026, 12),
      amount: 20000,
    });
    const january = fakeDb.addPayment({ clubMemberId: 1, ...ym(2027, 1) });
    const second = fakeDb.addPayment({
      clubMemberId: 1,
      ...ym(2026, 12),
      amount: 5000,
    });

    const res = await approve(addRequest());

    expect(res.body.data.moved).toEqual([
      { from: ym(2026, 12), to: ym(2027, 2), amount: 20000 },
      { from: ym(2026, 12), to: ym(2027, 2), amount: 5000 },
      { from: ym(2027, 1), to: ym(2027, 3), amount: 25000 },
    ]);
    expect(monthOf(first)).toEqual(ym(2027, 2));
    expect(monthOf(second)).toEqual(ym(2027, 2));
    expect(monthOf(january)).toEqual(ym(2027, 3));
  });

  it('면제 달로는 옮기지 않는다', async () => {
    fakeDb.state.exemptions.push({
      clubMemberId: 1,
      year: 2027,
      startMonth: 2,
      endMonth: 3,
    });
    const payment = fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });
    const res = await approve(addRequest());
    expect(res.statusCode).toBe(200);
    expect(monthOf(payment)).toEqual(ym(2027, 4));
  });

  it('이미 낸 달로는 옮기지 않는다', async () => {
    fakeDb.addPayment({ clubMemberId: 1, ...ym(2027, 2) });
    const payment = fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });
    const res = await approve(addRequest());
    expect(res.statusCode).toBe(200);
    expect(monthOf(payment)).toEqual(ym(2027, 3));
  });

  it('다른 휴회 달과 회비 시작월 앞의 달로는 옮기지 않는다', async () => {
    fakeDb.addLeave(1, ym(2027, 2), ym(2027, 3));
    const payment = fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });
    expect((await approve(addRequest())).statusCode).toBe(200);
    expect(monthOf(payment)).toEqual(ym(2027, 4));

    fakeDb.addMember({
      id: 2,
      name: '라마바',
      feeObligationStartAt: new Date(2027, 4, 1),
    });
    const early = fakeDb.addPayment({ clubMemberId: 2, ...ym(2026, 12) });
    expect((await approve(addRequest({ clubMemberId: 2 }))).statusCode).toBe(
      200
    );
    expect(monthOf(early)).toEqual(ym(2027, 5));
  });

  it('납부는 연·월만 바뀌고 다른 회원의 납부·휴회·면제는 섞이지 않는다', async () => {
    fakeDb.addMember({ id: 2, name: '라마바' });
    fakeDb.addLeave(2, ym(2026, 1), null);
    fakeDb.state.exemptions.push({ clubMemberId: 2, year: 2027 });
    const others = [ym(2026, 12), ym(2027, 1), ym(2027, 2)].map((month) =>
      fakeDb.addPayment({ clubMemberId: 2, ...month })
    );
    const mine = fakeDb.addPayment({
      clubMemberId: 1,
      ...ym(2026, 12),
      amount: 22917,
      period: 'ANNUAL',
      paymentRecordId: 'rec-7',
      confirmedAt: new Date(2026, 0, 5),
      confirmedById: 77,
      manualReason: null,
    });
    const manual = fakeDb.addManualPayment({
      clubMemberId: 1,
      ...ym(2027, 1),
      manualReason: '현금으로 받음',
      confirmedById: 77,
    });
    const before = structuredClone({
      others: others.map((id) => fakeDb.payment(id)),
      mine: fakeDb.payment(mine),
      manual: fakeDb.payment(manual),
    });

    const res = await approve(addRequest());

    expect(res.statusCode).toBe(200);
    expect(res.body.data.notMoved).toEqual([]);
    expect(res.body.data.moved).toHaveLength(2);
    expect(others.map((id) => fakeDb.payment(id))).toEqual(before.others);
    expect(fakeDb.payment(mine)).toEqual({ ...before.mine, ...ym(2027, 2) });
    expect(fakeDb.payment(manual)).toEqual({
      ...before.manual,
      ...ym(2027, 3),
    });
  });

  it('납부는 그 회원 것만 정해진 차례로 읽는다', async () => {
    const read = jest.spyOn(fakeDb.prisma.membershipPayment, 'findMany');
    await approve(addRequest());
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0][0]).toMatchObject({
      where: { clubMemberId: 1 },
      orderBy: [
        { year: 'asc' },
        { month: 'asc' },
        { confirmedAt: 'asc' },
        { id: 'asc' },
      ],
    });
  });

  it('트랜잭션에 제한 시간 30초를 준다 (행 잠금을 기다리고 조회가 여러 번이라 기본 5초로는 모자란다)', async () => {
    const transaction = jest.spyOn(fakeDb.prisma, '$transaction');
    expect((await approve(addRequest())).statusCode).toBe(200);
    expect(transaction.mock.calls as unknown[][]).toEqual([
      [expect.any(Function), { timeout: 30_000 }],
    ]);
  });

  it('클럽의 최대 개월 수가 줄었어도 승인할 수 있다', async () => {
    fakeDb.setCustomSettings({ leaveRequestMaxMonths: 1 });
    const res = await approve(addRequest({ endMonth: 3 }));
    expect(res.statusCode).toBe(200);
    expect(res.body.data.request.months).toBe(4);
    expect(fakeDb.state.leaves).toHaveLength(1);
  });

  it('임원이 자기 신청을 승인할 수 있다', async () => {
    const id = addRequest({ clubMemberId: ADMIN_MEMBER_ID });
    const res = await approve(id);
    expect(res.statusCode).toBe(200);
    expect(request(id)).toMatchObject({
      status: 'APPROVED',
      decidedById: ADMIN_MEMBER_ID,
    });
    expect(fakeDb.state.leaves[0]).toMatchObject({
      clubMemberId: ADMIN_MEMBER_ID,
    });
  });
});

describe('휴회 승인 POST — 탈퇴·재가입 회원', () => {
  it('옮길 의무월이 없는 납부는 그대로 두고 사유를 돌려준다', async () => {
    fakeDb.addMember({
      id: 2,
      name: '라마바',
      status: 'LEFT',
      leftAt: new Date(2026, 11, 20),
    });
    const january = fakeDb.addPayment({
      clubMemberId: 2,
      ...ym(2027, 1),
      amount: 30000,
    });
    const december = fakeDb.addPayment({ clubMemberId: 2, ...ym(2026, 12) });

    const res = await approve(addRequest({ clubMemberId: 2 }));

    expect(res.statusCode).toBe(200);
    expect(res.body.data.moved).toEqual([]);
    expect(res.body.data.notMoved).toEqual([
      {
        year: 2026,
        month: 12,
        amount: 25000,
        reason: '옮길 의무월이 없습니다',
      },
      { year: 2027, month: 1, amount: 30000, reason: '옮길 의무월이 없습니다' },
    ]);
    expect(monthOf(december)).toEqual(ym(2026, 12));
    expect(monthOf(january)).toEqual(ym(2027, 1));
    expect(fakeDb.state.leaves).toHaveLength(1);
  });

  it('탈퇴월까지 남은 의무월로는 옮기고, 자리가 모자란 건만 남긴다', async () => {
    fakeDb.addMember({
      id: 2,
      name: '라마바',
      status: 'LEFT',
      leftAt: new Date(2027, 1, 20),
    });
    const december = fakeDb.addPayment({ clubMemberId: 2, ...ym(2026, 12) });
    const january = fakeDb.addPayment({ clubMemberId: 2, ...ym(2027, 1) });

    const res = await approve(addRequest({ clubMemberId: 2 }));

    expect(res.body.data.moved).toEqual([
      { from: ym(2026, 12), to: ym(2027, 2), amount: 25000 },
    ]);
    expect(res.body.data.notMoved).toEqual([
      { year: 2027, month: 1, amount: 25000, reason: '옮길 의무월이 없습니다' },
    ]);
    expect(monthOf(december)).toEqual(ym(2027, 2));
    expect(monthOf(january)).toEqual(ym(2027, 1));
  });

  it('다시 가입한 회원은 예전 탈퇴일이 남아 있어도 옮긴다', async () => {
    fakeDb.addMember({
      id: 2,
      name: '라마바',
      status: 'APPROVED',
      leftAt: new Date(2026, 5, 20),
    });
    const payment = fakeDb.addPayment({ clubMemberId: 2, ...ym(2026, 12) });
    const res = await approve(addRequest({ clubMemberId: 2 }));
    expect(res.body.data.notMoved).toEqual([]);
    expect(monthOf(payment)).toEqual(ym(2027, 2));
  });

  it('휴가중(ON_LEAVE) 회원의 남은 탈퇴일도 보지 않는다', async () => {
    fakeDb.addMember({
      id: 2,
      name: '라마바',
      status: 'ON_LEAVE',
      leftAt: new Date(2026, 5, 20),
    });
    const payment = fakeDb.addPayment({ clubMemberId: 2, ...ym(2026, 12) });
    await approve(addRequest({ clubMemberId: 2 }));
    expect(monthOf(payment)).toEqual(ym(2027, 2));
  });

  it('탈퇴한 회원의 탈퇴일이 잠금을 기다리는 사이 바뀌면 바뀐 값으로 정한다', async () => {
    const payment = fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });
    const id = addRequest();
    whileWaitingForLock(() => {
      const index = fakeDb.state.members.findIndex((m) => m.id === 1);
      fakeDb.state.members[index] = {
        ...fakeDb.state.members[index],
        status: 'LEFT',
        leftAt: new Date(2026, 11, 20),
      };
    });
    const res = await approve(id);
    expect(res.body.data.moved).toEqual([]);
    expect(res.body.data.notMoved).toHaveLength(1);
    expect(monthOf(payment)).toEqual(ym(2026, 12));
  });
});

describe('휴회 승인 POST — 기존 휴회와 겹침', () => {
  it.each([
    ['첫 달만', ym(2026, 12), ym(2026, 12)],
    ['앞에서 걸침', ym(2026, 10), ym(2026, 12)],
    ['뒤에서 걸침', ym(2027, 1), ym(2027, 3)],
    ['통째로 덮음', ym(2026, 6), ym(2027, 6)],
    ['끝 없는 휴회', ym(2026, 6), null],
    ['기간 안에서 시작하는 끝 없는 휴회', ym(2027, 1), null],
  ])('%s: 400이고 아무것도 바뀌지 않는다', async (_name, start, end) => {
    fakeDb.addLeave(1, start, end);
    fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });
    const id = addRequest();
    const before = snapshot();

    const res = await approve(id);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: '이미 휴회로 등록된 달과 겹칩니다',
      status: 400,
    });
    expect(snapshot()).toEqual(before);
  });

  it('바로 앞뒤 달의 휴회는 겹치지 않는다', async () => {
    fakeDb.addLeave(1, ym(2026, 10), ym(2026, 11));
    fakeDb.addLeave(1, ym(2027, 2), ym(2027, 2));
    expect((await approve(addRequest())).statusCode).toBe(200);
    expect(fakeDb.state.leaves).toHaveLength(3);
  });

  it('뒤에 끝 없는 휴회가 있으면 승인하되 납부는 옮기지 못한다', async () => {
    fakeDb.addLeave(1, ym(2027, 2), null);
    const payment = fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });
    const res = await approve(addRequest());
    expect(res.statusCode).toBe(200);
    expect(res.body.data.notMoved).toEqual([
      {
        year: 2026,
        month: 12,
        amount: 25000,
        reason: '옮길 의무월이 없습니다',
      },
    ]);
    expect(monthOf(payment)).toEqual(ym(2026, 12));
  });

  it('다른 회원의 휴회와는 겹쳐도 된다', async () => {
    fakeDb.addMember({ id: 2, name: '라마바' });
    fakeDb.addLeave(2, ym(2026, 6), null);
    expect((await approve(addRequest())).statusCode).toBe(200);
  });
});

describe('휴회 승인 POST — 이미 처리된 신청과 동시 처리', () => {
  it.each(['CANCELED', 'REJECTED', 'APPROVED'])(
    '%s 신청은 400이고 아무것도 바뀌지 않는다',
    async (status) => {
      fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });
      const id = addRequest({ status });
      const before = snapshot();
      const res = await approve(id);
      expect(res.statusCode).toBe(400);
      expect(res.body).toEqual({
        error: '이미 처리된 신청입니다',
        status: 400,
      });
      expect(fakeDb.state.leaves).toHaveLength(0);
      expect(snapshot()).toEqual(before);
    }
  );

  it('같은 신청을 두 번 승인하면 두 번째는 400이고 휴회는 1건이다', async () => {
    const payment = fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });
    const id = addRequest();
    expect((await approve(id)).statusCode).toBe(200);
    const second = await approve(id);
    expect(second.statusCode).toBe(400);
    expect(second.body.error).toBe('이미 처리된 신청입니다');
    expect(fakeDb.state.leaves).toHaveLength(1);
    expect(monthOf(payment)).toEqual(ym(2027, 2));
  });

  it('회원 행을 FOR UPDATE로 잠근 뒤에 신청을 다시 읽고 겹침을 본다', async () => {
    const { prisma } = fakeDb;
    const lock = jest.spyOn(prisma, '$queryRaw');
    const readRequest = jest.spyOn(prisma.leaveRequest, 'findUnique');
    const readLeaves = jest.spyOn(prisma.memberLeave, 'findMany');
    const readPayments = jest.spyOn(prisma.membershipPayment, 'findMany');
    const createLeave = jest.spyOn(prisma.memberLeave, 'create');

    expect((await approve(addRequest())).statusCode).toBe(200);

    expect(lock).toHaveBeenCalledTimes(1);
    const [strings, ...values] = lock.mock.calls[0] as unknown as [
      string[],
      ...unknown[],
    ];
    expect(strings.join('?')).toBe(
      'SELECT "id" FROM "ClubMember" WHERE "id" = ? FOR UPDATE'
    );
    expect(values).toEqual([1]);

    const lockOrder = lock.mock.invocationCallOrder[0];
    const createOrder = createLeave.mock.invocationCallOrder[0];
    const requestReads = readRequest.mock.invocationCallOrder;
    const leaveReads = readLeaves.mock.invocationCallOrder;
    expect(requestReads[0]).toBeLessThan(lockOrder);
    expect(
      requestReads.some((order) => order > lockOrder && order < createOrder)
    ).toBe(true);
    // 겹침은 잠근 뒤·만들기 전에, 이월에 쓸 휴회 목록과 납부는 만든 뒤에 읽는다
    expect(leaveReads[0]).toBeGreaterThan(lockOrder);
    expect(leaveReads[0]).toBeLessThan(createOrder);
    expect(leaveReads[leaveReads.length - 1]).toBeGreaterThan(createOrder);
    expect(readPayments.mock.invocationCallOrder[0]).toBeGreaterThan(
      createOrder
    );
  });

  it('잠금을 기다리는 사이 처리된 신청은 휴회를 만들기 전에 400', async () => {
    const id = addRequest();
    const createLeave = jest.spyOn(fakeDb.prisma.memberLeave, 'create');
    whileWaitingForLock(() => {
      Object.assign(request(id), { status: 'CANCELED' });
    });
    const res = await approve(id);
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('이미 처리된 신청입니다');
    expect(createLeave).not.toHaveBeenCalled();
  });

  it('잠금을 기다리는 사이 등록된 휴회와 겹치면 400', async () => {
    const id = addRequest();
    whileWaitingForLock(() => fakeDb.addLeave(1, ym(2027, 1)));
    const res = await approve(id);
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('이미 휴회로 등록된 달과 겹칩니다');
  });

  it('마지막에 신청이 대기가 아니면 400이고 휴회와 이월을 모두 되돌린다', async () => {
    const december = fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });
    const january = fakeDb.addPayment({ clubMemberId: 1, ...ym(2027, 1) });
    const id = addRequest();
    const before = snapshot();
    jest
      .spyOn(fakeDb.prisma.leaveRequest, 'updateMany')
      .mockResolvedValueOnce({ count: 0 });

    const res = await approve(id);

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('이미 처리된 신청입니다');
    expect(fakeDb.state.leaves).toHaveLength(0);
    expect(monthOf(december)).toEqual(ym(2026, 12));
    expect(monthOf(january)).toEqual(ym(2027, 1));
    expect(request(id).status).toBe('PENDING');
    expect(snapshot()).toEqual(before);
  });

  it('처리하는 사이 회원이 취소하면 승인으로 덮지 않는다', async () => {
    const payment = fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });
    const id = addRequest();
    const movePayment = fakeDb.prisma.membershipPayment.updateMany;
    jest
      .spyOn(fakeDb.prisma.membershipPayment, 'updateMany')
      .mockImplementationOnce(async (args) => {
        // 취소 API는 회원 행을 잠그지 않아 이 사이에 커밋될 수 있다
        Object.assign(request(id), { status: 'CANCELED' });
        return movePayment(args);
      });
    const res = await approve(id);
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('이미 처리된 신청입니다');
    expect(fakeDb.state.leaves).toHaveLength(0);
    expect(monthOf(payment)).toEqual(ym(2026, 12));
  });

  it('납부 하나를 못 옮기면 500이고 앞서 옮긴 것까지 모두 되돌린다', async () => {
    const errorSpy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });
    fakeDb.addPayment({ clubMemberId: 1, ...ym(2027, 1) });
    const id = addRequest();
    const before = snapshot();
    const { membershipPayment } = fakeDb.prisma;
    const original = membershipPayment.updateMany;
    const update = jest
      .spyOn(membershipPayment, 'updateMany')
      .mockImplementationOnce(original)
      .mockResolvedValueOnce({ count: 0 });

    const res = await approve(id);

    expect(update).toHaveBeenCalledTimes(2);
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({
      error: '처리 중 오류가 발생했습니다',
      status: 500,
    });
    expect(snapshot()).toEqual(before);
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it('읽은 뒤에 다른 달로 옮겨진 납부는 덮지 않고 500', async () => {
    const errorSpy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });
    const january = fakeDb.addPayment({ clubMemberId: 1, ...ym(2027, 1) });
    const id = addRequest();
    const { membershipPayment } = fakeDb.prisma;
    const original = membershipPayment.updateMany;
    jest
      .spyOn(membershipPayment, 'updateMany')
      .mockImplementationOnce(async (args) => {
        Object.assign(fakeDb.payment(january), ym(2027, 5));
        return original(args);
      });

    const res = await approve(id);

    expect(res.statusCode).toBe(500);
    expect(fakeDb.state.leaves).toHaveLength(0);
    expect(request(id).status).toBe('PENDING');
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });
});

describe('휴회 거절 POST', () => {
  it('사유와 함께 거절하고, 휴회와 납부는 그대로다', async () => {
    fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });
    const id = addRequest();
    const other = addRequest({ startMonth: 11, endYear: 2026, endMonth: 11 });
    const before = snapshot();

    const res = await reject(id, { reason: '  증빙이 필요해요  ' });

    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe(200);
    expect(res.body.message).toBe('휴회 신청을 거절했습니다');
    expect(res.body.data).toEqual({
      request: {
        id,
        ...RANGE,
        months: 2,
        reason: '해외 출장',
        status: 'REJECTED',
        createdAt: new Date(2026, 10, 1).toISOString(),
        decidedAt: NOW,
        rejectReason: '증빙이 필요해요',
      },
    });
    expect(request(id)).toMatchObject({
      status: 'REJECTED',
      rejectReason: '증빙이 필요해요',
      decidedById: ADMIN_MEMBER_ID,
      decidedAt: new Date(NOW),
      memberLeaveId: null,
    });
    expect(request(other).status).toBe('PENDING');
    expect(snapshot().leaves).toEqual(before.leaves);
    expect(snapshot().payments).toEqual(before.payments);
  });

  it.each([
    ['사유 없음', {}, '거절 사유를 입력해주세요'],
    ['본문 없음', undefined, '거절 사유를 입력해주세요'],
    ['빈칸', { reason: '   ' }, '거절 사유를 입력해주세요'],
    [
      '101자',
      { reason: '가'.repeat(101) },
      '거절 사유는 100자까지 쓸 수 있습니다',
    ],
  ])('%s: 400', async (_name, body, error) => {
    const id = addRequest();
    const res = await reject(id, body);
    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error, status: 400 });
    expect(request(id).status).toBe('PENDING');
  });

  it('사유는 100자까지 된다', async () => {
    expect(
      (await reject(addRequest(), { reason: '가'.repeat(100) })).statusCode
    ).toBe(200);
  });

  it.each(['APPROVED', 'REJECTED', 'CANCELED'])(
    '%s 신청은 400이고 바뀌지 않는다',
    async (status) => {
      const id = addRequest({ status, rejectReason: '먼저 쓴 사유' });
      const before = snapshot();
      const res = await reject(id, { reason: '늦은 거절' });
      expect(res.statusCode).toBe(400);
      expect(res.body).toEqual({
        error: '이미 처리된 신청입니다',
        status: 400,
      });
      expect(snapshot()).toEqual(before);
    }
  );

  it('신청을 읽은 뒤에 승인된 신청을 거절로 덮지 않는다', async () => {
    const id = addRequest();
    const { clubMember } = fakeDb.prisma;
    const findMember = clubMember.findFirst;
    jest.spyOn(clubMember, 'findFirst').mockImplementationOnce(async (args) => {
      Object.assign(request(id), { status: 'APPROVED' });
      return findMember(args);
    });
    const res = await reject(id, { reason: '늦은 거절' });
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('이미 처리된 신청입니다');
    expect(request(id)).toMatchObject({
      status: 'APPROVED',
      rejectReason: null,
    });
  });
});

describe('승인·거절 — 신청 찾기와 권한', () => {
  const actions: [string, (requestId: number | string) => Promise<Res>][] = [
    ['승인', (requestId) => approve(requestId)],
    ['거절', (requestId) => reject(requestId, { reason: '사유' })],
  ];

  it.each(actions)('%s: 다른 클럽 회원의 신청은 404', async (_name, run) => {
    fakeDb.addMember({ id: 50, name: '다른클럽', clubId: 2 });
    fakeDb.addPayment({ clubMemberId: 50, ...ym(2026, 12) });
    const id = addRequest({ clubMemberId: 50 });
    const before = snapshot();
    const res = await run(id);
    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: '신청을 찾을 수 없습니다', status: 404 });
    expect(snapshot()).toEqual(before);
  });

  it.each(actions)('%s: 없는 신청과 잘못된 id는 404', async (_name, run) => {
    addRequest();
    const before = snapshot();
    const find = jest.spyOn(fakeDb.prisma.leaveRequest, 'findUnique');
    for (const requestId of ['abc', '0', '-1', '1.5', '999']) {
      // 잘못된 id로는 조회하지 않는다 (실제 DB는 NaN·소수 조회에서 오류를 낸다)
      expect(find).not.toHaveBeenCalled();
      const res = await run(requestId);
      expect(res.statusCode).toBe(404);
      expect(res.body).toEqual({
        error: '신청을 찾을 수 없습니다',
        status: 404,
      });
    }
    expect(snapshot()).toEqual(before);
  });

  it.each(actions)(
    '%s: 일반 회원, 회비 정산 권한이 있어도 승인 상태가 아닌 사람·다른 클럽 사람은 403',
    async (_name, run) => {
      fakeDb.addMember({
        id: 2,
        name: '휴가임원',
        role: 'ADMIN',
        status: 'ON_LEAVE',
        permissions: ['MEMBERSHIP_FEE'],
      });
      fakeDb.addMember({
        id: 3,
        name: '탈퇴임원',
        role: 'ADMIN',
        status: 'LEFT',
        permissions: ['MEMBERSHIP_FEE'],
      });
      fakeDb.addMember({
        id: 4,
        name: '다른클럽임원',
        role: 'ADMIN',
        clubId: 2,
        permissions: ['MEMBERSHIP_FEE'],
      });
      fakeDb.addMember({
        id: 6,
        name: '가입대기',
        status: 'PENDING',
        permissions: ['MEMBERSHIP_FEE'],
      });
      const id = addRequest();
      const before = snapshot();
      for (const userId of [1001, 1002, 1003, 1004, 1006, 5555]) {
        mockUserId = userId;
        const res = await run(id);
        expect(res.statusCode).toBe(403);
        expect(res.body).toEqual({ error: '권한이 없습니다', status: 403 });
      }
      expect(snapshot()).toEqual(before);
    }
  );

  it.each([
    ['승인', approveHandler],
    ['거절', rejectHandler],
  ])('%s: POST 외는 405, 잘못된 클럽 ID는 400', async (_name, handler) => {
    const get = await call(handler, { query: { requestId: '1' } });
    expect(get.statusCode).toBe(405);
    expect(get.body.error).toBe('허용되지 않는 메소드입니다');
    for (const id of ['abc', '0', '1.5']) {
      const bad = await call(handler, {
        method: 'POST',
        query: { id, requestId: '1' },
      });
      expect(bad.statusCode).toBe(400);
      expect(bad.body.error).toBe('클럽 ID가 필요합니다');
    }
  });
});

describe('임원 휴회 신청 목록 GET', () => {
  const ids = (res: Res) =>
    res.body.data.requests.map((r: { id: number }) => r.id);

  it('대기 목록은 신청일 순이고 회원·개월 수·납부 건수를 싣는다', async () => {
    fakeDb.addMember({ id: 2, name: '라마바' });
    fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 11) });
    fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });
    fakeDb.addPayment({ clubMemberId: 1, ...ym(2027, 1) });
    fakeDb.addPayment({ clubMemberId: 1, ...ym(2027, 2) });
    fakeDb.addPayment({ clubMemberId: 2, ...ym(2026, 12) });
    const late = addRequest({ createdAt: new Date(2026, 10, 9) });
    const early = addRequest({
      clubMemberId: 2,
      createdAt: new Date(2026, 10, 2),
      endYear: 2026,
      endMonth: 12,
      reason: '부상',
    });
    addRequest({ status: 'REJECTED', decidedAt: new Date(2026, 10, 3) });
    addRequest({ status: 'APPROVED', decidedAt: new Date(2026, 10, 3) });
    addRequest({ status: 'CANCELED', decidedAt: new Date(2026, 10, 3) });

    const res = await list('pending');

    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe(200);
    expect(res.body.data).toEqual({
      requests: [
        {
          id: early,
          startYear: 2026,
          startMonth: 12,
          endYear: 2026,
          endMonth: 12,
          months: 1,
          reason: '부상',
          status: 'PENDING',
          createdAt: new Date(2026, 10, 2).toISOString(),
          decidedAt: null,
          rejectReason: null,
          userId: 1002,
          memberName: '라마바',
          paidCount: 1,
          decidedByName: null,
        },
        {
          id: late,
          ...RANGE,
          months: 2,
          reason: '해외 출장',
          status: 'PENDING',
          createdAt: new Date(2026, 10, 9).toISOString(),
          decidedAt: null,
          rejectReason: null,
          userId: 1001,
          memberName: '가나다',
          paidCount: 2,
          decidedByName: null,
        },
      ],
    });
  });

  it('처리된 목록은 승인·거절·취소를 처리일 최근 순으로 준다', async () => {
    addRequest();
    const rejected = addRequest({
      status: 'REJECTED',
      decidedAt: new Date(2026, 10, 3),
      decidedById: ADMIN_MEMBER_ID,
      rejectReason: '증빙이 필요해요',
    });
    const canceled = addRequest({
      status: 'CANCELED',
      decidedAt: new Date(2026, 10, 9),
    });
    const approved = addRequest({
      status: 'APPROVED',
      decidedAt: new Date(2026, 10, 6),
      decidedById: ADMIN_MEMBER_ID,
    });
    fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });

    const res = await list('decided');

    expect(res.statusCode).toBe(200);
    expect(ids(res)).toEqual([canceled, approved, rejected]);
    expect(res.body.data.requests).toMatchObject([
      { status: 'CANCELED', decidedByName: null, paidCount: 1 },
      {
        status: 'APPROVED',
        decidedByName: '관리자',
        decidedAt: new Date(2026, 10, 6).toISOString(),
        paidCount: 1,
      },
      {
        status: 'REJECTED',
        decidedByName: '관리자',
        rejectReason: '증빙이 필요해요',
        memberName: '가나다',
        paidCount: 1,
      },
    ]);
  });

  it('같은 때의 신청은 id 순으로 준다 (처리됨은 최근 id부터)', async () => {
    const first = addRequest();
    const second = addRequest();
    const decidedAt = new Date(2026, 10, 9);
    const third = addRequest({ status: 'REJECTED', decidedAt });
    const fourth = addRequest({ status: 'CANCELED', decidedAt });
    for (let i = 0; i < 2; i += 1) {
      expect(ids(await list('pending'))).toEqual([first, second]);
      expect(ids(await list('decided'))).toEqual([fourth, third]);
      fakeDb.state.leaveRequests.reverse();
    }
  });

  it('다른 클럽 회원의 신청은 나오지 않는다', async () => {
    fakeDb.addMember({ id: 50, name: '다른클럽', clubId: 2 });
    const mine = addRequest();
    addRequest({ clubMemberId: 50 });
    addRequest({ clubMemberId: 50, status: 'REJECTED' });
    const read = jest.spyOn(fakeDb.prisma.leaveRequest, 'findMany');
    expect(ids(await list('pending'))).toEqual([mine]);
    expect(ids(await list('decided'))).toEqual([]);
    // 다른 클럽의 신청은 읽지도 않는다
    const readRows = await Promise.all(read.mock.results.map((r) => r.value));
    expect(readRows.flat()).toHaveLength(1);
  });

  it('탈퇴한 회원의 신청과 이름 없는 회원도 나온다', async () => {
    fakeDb.addMember({ id: 2, name: '라마바', status: 'LEFT' });
    fakeDb.state.members.push({
      id: 3,
      clubId: CLUB_ID,
      userId: 1003,
      role: 'MEMBER',
      status: 'APPROVED',
      name: null,
    });
    addRequest({ clubMemberId: 2 });
    addRequest({ clubMemberId: 3 });
    const res = await list('pending');
    expect(
      res.body.data.requests.map(
        (r: { memberName: string | null }) => r.memberName
      )
    ).toEqual(['라마바', null]);
  });

  it('신청이 없으면 빈 목록이고 납부를 읽지 않는다', async () => {
    const read = jest.spyOn(fakeDb.prisma.membershipPayment, 'findMany');
    const res = await list('pending');
    expect(res.statusCode).toBe(200);
    expect(res.body.data).toEqual({ requests: [] });
    expect(read).not.toHaveBeenCalled();
  });

  it('신청이 여러 건이어도 납부는 한 번만 읽어 건마다 자기 기간의 것만 센다', async () => {
    fakeDb.addMember({ id: 2, name: '라마바' });
    fakeDb.addMember({ id: 3, name: '사아자' });
    const paid: [number, number, number][] = [
      // 회원 1: 2025.03 신청에 1건, 2026.12~2027.01 신청에 3건(같은 달 두 건), 그 밖은 안 센다
      [1, 2025, 2],
      [1, 2025, 3],
      [1, 2026, 3],
      [1, 2026, 11],
      [1, 2026, 12],
      [1, 2026, 12],
      [1, 2027, 1],
      [1, 2027, 2],
      // 회원 2: 2024.11~2025.02 신청에 2건
      [2, 2024, 11],
      [2, 2025, 2],
      [2, 2025, 3],
      // 회원 3: 신청한 달에 낸 것이 없다
      [3, 2026, 3],
    ];
    for (const [clubMemberId, year, month] of paid) {
      fakeDb.addPayment({ clubMemberId, year, month });
    }
    const range = (
      startYear: number,
      startMonth: number,
      endYear: number,
      endMonth: number
    ) => ({ startYear, startMonth, endYear, endMonth, status: 'REJECTED' });
    // 가장 이른 해와 가장 늦은 해의 신청을 목록의 처음·끝에 두지 않는다
    const oneMonth = addRequest(range(2025, 3, 2025, 3));
    const yearCrossing = addRequest({ status: 'REJECTED' });
    const other = addRequest({ clubMemberId: 2, ...range(2024, 11, 2025, 2) });
    const none = addRequest({ clubMemberId: 3, ...range(2025, 3, 2025, 3) });
    const read = jest.spyOn(fakeDb.prisma.membershipPayment, 'findMany');

    const res = await list('decided');

    expect(
      Object.fromEntries(
        res.body.data.requests.map((r: { id: number; paidCount: number }) => [
          r.id,
          r.paidCount,
        ])
      )
    ).toEqual({ [yearCrossing]: 3, [oneMonth]: 1, [other]: 2, [none]: 0 });
    expect(read).toHaveBeenCalledTimes(1);
    const { where } = read.mock.calls[0][0] as {
      where: { clubMemberId: { in: number[] }; year: unknown };
    };
    expect([...where.clubMemberId.in].sort()).toEqual([1, 2, 3]);
    expect(where.year).toEqual({ gte: 2024, lte: 2027 });
  });

  it('보기 값이 없거나 다르면 400', async () => {
    for (const status of [undefined, '', 'PENDING', 'all', 'toString']) {
      const res = await list(status);
      expect(res.statusCode).toBe(400);
      expect(res.body).toEqual({
        error: '보기 값을 확인해주세요',
        status: 400,
      });
    }
  });

  it('일반 회원, 회비 정산 권한이 있어도 승인 상태가 아닌 사람·다른 클럽 사람은 403', async () => {
    fakeDb.addMember({
      id: 2,
      name: '휴가임원',
      role: 'ADMIN',
      status: 'ON_LEAVE',
      permissions: ['MEMBERSHIP_FEE'],
    });
    fakeDb.addMember({
      id: 3,
      name: '탈퇴임원',
      role: 'ADMIN',
      status: 'LEFT',
      permissions: ['MEMBERSHIP_FEE'],
    });
    fakeDb.addMember({
      id: 4,
      name: '다른임원',
      role: 'ADMIN',
      clubId: 2,
      permissions: ['MEMBERSHIP_FEE'],
    });
    addRequest();
    for (const userId of [1001, 1002, 1003, 1004, 5555]) {
      mockUserId = userId;
      const res = await list('pending');
      expect(res.statusCode).toBe(403);
      expect(res.body).toEqual({ error: '권한이 없습니다', status: 403 });
    }
  });

  it('GET·POST 외는 405, 잘못된 클럽 ID는 400', async () => {
    const put = await call(indexHandler, { method: 'PUT' });
    expect(put.statusCode).toBe(405);
    const bad = await call(indexHandler, {
      query: { id: 'abc', status: 'pending' },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.body.error).toBe('클럽 ID가 필요합니다');
  });
});

describe('목록·승인·거절은 회비 정산 권한(MEMBERSHIP_FEE)으로 연다', () => {
  /** 관리자가 아닌 승인 회원 마바사(userId 1005)에게 회비 정산 권한을 준다 */
  const FEE_MANAGER_ID = 5;
  const addFeeManager = () => {
    fakeDb.addMember({
      id: FEE_MANAGER_ID,
      name: '마바사',
      permissions: ['MEMBERSHIP_FEE'],
    });
    mockUserId = 1005;
  };

  it('관리자가 아닌 권한자도 대기 목록을 본다', async () => {
    const id = addRequest();
    addFeeManager();
    const res = await list('pending');
    expect(res.statusCode).toBe(200);
    expect(res.body.data.requests.map((r: { id: number }) => r.id)).toEqual([
      id,
    ]);
  });

  it('관리자가 아닌 권한자가 승인하면 그 사람이 처리자로 남는다', async () => {
    const payment = fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });
    const id = addRequest();
    addFeeManager();
    const res = await approve(id);
    expect(res.statusCode).toBe(200);
    expect(request(id)).toMatchObject({
      status: 'APPROVED',
      decidedById: FEE_MANAGER_ID,
      memberLeaveId: fakeDb.state.leaves[0].id,
    });
    expect(monthOf(payment)).toEqual(ym(2027, 2));
    const decided = await list('decided');
    expect(decided.body.data.requests[0].decidedByName).toBe('마바사');
  });

  it('관리자가 아닌 권한자가 거절하면 그 사람이 처리자로 남는다', async () => {
    const id = addRequest();
    addFeeManager();
    const res = await reject(id, { reason: '증빙이 필요해요' });
    expect(res.statusCode).toBe(200);
    expect(request(id)).toMatchObject({
      status: 'REJECTED',
      rejectReason: '증빙이 필요해요',
      decidedById: FEE_MANAGER_ID,
    });
  });

  it('권한이 없는 승인 관리자는 목록·승인·거절 모두 403이고 아무것도 바뀌지 않는다', async () => {
    fakeDb.addPayment({ clubMemberId: 1, ...ym(2026, 12) });
    const id = addRequest();
    fakeDb.state.members[0].permissions = [];
    const before = snapshot();
    for (const res of [
      await list('pending'),
      await list('decided'),
      await approve(id),
      await reject(id, { reason: '사유' }),
    ]) {
      expect(res.statusCode).toBe(403);
      expect(res.body).toEqual({ error: '권한이 없습니다', status: 403 });
    }
    expect(snapshot()).toEqual(before);
  });

  it('다른 영역(레슨)만 있는 관리자도 403', async () => {
    const id = addRequest();
    fakeDb.state.members[0].permissions = ['LESSON', 'PERMISSION_ADMIN'];
    expect((await list('pending')).statusCode).toBe(403);
    expect((await approve(id)).statusCode).toBe(403);
    expect((await reject(id, { reason: '사유' })).statusCode).toBe(403);
    expect(request(id).status).toBe('PENDING');
  });
});
