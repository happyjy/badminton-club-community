import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

import cancelHandler from '@/pages/api/clubs/[id]/leave-requests/[requestId]/cancel';
import createHandler from '@/pages/api/clubs/[id]/leave-requests/index';
import myHandler from '@/pages/api/clubs/[id]/leave-requests/my';
import previewHandler from '@/pages/api/clubs/[id]/leave-requests/preview';

import { buildRes, CLUB_ID, fakeDb } from './fakeFeeDb';

import type { NextApiRequest, NextApiResponse } from 'next';

jest.mock('@/lib/prisma', () => ({
  prisma:
    jest.requireActual<typeof import('./fakeFeeDb')>('./fakeFeeDb').fakeDb
      .prisma,
}));

/** 요청한 사람. 기본은 회원 1(가나다, userId 1001) */
let mockUserId = 1001;
jest.mock('@/lib/session', () => ({
  withAuth:
    (inner: (req: unknown, res: unknown) => unknown) =>
    (req: Record<string, unknown>, res: unknown) => {
      req.user = { id: mockUserId };
      return inner(req, res);
    },
}));

const mockNotify = jest.fn<(args: Record<string, unknown>) => Promise<void>>();
jest.mock('@/lib/membership-fee/leaveRequestNotify', () => ({
  notifyLeaveRequested: (args: Record<string, unknown>) => mockNotify(args),
}));

type Res = {
  statusCode: number;
  body: { error?: string; message?: string; data?: any };
};
type Handler = (req: NextApiRequest, res: NextApiResponse) => unknown;

