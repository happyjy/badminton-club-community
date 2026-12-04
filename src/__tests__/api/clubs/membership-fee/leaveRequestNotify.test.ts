import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { notifyLeaveRequested } from '@/lib/membership-fee/leaveRequestNotify';

import { CLUB_ID, fakeDb } from './fakeFeeDb';

import type { PrismaClient } from '@prisma/client';

const mockSend = jest.fn<(params: unknown) => Promise<void>>();
jest.mock('@/lib/email', () => ({
  sendLeaveRequestEmail: (params: unknown) => mockSend(params),
}));

const REQUESTER_ID = 501;

function notify() {
  return notifyLeaveRequested({
    prisma: fakeDb.prisma as unknown as PrismaClient,
    host: 'localhost:3000',
    clubId: CLUB_ID,
    requesterClubMemberId: REQUESTER_ID,
    memberName: '가나다',
    start: { year: 2026, month: 12 },
    end: { year: 2027, month: 1 },
    reason: '개인 사정',
    paidCount: 1,
  });
}

/** 회비 정산 권한이 있는 승인 회원. 관리자인지는 보지 않는다 */
function addFeeManager(
  id: number,
  email: string | null,
  extra: Record<string, unknown> = {}
) {
  fakeDb.addMember({
    id,
    name: `권한자${id}`,
    permissions: ['MEMBERSHIP_FEE'],
    user: { email },
    ...extra,
  });
}

describe('notifyLeaveRequested', () => {
  beforeEach(() => {
    fakeDb.reset();
    mockSend.mockReset();
    mockSend.mockResolvedValue(undefined);
    // 기본 관리자(900)는 회비 정산 권한이 있지만 메일이 없다
    fakeDb.addMember({ id: REQUESTER_ID, name: '가나다' });
  });

  it('회비 정산 권한자 메일을 정리해 한 번 보낸다', async () => {
    addFeeManager(601, 'a@example.com');
    addFeeManager(602, ' b@example.com ', { role: 'ADMIN' });
    addFeeManager(603, 'a@example.com');
    addFeeManager(604, '   ');
    addFeeManager(606, null);

    await notify();

    expect(mockSend).toHaveBeenCalledTimes(1);
    const sent = mockSend.mock.calls[0][0] as {
      recipients: string[];
      subject: string;
      html: string;
    };
    expect(sent.recipients).toEqual(['a@example.com', 'b@example.com']);
    expect(sent.subject).toBe('[테스트 클럽] 가나다님이 휴회를 신청했습니다');
    expect(sent.html).toContain('2026.12 ~ 2027.01');
    expect(sent.html).toContain('2개월');
    expect(sent.html).toContain(
      'http://localhost:3000/clubs/1/membership-fee/leave-requests'
    );
  });

  it('권한이 없는 관리자, 다른 영역만 있는 회원, 승인 상태가 아닌 권한자, 다른 클럽 권한자에게는 보내지 않는다', async () => {
    fakeDb.addMember({
      id: 610,
      name: '관리자',
      role: 'ADMIN',
      user: { email: 'admin@example.com' },
    });
    fakeDb.addMember({
      id: 611,
      name: '레슨 반장',
      permissions: ['LESSON', 'PERMISSION_ADMIN'],
      user: { email: 'lesson@example.com' },
    });
    addFeeManager(612, 'leave@example.com', { status: 'ON_LEAVE' });
    addFeeManager(613, 'left@example.com', { status: 'LEFT' });
    addFeeManager(614, 'pending@example.com', { status: 'PENDING' });
    addFeeManager(615, 'other@example.com', { clubId: 2 });
    addFeeManager(616, 'fee@example.com');

    await notify();

    const sent = mockSend.mock.calls[0][0] as { recipients: string[] };
    expect(sent.recipients).toEqual(['fee@example.com']);
  });

  it('신청자가 회비 정산 권한자면 그 사람 메일은 뺀다', async () => {
    fakeDb.state.members = fakeDb.state.members.filter(
      (m) => m.id !== REQUESTER_ID
    );
    addFeeManager(REQUESTER_ID, 'me@example.com');
    addFeeManager(601, 'a@example.com');

    await notify();

    const sent = mockSend.mock.calls[0][0] as { recipients: string[] };
    expect(sent.recipients).toEqual(['a@example.com']);
  });

  it('받는 사람이 없으면 보내지 않는다', async () => {
    fakeDb.addMember({
      id: 610,
      name: '관리자',
      role: 'ADMIN',
      user: { email: 'admin@example.com' },
    });

    await notify();

    expect(mockSend).not.toHaveBeenCalled();
  });

  it('보내기가 실패해도 던지지 않는다', async () => {
    addFeeManager(601, 'a@example.com');
    mockSend.mockRejectedValue(new Error('smtp 실패'));
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    await expect(notify()).resolves.toBeUndefined();

    expect(errorSpy).toHaveBeenCalledWith(
      'Error in notifyLeaveRequested:',
      expect.any(Error)
    );
    errorSpy.mockRestore();
  });
});
