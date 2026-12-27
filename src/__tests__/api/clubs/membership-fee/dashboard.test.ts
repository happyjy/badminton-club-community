import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import handler from '@/pages/api/clubs/[id]/membership-fee/dashboard';

import { buildRes, CLUB_ID, fakeDb } from './fakeFeeDb';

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

interface Member {
  id: number;
  name: string;
  type: string;
  couplePartnerName: string | null;
  payments: Record<number, boolean>;
  paidCount: number;
  totalMonths: number;
  firstObligationMonth: number;
  obligationMonths: number[];
  exemptMonths: number[];
  leaveMonths: number[];
  cells: Record<number, string>;
  shortfalls?: Record<number, number>;
  overpays?: Record<number, number>;
  feeObligationStartMonth: string | null;
  isLeft: boolean;
  leftMonth?: number;
  leftAtFormatted: string | null;
}

async function dashboard(year = 2026) {
  const res = buildRes();
  await handler(
    {
      method: 'GET',
      query: { id: String(CLUB_ID), year: String(year) },
    } as unknown as NextApiRequest,
    res as unknown as NextApiResponse
  );
  const body = res.body as {
    data: {
      members: Member[];
      summary: {
        totalMembers: number;
        exemptMembers: number;
        coupleGroups: number;
        monthlyStats: {
          month: number;
          paidCount: number;
          totalCount: number;
          amount: number;
        }[];
        yearTotal: number;
        manualPayments: { count: number; amount: number };
      };
      feeSettings: { regularAmount: number; coupleAmount: number };
      latestUpload: {
        pendingWork: {
          unconfirmed: number;
          unmatched: number;
          needsReview: number;
        };
      };
      pendingLeaveRequests: number;
    };
  };
  const member = (name: string) =>
    body.data.members.find((m) => m.name === name) as Member;
  return { statusCode: res.statusCode, data: body.data, member };
}

/**
 * 가나다: 3월부터 의무, 3·4·5월 납부, 7~8월 휴회
 * 나다라: 면제
 * 다라마 + 라마바: 부부, 다라마만 1월 납부
 * 마바사: 8월 탈퇴, 1~3월 납부
 */
beforeEach(() => {
  fakeDb.reset();
  // 테스트의 관리자 회원은 집계에서 헷갈리지 않게 면제로 둔다
  fakeDb.state.exemptions.push({ clubMemberId: 900, year: 2026 });

  fakeDb.addMember({
    id: 1,
    name: '가나다',
    feeObligationStartAt: new Date(2026, 2, 1),
  });
  fakeDb.addMember({ id: 2, name: '나다라' });
  fakeDb.addMember({ id: 3, name: '다라마' });
  fakeDb.addMember({ id: 4, name: '라마바' });
  fakeDb.addMember({
    id: 5,
    name: '마바사',
    status: 'LEFT',
    leftAt: new Date(2026, 7, 20),
  });
  fakeDb.addCouple(3, 4);
  fakeDb.state.exemptions.push({ clubMemberId: 2, year: 2026 });
  fakeDb.state.leaves.push({
    clubMemberId: 1,
    startYear: 2026,
    startMonth: 7,
    endYear: 2026,
    endMonth: 8,
    reason: '무릎 부상',
  });
  for (const month of [3, 4, 5]) {
    fakeDb.addPayment({ clubMemberId: 1, year: 2026, month });
  }
  fakeDb.addPayment({ clubMemberId: 3, year: 2026, month: 1, amount: 22500 });
  for (const month of [1, 2, 3]) {
    fakeDb.addPayment({ clubMemberId: 5, year: 2026, month });
  }
});