async function call(
  handler: unknown,
  req: {
    method?: string;
    query?: Record<string, string>;
    body?: unknown;
  }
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

const post = (body: unknown) => call(createHandler, { method: 'POST', body });

let errorSpy: ReturnType<typeof jest.spyOn>;

beforeEach(() => {
  fakeDb.reset();
  mockUserId = 1001;
  mockNotify.mockReset();
  mockNotify.mockResolvedValue(undefined);
  jest.useFakeTimers({ now: new Date('2026-11-20T03:00:00Z') });
  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  fakeDb.addMember({
    id: 1,
    name: '가나다',
    feeObligationStartAt: new Date(2026, 0, 1),
  });
});

afterEach(() => {
  errorSpy.mockRestore();
  jest.useRealTimers();
});

describe('휴회 신청 POST', () => {
  it('신청하면 대기 1건이 저장되고 회비 정산 권한자 알림을 보낸다', async () => {
    fakeDb.addPayment({ clubMemberId: 1, year: 2026, month: 12 });
    fakeDb.addPayment({ clubMemberId: 1, year: 2026, month: 11 });
    fakeDb.addPayment({ clubMemberId: 2, year: 2026, month: 12 });
    const res = await post({
      start: '2026-12',
      end: '2027-01',
      reason: '해외 출장',
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.message).toBe('휴회를 신청했습니다');
    expect(res.body.data.request).toMatchObject({
      startYear: 2026,
      startMonth: 12,
      endYear: 2027,
      endMonth: 1,
      months: 2,
      status: 'PENDING',
      reason: '해외 출장',
    });
    expect(fakeDb.state.leaveRequests).toHaveLength(1);
    expect(fakeDb.state.leaveRequests[0]).toMatchObject({
      clubMemberId: 1,
      status: 'PENDING',
    });
    expect(mockNotify).toHaveBeenCalledWith(
      expect.objectContaining({
        requesterClubMemberId: 1,
        memberName: '가나다',
        clubId: CLUB_ID,
        host: 'localhost:3000',
        paidCount: 1,
        start: { year: 2026, month: 12 },
        end: { year: 2027, month: 1 },
        reason: '해외 출장',
      })
    );
  });

  it('휴가중(ON_LEAVE) 회원도 신청할 수 있다', async () => {
    fakeDb.addMember({ id: 2, name: '라마바', status: 'ON_LEAVE' });
    mockUserId = 1002;
    const res = await post({ start: '2026-12', end: '2026-12', reason: '쉼' });
    expect(res.statusCode).toBe(200);
    expect(fakeDb.state.leaveRequests[0]).toMatchObject({ clubMemberId: 2 });
  });

  it('설정 행이 없으면 최대 2개월이다', async () => {
    const res = await post({
      start: '2026-12',
      end: '2027-02',
      reason: '출장',
    });
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('한 번에 최대 2개월까지 신청할 수 있습니다');
    expect(fakeDb.state.leaveRequests).toHaveLength(0);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it('클럽 설정의 최대 개월 수를 따른다', async () => {
    fakeDb.setCustomSettings({ clubId: 1, leaveRequestMaxMonths: 3 });
    const res = await post({
      start: '2026-12',
      end: '2027-02',
      reason: '출장',
    });
    expect(res.statusCode).toBe(200);
  });

  it('대기 신청과 겹치는 두 번째 신청은 400', async () => {
    expect(
      (await post({ start: '2026-12', end: '2027-01', reason: '출장' }))
        .statusCode
    ).toBe(200);
    const res = await post({
      start: '2027-01',
      end: '2027-01',
      reason: '또',
    });
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('이미 휴회 중이거나 신청한 달과 겹칩니다');
    expect(fakeDb.state.leaveRequests).toHaveLength(1);
  });

  it('입력 검증', async () => {
    const empty = await post({
      start: '2026-12',
      end: '2026-12',
      reason: '  ',
    });
    expect(empty.statusCode).toBe(400);
    expect(empty.body.error).toBe('사유를 입력해주세요');

    const long = await post({
      start: '2026-12',
      end: '2026-12',
      reason: '가'.repeat(51),
    });
    expect(long.statusCode).toBe(400);
    expect(long.body.error).toBe('사유는 50자까지 쓸 수 있습니다');

    const badMonth = await post({
      start: '2026-13',
      end: '2026-12',
      reason: '출장',
    });
    expect(badMonth.statusCode).toBe(400);
    expect(badMonth.body.error).toBe('연월을 확인해주세요');

    const missing = await post({ end: '2026-12', reason: '출장' });
    expect(missing.body.error).toBe('시작 연월을 골라주세요');

    const notString = await post({
      start: 202612,
      end: '2026-12',
      reason: 'a',
    });
    expect(notString.body.error).toBe('연월을 확인해주세요');

    const noBody = await post(undefined);
    expect(noBody.statusCode).toBe(400);
    expect(fakeDb.state.leaveRequests).toHaveLength(0);
  });

  it('알림이 실패해도 신청은 저장되고 200', async () => {
    mockNotify.mockRejectedValue(new Error('메일 서버 오류'));
    const res = await post({
      start: '2026-12',
      end: '2026-12',
      reason: '출장',
    });
    expect(res.statusCode).toBe(200);
    expect(fakeDb.state.leaveRequests).toHaveLength(1);
    expect(errorSpy).toHaveBeenCalled();
  });

  it('탈퇴·대기 회원과 클럽 밖 사용자는 403', async () => {
    fakeDb.addMember({ id: 2, name: '라마바', status: 'LEFT' });
    fakeDb.addMember({ id: 3, name: '사아자', status: 'PENDING' });
    for (const userId of [1002, 1003, 5555]) {
      mockUserId = userId;
      const res = await post({
        start: '2026-12',
        end: '2026-12',
        reason: '출장',
      });
      expect(res.statusCode).toBe(403);
    }
    expect(fakeDb.state.leaveRequests).toHaveLength(0);
  });

  it('GET·POST 외 메서드는 405, 잘못된 클럽 ID는 400', async () => {
    const put = await call(createHandler, { method: 'PUT' });
    expect(put.statusCode).toBe(405);
    expect(put.body.error).toBe('허용되지 않는 메소드입니다');
    const bad = await call(createHandler, {
      method: 'POST',
      query: { id: 'abc' },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.body.error).toBe('클럽 ID가 필요합니다');
  });
});

describe('휴회 신청 POST — 겹침 검사는 내 자료만 본다', () => {
  const range = {
    startYear: 2026,
    startMonth: 12,
    endYear: 2026,
    endMonth: 12,
    reason: '출장',
  };
  const request = { start: '2026-12', end: '2026-12', reason: '출장' };

  it('다른 회원의 휴회·대기 신청과는 겹쳐도 막히지 않는다', async () => {
    fakeDb.addMember({ id: 2, name: '라마바' });
    fakeDb.addLeave(2, { year: 2026, month: 12 });
    fakeDb.addLeaveRequest({ clubMemberId: 2, ...range });
    const res = await post(request);
    expect(res.statusCode).toBe(200);
  });

  it('내 휴회와 겹치면 막힌다', async () => {
    fakeDb.addLeave(1, { year: 2026, month: 12 });
    const res = await post(request);
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('이미 휴회 중이거나 신청한 달과 겹칩니다');
  });

  it('내 거절·취소·승인된 신청은 겹침으로 세지 않는다', async () => {
    for (const status of ['REJECTED', 'CANCELED', 'APPROVED']) {
      fakeDb.addLeaveRequest({ clubMemberId: 1, ...range, status });
    }
    const res = await post(request);
    expect(res.statusCode).toBe(200);
  });
});

/** 5.2의 기간 규칙 중 순수 함수 밖에서 회원 자료(회비 대상 여부·회비 시작일)를 읽어 넘기는 세 가지 */
const memberRuleCases: {
  name: string;
  setup: () => void;
  start: string;
  end: string;
  error: string;
}[] = [
  {
    name: '회비 대상이 아닌 회원',
    setup: () => {
      fakeDb.state.members.find((m) => m.id === 1)!.feeExcluded = true;
    },
    start: '2026-12',
    end: '2026-12',
    error: '회비 대상이 아닌 회원입니다',
  },
  {
    name: '회비를 내기 시작한 달보다 앞선 시작 달',
    setup: () => undefined,
    start: '2025-12',
    end: '2025-12',
    error: '회비를 내기 시작한 달보다 앞선 달은 신청할 수 없습니다',
  },
  {
    name: '끝나는 달이 시작하는 달보다 빠른 기간',
    setup: () => undefined,
    start: '2027-01',
    end: '2026-12',
    error: '끝나는 달이 시작하는 달보다 빠릅니다',
  },
];

describe('휴회 신청 POST — 기간 규칙을 API에서 확인', () => {
  it.each(memberRuleCases)('$name은 400', async (c) => {
    c.setup();
    const res = await post({ start: c.start, end: c.end, reason: '출장' });
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe(c.error);
    expect(fakeDb.state.leaveRequests).toHaveLength(0);
    expect(mockNotify).not.toHaveBeenCalled();
  });
});

describe('휴회 신청 POST — 회원 행 잠금', () => {
  it('규칙을 읽기 전에 내 ClubMember 행을 FOR UPDATE로 잠근다', async () => {
    const lock = jest.spyOn(fakeDb.prisma, '$queryRaw');
    const readLeaves = jest.spyOn(fakeDb.prisma.memberLeave, 'findMany');
    const readRequests = jest.spyOn(fakeDb.prisma.leaveRequest, 'findMany');
    try {
      const res = await post({
        start: '2026-12',
        end: '2026-12',
        reason: '출장',
      });
      expect(res.statusCode).toBe(200);
      expect(lock).toHaveBeenCalledTimes(1);
      const [strings, ...values] = lock.mock.calls[0] as unknown as [
        string[],
        ...unknown[],
      ];
      expect(strings.join('?')).toContain('FOR UPDATE');
      expect(values).toEqual([1]);
      const lockOrder = lock.mock.invocationCallOrder[0];
      expect(readLeaves.mock.invocationCallOrder[0]).toBeGreaterThan(lockOrder);
      expect(readRequests.mock.invocationCallOrder[0]).toBeGreaterThan(
        lockOrder
      );
    } finally {
      lock.mockRestore();
      readLeaves.mockRestore();
      readRequests.mockRestore();
    }
  });

  it('스키마에서 거절된 신청은 잠그지 않는다', async () => {
    const lock = jest.spyOn(fakeDb.prisma, '$queryRaw');
    try {
      const res = await post({ start: '2026-12', end: '2026-12', reason: '' });
      expect(res.statusCode).toBe(400);
      expect(lock).not.toHaveBeenCalled();
    } finally {
      lock.mockRestore();
    }
  });
});

describe('휴회 신청 미리보기 GET', () => {
  const preview = (query: Record<string, string>) =>
    call(previewHandler, { query });

  it('개월 수와 기간 안 납부 수를 돌려주고 저장하지 않는다', async () => {
    fakeDb.addPayment({ clubMemberId: 1, year: 2026, month: 11 });
    fakeDb.addPayment({ clubMemberId: 1, year: 2026, month: 12 });
    fakeDb.addPayment({ clubMemberId: 1, year: 2027, month: 1 });
    fakeDb.addPayment({ clubMemberId: 1, year: 2027, month: 2 });
    const res = await preview({ start: '2026-12', end: '2027-01' });
    expect(res.statusCode).toBe(200);
    expect(res.body.data).toEqual({ months: 2, paidCount: 2, error: null });
    expect(fakeDb.state.leaveRequests).toHaveLength(0);
  });

  it('규칙 위반도 200이고 error에 사유가 있다', async () => {
    const res = await preview({ start: '2026-12', end: '2027-02' });
    expect(res.statusCode).toBe(200);
    expect(res.body.data.months).toBe(3);
    expect(res.body.data.error).toBe(
      '한 번에 최대 2개월까지 신청할 수 있습니다'
    );
  });

  it.each(memberRuleCases)('$name는 200이고 error에 사유가 있다', async (c) => {
    c.setup();
    const res = await preview({ start: c.start, end: c.end });
    expect(res.statusCode).toBe(200);
    expect(res.body.data.error).toBe(c.error);
  });

  it('내 휴회와 겹치면 error에 사유가 있다', async () => {
    fakeDb.addLeave(1, { year: 2026, month: 12 });
    const res = await preview({ start: '2026-12', end: '2026-12' });
    expect(res.statusCode).toBe(200);
    expect(res.body.data.error).toBe('이미 휴회 중이거나 신청한 달과 겹칩니다');
  });

  it('연월 형식 오류는 400', async () => {
    const res = await preview({ start: '2026-13', end: '2027-01' });
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('연월을 확인해주세요');
    expect((await preview({ start: '2026-12' })).statusCode).toBe(400);
  });

  it('회원이 아니면 403, GET 외는 405', async () => {
    mockUserId = 5555;
    expect(
      (await preview({ start: '2026-12', end: '2026-12' })).statusCode
    ).toBe(403);
    expect((await call(previewHandler, { method: 'POST' })).statusCode).toBe(
      405
    );
  });
});

describe('내 휴회 신청 목록 GET my', () => {
  const base = { clubMemberId: 1, reason: '출장' };
  const range = {
    startYear: 2026,
    startMonth: 12,
    endYear: 2026,
    endMonth: 12,
  };

  it('내 대기와 거절만, 대기 먼저(신청일 순) 그다음 거절(처리일 최근 순)', async () => {
    fakeDb.addMember({ id: 2, name: '라마바' });
    fakeDb.addLeaveRequest({
      ...base,
      ...range,
      createdAt: new Date(2026, 10, 5),
    });
    fakeDb.addLeaveRequest({
      ...base,
      ...range,
      createdAt: new Date(2026, 10, 2),
    });
    fakeDb.addLeaveRequest({
      ...base,
      ...range,
      status: 'REJECTED',
      decidedAt: new Date(2026, 10, 3),
      rejectReason: '이유 1',
    });
    fakeDb.addLeaveRequest({
      ...base,
      ...range,
      status: 'REJECTED',
      decidedAt: new Date(2026, 10, 9),
      rejectReason: '이유 2',
    });
    fakeDb.addLeaveRequest({ ...base, ...range, status: 'APPROVED' });
    fakeDb.addLeaveRequest({ ...base, ...range, status: 'CANCELED' });
    fakeDb.addLeaveRequest({ ...base, ...range, clubMemberId: 2 });

    const res = await call(myHandler, {});
    expect(res.statusCode).toBe(200);
    expect(res.body.data.maxMonths).toBe(2);
    const items = res.body.data.requests;
    expect(items.map((r: { status: string }) => r.status)).toEqual([
      'PENDING',
      'PENDING',
      'REJECTED',
      'REJECTED',
    ]);
    expect(items[0].createdAt < items[1].createdAt).toBe(true);
    expect(items[2].rejectReason).toBe('이유 2');
    expect(items[3].rejectReason).toBe('이유 1');
  });

  it('클럽 설정의 maxMonths를 돌려준다', async () => {
    fakeDb.setCustomSettings({ clubId: 1, leaveRequestMaxMonths: 4 });
    const res = await call(myHandler, {});
    expect(res.body.data).toEqual({ requests: [], maxMonths: 4 });
  });

  it('회원이 아니면 403, GET 외는 405', async () => {
    mockUserId = 5555;
    expect((await call(myHandler, {})).statusCode).toBe(403);
    expect((await call(myHandler, { method: 'POST' })).statusCode).toBe(405);
  });
});

describe('휴회 신청 취소 POST', () => {
  const cancel = (requestId: string) =>
    call(cancelHandler, { method: 'POST', query: { requestId } });
  const range = {
    startYear: 2026,
    startMonth: 12,
    endYear: 2026,
    endMonth: 12,
    reason: '출장',
  };

  it('내 대기 신청을 취소한다', async () => {
    const id = fakeDb.addLeaveRequest({ clubMemberId: 1, ...range });
    const res = await cancel(String(id));
    expect(res.statusCode).toBe(200);
    expect(res.body.message).toBe('휴회 신청을 취소했습니다');
    expect(fakeDb.state.leaveRequests[0]).toMatchObject({
      status: 'CANCELED',
    });
    expect(fakeDb.state.leaveRequests[0].decidedAt).toBeInstanceOf(Date);
  });

  it('이미 처리된 신청은 400', async () => {
    const id = fakeDb.addLeaveRequest({
      clubMemberId: 1,
      ...range,
      status: 'APPROVED',
    });
    const res = await cancel(String(id));
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('이미 처리된 신청입니다');
    expect(fakeDb.state.leaveRequests[0].status).toBe('APPROVED');
  });

  it('남의 신청이나 없는 id는 404', async () => {
    fakeDb.addMember({ id: 2, name: '라마바' });
    const id = fakeDb.addLeaveRequest({ clubMemberId: 2, ...range });
    for (const requestId of [String(id), '999', 'abc', '0']) {
      const res = await cancel(requestId);
      expect(res.statusCode).toBe(404);
      expect(res.body.error).toBe('신청을 찾을 수 없습니다');
    }
    expect(fakeDb.state.leaveRequests[0].status).toBe('PENDING');
  });

  it('회원이 아니면 403, POST 외는 405', async () => {
    const id = fakeDb.addLeaveRequest({ clubMemberId: 1, ...range });
    mockUserId = 5555;
    expect((await cancel(String(id))).statusCode).toBe(403);
    expect(
      (await call(cancelHandler, { query: { requestId: '1' } })).statusCode
    ).toBe(405);
  });
});

describe('회원 상태 검사 — 목록·미리보기·취소도 탈퇴·대기 회원은 403', () => {
  it.each([
    ['my', () => call(myHandler, {})],
    [
      'preview',
      () =>
        call(previewHandler, { query: { start: '2026-12', end: '2026-12' } }),
    ],
    [
      'cancel',
      () => call(cancelHandler, { method: 'POST', query: { requestId: '1' } }),
    ],
  ])('%s', async (_name, run) => {
    fakeDb.addMember({ id: 2, name: '라마바', status: 'LEFT' });
    fakeDb.addMember({ id: 3, name: '사아자', status: 'PENDING' });
    for (const userId of [1002, 1003]) {
      mockUserId = userId;
      expect((await run()).statusCode).toBe(403);
    }
  });
});

describe('회원 쪽 API는 회비 정산 권한과 관계없다', () => {
  it('권한이 없는 일반 회원도 미리보기·신청·내 목록·취소를 쓴다', async () => {
    expect(fakeDb.state.members.find((m) => m.id === 1)).toMatchObject({
      role: 'MEMBER',
      status: 'APPROVED',
      permissions: [],
    });
    const preview = await call(previewHandler, {
      query: { start: '2026-12', end: '2026-12' },
    });
    expect(preview.statusCode).toBe(200);
    const created = await post({
      start: '2026-12',
      end: '2026-12',
      reason: '출장',
    });
    expect(created.statusCode).toBe(200);
    const my = await call(myHandler, {});
    expect(my.statusCode).toBe(200);
    expect(my.body.data.requests).toHaveLength(1);
    const canceled = await call(cancelHandler, {
      method: 'POST',
      query: { requestId: String(created.body.data.request.id) },
    });
    expect(canceled.statusCode).toBe(200);
    expect(fakeDb.state.leaveRequests[0].status).toBe('CANCELED');
  });
});
