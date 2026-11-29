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

function addOfficer(id: number, email: string | null, role = 'ADMIN') {
  fakeDb.addMember({ id, name: `임원${id}`, role, user: { email } });
}

describe('notifyLeaveRequested', () => {
  beforeEach(() => {
    fakeDb.reset();
    mockSend.mockReset();
    mockSend.mockResolvedValue(undefined);
    // 기본 관리자(900)는 메일이 없는 임원이다
    fakeDb.addMember({ id: REQUESTER_ID, name: '가나다' });
  });

  it('임원 메일을 정리해 한 번 보낸다', async () => {
    addOfficer(601, 'a@example.com');
    addOfficer(602, ' b@example.com ');
    addOfficer(603, 'a@example.com');
    addOfficer(604, '   ');
    addOfficer(605, 'member@example.com', 'MEMBER');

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

  it('신청자가 임원이면 그 사람 메일은 뺀다', async () => {
    fakeDb.state.members = fakeDb.state.members.filter(
      (m) => m.id !== REQUESTER_ID
    );
    addOfficer(REQUESTER_ID, 'me@example.com');
    addOfficer(601, 'a@example.com');

    await notify();

    const sent = mockSend.mock.calls[0][0] as { recipients: string[] };
    expect(sent.recipients).toEqual(['a@example.com']);
  });

  it('받는 사람이 없으면 보내지 않는다', async () => {
    await notify();

    expect(mockSend).not.toHaveBeenCalled();
  });

  it('보내기가 실패해도 던지지 않는다', async () => {
    addOfficer(601, 'a@example.com');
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