describe('GET /api/clubs/[id]/membership-fee/dashboard', () => {
  it('회원마다 의무월·휴회월·납부 여부를 본인 기준으로 계산한다', async () => {
    const { statusCode, member } = await dashboard();

    expect(statusCode).toBe(200);
    expect(member('가나다')).toMatchObject({
      type: 'regular',
      couplePartnerName: null,
      firstObligationMonth: 3,
      obligationMonths: [3, 4, 5, 6, 9, 10, 11, 12],
      leaveMonths: [7, 8],
      totalMonths: 8,
      paidCount: 3,
      feeObligationStartMonth: '2026.03',
      isLeft: false,
      leftAtFormatted: null,
    });
    expect(member('가나다').payments).toMatchObject({
      1: false,
      3: true,
      5: true,
      6: false,
      7: false,
    });
  });

  it('면제·부부·탈퇴 회원을 구분한다', async () => {
    const { member } = await dashboard();

    expect(member('나다라').type).toBe('exempt');
    expect(member('다라마')).toMatchObject({
      type: 'couple',
      couplePartnerName: '라마바',
      paidCount: 1,
      totalMonths: 12,
    });
    expect(member('라마바')).toMatchObject({
      type: 'couple',
      couplePartnerName: '다라마',
      paidCount: 0,
    });
    expect(member('마바사')).toMatchObject({
      isLeft: true,
      leftMonth: 8,
      leftAtFormatted: '2026.08',
      obligationMonths: [1, 2, 3, 4, 5, 6, 7, 8],
      paidCount: 3,
    });
  });

  it('월별 납부 인원·금액과 요약을 낸다', async () => {
    const { data } = await dashboard();

    expect(data.summary).toMatchObject({
      totalMembers: 6,
      exemptMembers: 2,
      coupleGroups: 1,
      yearTotal: 25000 * 6 + 22500,
    });
    // 3월: 가나다·다라마·라마바·마바사가 의무, 가나다·마바사가 납부
    expect(data.summary.monthlyStats[2]).toEqual({
      month: 3,
      paidCount: 2,
      totalCount: 4,
      amount: 50000,
    });
    // 7월: 가나다는 휴회라 의무 인원에서 빠진다
    expect(data.summary.monthlyStats[6]).toMatchObject({ totalCount: 3 });
    expect(data.feeSettings).toMatchObject({
      regularAmount: 25000,
      coupleAmount: 45000,
    });
  });

  it('연중에 면제가 된 회원은 면제 기간 앞의 달만 납부 현황과 월별 통계에 센다', async () => {
    fakeDb.addMember({ id: 6, name: '바사아' });
    fakeDb.state.exemptions.push({
      clubMemberId: 6,
      year: 2026,
      startMonth: 4,
      endMonth: 12,
    });
    for (let month = 1; month <= 12; month++) {
      fakeDb.addPayment({ clubMemberId: 6, year: 2026, month });
    }

    const { data, member } = await dashboard();

    expect(member('바사아')).toMatchObject({
      type: 'exempt',
      paidCount: 3,
      totalMonths: 3,
      exemptMonths: [4, 5, 6, 7, 8, 9, 10, 11, 12],
    });
    expect(data.summary.exemptMembers).toBe(3);
    // 3월은 의무라 인원에 든다 (가나다·마바사·바사아 납부)
    expect(data.summary.monthlyStats[2]).toMatchObject({
      paidCount: 3,
      totalCount: 5,
    });
    // 4월부터는 면제라 인원에 들지 않는다
    expect(data.summary.monthlyStats[3]).toMatchObject({
      paidCount: 1,
      totalCount: 4,
    });
  });

  it('회비 대상 아님 회원은 납부 현황·회원 수·면제 수에서 빠진다', async () => {
    fakeDb.addMember({ id: 6, name: '바코치', feeExcluded: true });
    fakeDb.state.exemptions.push({ clubMemberId: 6, year: 2026 });

    const { data } = await dashboard();

    expect(data.members.map((m) => m.name)).not.toContain('바코치');
    expect(data.summary).toMatchObject({ totalMembers: 6, exemptMembers: 2 });
  });

  it('직접 추가한 납부는 완납으로 세되 총 수입에는 넣지 않는다', async () => {
    fakeDb.addManualPayment({ clubMemberId: 1, year: 2026, month: 9 });

    const { data, member } = await dashboard();

    expect(member('가나다').payments[9]).toBe(true);
    expect(data.summary.monthlyStats[8].amount).toBe(0);
    expect(data.summary.yearTotal).toBe(25000 * 6 + 22500);
    expect(data.summary.manualPayments).toEqual({ count: 1, amount: 25000 });
  });

  it('직접 추가가 없으면 0건이다', async () => {
    const { data } = await dashboard();

    expect(data.summary.manualPayments).toEqual({ count: 0, amount: 0 });
  });

  it('회비 대상 아님 회원의 통장 입금은 총 수입에 남는다', async () => {
    fakeDb.addMember({ id: 6, name: '바코치', feeExcluded: true });
    fakeDb.addPayment({ clubMemberId: 6, year: 2026, month: 9 });

    const { data } = await dashboard();

    expect(data.summary.yearTotal).toBe(25000 * 7 + 22500);
  });

  it('회원을 이름순으로 돌려준다', async () => {
    const { data } = await dashboard();

    expect(data.members.map((m) => m.name)).toEqual([
      '가나다',
      '관리자',
      '나다라',
      '다라마',
      '라마바',
      '마바사',
    ]);
  });

  describe('처리하지 않은 초과', () => {
    it('처리하지 않은 초과는 그 입금이 들어간 마지막 달에 실린다', async () => {
      // 50000원을 5·6월로 확정 (초과 없음)
      const paid = fakeDb.addRecord({
        status: 'CONFIRMED',
        amount: 50000,
        memberIds: [1],
      });
      // 30000원을 5월로 확정 (5000원 초과)
      const over = fakeDb.addRecord({
        status: 'CONFIRMED',
        amount: 30000,
        nonFeeKind: 'OVERPAY',
        nonFeeAmount: 5000,
        memberIds: [3],
      });
      fakeDb.addPayment({
        clubMemberId: 1,
        year: 2026,
        month: 5,
        paymentRecordId: paid,
      });
      fakeDb.addPayment({
        clubMemberId: 1,
        year: 2026,
        month: 6,
        paymentRecordId: paid,
      });
      fakeDb.addPayment({
        clubMemberId: 3,
        year: 2026,
        month: 5,
        paymentRecordId: over,
      });
      const { member } = await dashboard();

      expect(member('다라마').overpays).toEqual({ 5: 5000 });
      expect(member('다라마').cells[5]).toBe('PAID');
      expect(member('가나다').overpays).toEqual({});
    });

    it('여러 달에 걸친 입금의 초과는 가장 늦은 달에 실린다', async () => {
      const rec = fakeDb.addRecord({
        status: 'CONFIRMED',
        amount: 55000,
        nonFeeKind: 'OVERPAY',
        nonFeeAmount: 5000,
        memberIds: [1],
      });
      for (const month of [5, 6]) {
        fakeDb.addPayment({
          clubMemberId: 1,
          year: 2026,
          month,
          paymentRecordId: rec,
        });
      }
      const { member } = await dashboard();

      expect(member('가나다').overpays).toEqual({ 6: 5000 });
    });

    it('여러 명이 매칭된 입금은 회원 수로 나눠 싣는다', async () => {
      const rec = fakeDb.addRecord({
        status: 'CONFIRMED',
        amount: 55000,
        nonFeeKind: 'OVERPAY',
        nonFeeAmount: 5001,
        memberIds: [3, 4],
      });
      for (const clubMemberId of [3, 4]) {
        fakeDb.addPayment({
          clubMemberId,
          year: 2026,
          month: 5,
          paymentRecordId: rec,
        });
      }
      const { member } = await dashboard();

      expect(member('다라마').overpays).toEqual({ 5: 2501 });
      expect(member('라마바').overpays).toEqual({ 5: 2500 });
    });

    it('마지막 달이 다른 해인 입금은 이 해 표에 싣지 않는다', async () => {
      const rec = fakeDb.addRecord({
        status: 'CONFIRMED',
        amount: 55000,
        nonFeeKind: 'OVERPAY',
        nonFeeAmount: 5000,
        memberIds: [1],
      });
      fakeDb.addPayment({
        clubMemberId: 1,
        year: 2026,
        month: 12,
        paymentRecordId: rec,
      });
      fakeDb.addPayment({
        clubMemberId: 1,
        year: 2027,
        month: 1,
        paymentRecordId: rec,
      });
      const { member } = await dashboard();

      expect(member('가나다').overpays).toEqual({});
    });

    it('확정이 아니거나 초과가 아닌 입금은 싣지 않는다', async () => {
      const joining = fakeDb.addRecord({
        status: 'CONFIRMED',
        nonFeeKind: 'JOINING_FEE',
        nonFeeAmount: 100000,
        memberIds: [1],
      });
      fakeDb.addPayment({
        clubMemberId: 1,
        year: 2026,
        month: 5,
        paymentRecordId: joining,
      });
      const { member } = await dashboard();

      expect(member('가나다').overpays).toEqual({});
    });
  });

  describe('덜 낸 달 (부족 칸)', () => {
    it('덜 낸 달은 부족 칸이고 남은 금액이 실리며, 월별 납부 인원에서 빠진다', async () => {
      fakeDb.addPayment({
        clubMemberId: 1,
        year: 2026,
        month: 9,
        amount: 20000,
      });
      const { data, member } = await dashboard();

      expect(member('가나다').cells[9]).toBe('PARTIAL');
      expect(member('가나다').shortfalls).toEqual({ 9: 5000 });
      expect(member('가나다').payments[9]).toBe(false);
      expect(data.summary.monthlyStats[8]).toMatchObject({ paidCount: 0 });
    });

    it('부부가 함께 덜 낸 입금은 두 사람 칸이 각각 부족이다', async () => {
      for (const clubMemberId of [3, 4]) {
        fakeDb.addPayment({
          clubMemberId,
          year: 2026,
          month: 5,
          amount: 20000,
        });
      }
      const { member } = await dashboard();

      expect(member('다라마').shortfalls).toEqual({ 5: 2500 });
      expect(member('라마바').shortfalls).toEqual({ 5: 2500 });
      expect(member('라마바').cells[5]).toBe('PARTIAL');
    });

    it('배우자가 휴회인 달은 일반 단가와 비교한다', async () => {
      fakeDb.addLeave(4, { year: 2026, month: 5 });
      fakeDb.addPayment({
        clubMemberId: 3,
        year: 2026,
        month: 5,
        amount: 22500,
      });
      const { member } = await dashboard();

      expect(member('다라마').shortfalls).toEqual({ 5: 2500 });
    });

    it('연납으로 낸 달은 금액과 상관없이 완납이다', async () => {
      fakeDb.addPayment({
        clubMemberId: 1,
        year: 2026,
        month: 9,
        amount: 22916,
        period: 'ANNUAL',
      });
      const { member } = await dashboard();

      expect(member('가나다').cells[9]).toBe('PAID');
      expect(member('가나다').shortfalls).toEqual({});
    });

    it('확정을 취소하면 칸이 다시 계산된다', async () => {
      fakeDb.addPayment({
        clubMemberId: 1,
        year: 2026,
        month: 9,
        amount: 20000,
      });
      const added = fakeDb.addPayment({
        clubMemberId: 1,
        year: 2026,
        month: 9,
        amount: 5000,
      });
      expect((await dashboard()).member('가나다').cells[9]).toBe('PAID');

      // 5000원 건의 확정을 취소하면 그 납부가 사라진다
      fakeDb.state.payments = fakeDb.state.payments.filter(
        (payment) => payment.id !== added
      );
      const after = (await dashboard()).member('가나다');

      expect(after.cells[9]).toBe('PARTIAL');
      expect(after.shortfalls).toEqual({ 9: 5000 });
    });
  });

  describe('남은 일 (latestUpload.pendingWork)', () => {
    it('열려 있는 회비 건을 미확정·미매칭·검토 필요로 센다', async () => {
      // 가나다(3~5월 납부): 한 달 치 — 바로 확정할 수 있다
      fakeDb.addRecord({ status: 'MATCHED', memberIds: [1], amount: 25000 });
      // 가나다: 한 달 단가에 못 미친다 — 매칭됐지만 검토가 필요하다
      fakeDb.addRecord({ status: 'MATCHED', memberIds: [1], amount: 20000 });
      // 회원을 못 찾은 회비
      fakeDb.addRecord({ status: 'PENDING', depositorName: '모르는이' });
      // 남은 일이 아닌 것: 확정된 건, 건너뛴 행사, 재무가 건너뛴 회비
      fakeDb.addRecord({ status: 'CONFIRMED', memberIds: [1] });
      fakeDb.addRecord({ status: 'SKIPPED', kind: 'EVENT', amount: 15000 });
      fakeDb.addRecord({ status: 'SKIPPED', memberIds: [1], amount: 20000 });

      const { data } = await dashboard();

      expect(data.latestUpload.pendingWork).toEqual({
        unconfirmed: 2,
        unmatched: 1,
        needsReview: 1,
      });
    });

    it('열려 있는 건이 없으면 모두 0이다', async () => {
      const { data } = await dashboard();

      expect(data.latestUpload.pendingWork).toEqual({
        unconfirmed: 0,
        unmatched: 0,
        needsReview: 0,
      });
    });

    it('보고 있는 해와 상관없이 클럽 전체를 센다', async () => {
      fakeDb.addRecord({ status: 'PENDING', depositorName: '모르는이' });

      const { data } = await dashboard(2025);

      expect(data.latestUpload.pendingWork.unmatched).toBe(1);
    });
  });

  describe('대기 중인 휴회 신청 (pendingLeaveRequests)', () => {
    const range = {
      startYear: 2026,
      startMonth: 10,
      endYear: 2026,
      endMonth: 12,
      reason: '출장',
    };

    it('신청이 없으면 0건이다', async () => {
      const { data } = await dashboard();

      expect(data.pendingLeaveRequests).toBe(0);
    });

    it('대기 중인 것만 그 클럽에서 센다', async () => {
      fakeDb.addLeaveRequest({ clubMemberId: 1, ...range });
      fakeDb.addLeaveRequest({ clubMemberId: 4, ...range });
      for (const status of ['APPROVED', 'REJECTED', 'CANCELED']) {
        fakeDb.addLeaveRequest({ clubMemberId: 3, ...range, status });
      }
      const count = jest.spyOn(fakeDb.prisma.leaveRequest, 'count');

      try {
        const { data } = await dashboard();

        expect(data.pendingLeaveRequests).toBe(2);
        // 메모리 DB는 관계 조건을 보지 않으므로 거는 조건을 직접 본다
        expect(count.mock.calls).toEqual([
          [{ where: { status: 'PENDING', clubMember: { clubId: CLUB_ID } } }],
        ]);
      } finally {
        count.mockRestore();
      }
    });

    it('대기 신청이 있어도 회원별 현황과 요약이 그대로다', async () => {
      const before = await dashboard();
      fakeDb.addLeaveRequest({ clubMemberId: 1, ...range });
      const after = await dashboard();

      expect(after.data.pendingLeaveRequests).toBe(1);
      expect(after.member('가나다').cells).toEqual(
        before.member('가나다').cells
      );
      expect(['FUTURE', 'UNPAID']).toContain(after.member('가나다').cells[12]);
      expect(after.data.members).toEqual(before.data.members);
      expect(after.data.summary).toEqual(before.data.summary);
      expect(after.data.latestUpload).toEqual(before.data.latestUpload);
    });
  });
});
