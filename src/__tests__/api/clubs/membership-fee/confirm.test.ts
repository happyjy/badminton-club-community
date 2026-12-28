import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import {
  applyPlan,
  loadPlannerContext,
  planRecord,
  type RecordPlan,
} from '@/lib/membership-fee/confirmPlanner';
import confirmHandler from '@/pages/api/clubs/[id]/membership-fee/records/[recordId]/confirm';
import unconfirmHandler from '@/pages/api/clubs/[id]/membership-fee/records/[recordId]/unconfirm';
import bulkConfirmHandler from '@/pages/api/clubs/[id]/membership-fee/records/bulk-confirm';
import bulkUnconfirmHandler from '@/pages/api/clubs/[id]/membership-fee/records/bulk-unconfirm';

import { ADMIN_MEMBER_ID, buildRes, CLUB_ID, fakeDb } from './fakeFeeDb';

import type { Prisma, PrismaClient } from '@prisma/client';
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

type Handler = (req: NextApiRequest, res: NextApiResponse) => unknown;
interface BulkBody {
  results: {
    success: string[];
    failed: { recordId: string; reason: string }[];
  };
  summary: {
    total: number;
    processed: number;
    success: number;
    failed: number;
  };
}

async function call(
  handler: Handler,
  query: Record<string, string>,
  body?: unknown
) {
  const res = buildRes();
  await handler(
    {
      method: 'POST',
      query: { id: String(CLUB_ID), ...query },
      body,
    } as unknown as NextApiRequest,
    res as unknown as NextApiResponse
  );
  return res as {
    statusCode: number;
    body: { error?: string; data: unknown };
  };
}

const bulkConfirm = async (
  recordIds: string[],
  selections?: { year: number; months: number[] }[]
) => {
  const res = await call(
    bulkConfirmHandler,
    {},
    { recordIds, year: 2026, selections }
  );
  return { ...res, data: res.body.data as BulkBody };
};

const confirm = (recordId: string, body: unknown) =>
  call(confirmHandler, { recordId }, body);

const paymentsOf = (clubMemberId: number) =>
  fakeDb.state.payments
    .filter(
      (p) => p.clubMemberId === clubMemberId && p.paymentRecordId !== 'rec-seed'
    )
    .map((p) => ({
      year: p.year,
      month: p.month,
      amount: p.amount,
      period: p.period,
    }));

const failure = (data: BulkBody, recordId: string) =>
  data.results.failed.find((f) => f.recordId === recordId)?.reason;

/** 그 회원·달의 납부 금액 (먼저 넣어 둔 납부 포함, 넣은 순서) */
const amountsIn = (clubMemberId: number, year: number, month: number) =>
  fakeDb.state.payments
    .filter(
      (p) =>
        p.clubMemberId === clubMemberId && p.year === year && p.month === month
    )
    .map((p) => p.amount);

/**
 * 일반 월 단가를 그 해에 더한다 (가짜 DB의 기본 단가는 2026년뿐이다).
 * 기본 단가 배열은 테스트끼리 함께 쓰므로 고치지 않고 새 배열로 바꾼다.
 */
const addRegularMonthlyRate = (year: number, amount: number) => {
  const regular = fakeDb.state.feeTypes.find(
    (type) => type.name === '일반'
  ) as { rates: unknown[] };
  regular.rates = [...regular.rates, { year, period: 'MONTHLY', amount }];
};

/**
 * 1 가나다·2 마바사: 2026년 1~4월 납부한 일반 회원
 * 3 아자차 + 4 카타파: 부부, 1~4월 납부
 */
beforeEach(() => {
  fakeDb.reset();
  fakeDb.addMember({ id: 1, name: '가나다' });
  fakeDb.addMember({ id: 2, name: '마바사' });
  fakeDb.addMember({ id: 3, name: '아자차' });
  fakeDb.addMember({ id: 4, name: '카타파' });
  fakeDb.addCouple(3, 4);
  for (const clubMemberId of [1, 2, 3, 4]) {
    for (const month of [1, 2, 3, 4]) {
      fakeDb.addPayment({ clubMemberId, year: 2026, month });
    }
  }
});

const matched = (
  over: Record<string, unknown> & { memberIds?: number[] } = {}
) => fakeDb.addRecord({ status: 'MATCHED', memberIds: [1], ...over });

describe('POST records/bulk-confirm — 자동 배정', () => {
  it('검토할 것이 없는 매칭 건을 밀린 달부터 확정한다', async () => {
    const a = matched({ memberIds: [1] });
    const b = matched({ memberIds: [2], depositorName: '마바사' });

    const { statusCode, data } = await bulkConfirm([a, b]);

    expect(statusCode).toBe(200);
    expect(data.results.success).toEqual([a, b]);
    expect(data.summary).toEqual({
      total: 2,
      processed: 2,
      success: 2,
      failed: 0,
    });
    expect(paymentsOf(1)).toEqual([
      { year: 2026, month: 5, amount: 25000, period: 'MONTHLY' },
    ]);
    expect(fakeDb.record(a)).toMatchObject({
      status: 'CONFIRMED',
      errorReason: null,
    });
    expect(
      fakeDb.state.payments.find((p) => p.paymentRecordId === a)
    ).toMatchObject({ confirmedById: ADMIN_MEMBER_ID });
  });

  it('부부 두 명에게 세대 단가를 반씩 확정한다', async () => {
    const id = matched({ memberIds: [3, 4], amount: 45000 });

    await bulkConfirm([id]);

    expect(paymentsOf(3)).toEqual([
      { year: 2026, month: 5, amount: 22500, period: 'MONTHLY' },
    ]);
    expect(paymentsOf(4)).toEqual([
      { year: 2026, month: 5, amount: 22500, period: 'MONTHLY' },
    ]);
  });

  it('연납은 12개월로 확정하고, 12로 나누어떨어지지 않는 금액은 첫 달에 더한다', async () => {
    const id = matched({ amount: 275000 });

    await bulkConfirm([id]);

    const payments = paymentsOf(1);
    expect(payments).toHaveLength(12);
    expect(payments[0]).toEqual({
      year: 2026,
      month: 5,
      amount: 22924,
      period: 'ANNUAL',
    });
    expect(payments[11]).toEqual({
      year: 2027,
      month: 4,
      amount: 22916,
      period: 'ANNUAL',
    });
    expect(payments.reduce((sum, p) => sum + (p.amount as number), 0)).toBe(
      275000
    );
  });

  it('회비가 아닌 금액을 뗀 나머지로 확정한다', async () => {
    const id = matched({
      amount: 125000,
      nonFeeAmount: 100000,
      nonFeeKind: 'JOINING_FEE',
    });

    await bulkConfirm([id]);

    expect(paymentsOf(1)).toEqual([
      { year: 2026, month: 5, amount: 25000, period: 'MONTHLY' },
    ]);
  });

  it('한 회원의 입금이 여러 건이면 거래일이 이른 건부터 달을 차례로 준다', async () => {
    const late = matched({ transactionDate: new Date(2026, 4, 20) });
    const early = matched({ transactionDate: new Date(2026, 4, 3) });

    await bulkConfirm([late, early]);

    const monthOf = (recordId: string) =>
      fakeDb.state.payments.find((p) => p.paymentRecordId === recordId)?.month;
    expect(monthOf(early)).toBe(5);
    expect(monthOf(late)).toBe(6);
  });

  it('저장된 사유가 아니라 지금의 데이터로 판정한다', async () => {
    // 업로드 때는 부족이었지만 그 뒤 회비가 아닌 금액을 떼어 단가에 맞게 된 건
    const id = matched({
      amount: 49500,
      nonFeeAmount: 24500,
      nonFeeKind: 'OTHER',
      errorReason: '초과 입금 24,500원',
    });

    const { data } = await bulkConfirm([id]);

    expect(data.results.success).toEqual([id]);
  });

  describe('확정하지 않는 건', () => {
    it('입금 부족은 검토 사유와 함께 실패로 돌려준다', async () => {
      const id = matched({ amount: 20000 });

      const { data } = await bulkConfirm([id]);

      expect(failure(data, id)).toContain('입금 부족');
      expect(paymentsOf(1)).toEqual([]);
      expect(fakeDb.record(id).status).toBe('MATCHED');
    });

    it('회원 확인이 필요한 자동 매칭은 확정하지 않는다', async () => {
      const id = matched({ needsReview: true });

      const { data } = await bulkConfirm([id]);

      expect(failure(data, id)).toContain('회원을 확인');
    });

    it.each([
      [
        '회비가 아닌 입금',
        { kind: 'EVENT', status: 'MATCHED' },
        '회비가 아닌 입금입니다',
      ],
      [
        '이미 확정된 건',
        { status: 'CONFIRMED' },
        '이미 확정된 입금 내역입니다',
      ],
      ['대기 중인 건', { status: 'PENDING' }, '매칭 상태가 아닙니다'],
      ['매칭 회원이 없는 건', { memberIds: [] }, '매칭된 회원이 없습니다'],
    ])('%s', async (_label, over, reason) => {
      const id = matched(over);

      const { data } = await bulkConfirm([id]);

      expect(failure(data, id)).toBe(reason);
      expect(paymentsOf(1)).toEqual([]);
    });

    it('저장해 둔 검토 사유가 있으면 그 사유로 거부한다', async () => {
      const reason = '같은 이름의 회원이 2명 있습니다 — 회원을 확인해주세요';
      const id = matched({ needsReview: true, reviewReason: reason });

      const { data } = await bulkConfirm([id]);

      expect(failure(data, id)).toBe(reason);
    });

    it('없는 입금 내역은 실패로 돌려준다', async () => {
      const { data } = await bulkConfirm(['nope']);

      expect(failure(data, 'nope')).toBe('입금 내역을 찾을 수 없습니다');
      expect(data.summary).toMatchObject({ total: 1, processed: 0, failed: 1 });
    });

    it('판정한 뒤 다른 요청이 먼저 확정했으면 납부를 만들지 않는다', async () => {
      const id = matched();
      const realTransaction = fakeDb.prisma.$transaction;
      const spy = jest
        .spyOn(fakeDb.prisma, '$transaction')
        .mockImplementation(async (run) => {
          // 트랜잭션이 시작되기 직전에 다른 요청이 확정을 끝냈다
          fakeDb.record(id).status = 'CONFIRMED';
          return realTransaction(run);
        });

      const { data } = await bulkConfirm([id]);
      spy.mockRestore();

      expect(failure(data, id)).toBe('이미 처리된 입금 내역입니다');
      expect(paymentsOf(1)).toEqual([]);
    });
  });
});

describe('POST records/bulk-confirm — 부족분 채우기', () => {
  const shortMay = (clubMemberId = 1) =>
    fakeDb.addPayment({ clubMemberId, year: 2026, month: 5, amount: 20000 });

  it('덜 낸 달의 남은 금액과 같은 입금을 그 달에 확정한다', async () => {
    shortMay();
    const id = matched({ amount: 5000 });

    const { data } = await bulkConfirm([id]);

    expect(data.results.success).toEqual([id]);
    expect(amountsIn(1, 2026, 5)).toEqual([20000, 5000]);
    expect(fakeDb.record(id).status).toBe('CONFIRMED');
  });

  it('남은 금액 + 단가 × k인 입금을 부족한 달과 다음 달에 확정한다', async () => {
    shortMay();
    const id = matched({ amount: 30000 });

    const { data } = await bulkConfirm([id]);

    expect(data.results.success).toEqual([id]);
    expect(amountsIn(1, 2026, 5)).toEqual([20000, 5000]);
    expect(amountsIn(1, 2026, 6)).toEqual([25000]);
  });

  it('부부 회원이 덜 낸 달의 남은 자리와 같은 입금은 그 달을 한도까지 채운다', async () => {
    // 3 아자차(배우자 4 카타파도 의무)의 12월: 20,000원을 냈고 부부 몫으로 2,500원, 한도로 5,000원이 남았다
    fakeDb.addPayment({
      clubMemberId: 3,
      year: 2026,
      month: 12,
      amount: 20000,
    });
    const id = matched({
      memberIds: [3],
      amount: 5000,
      transactionDate: new Date(2026, 11, 20, 10),
    });

    const { data } = await bulkConfirm([id]);

    expect(data.results.success).toEqual([id]);
    expect(amountsIn(3, 2026, 12)).toEqual([20000, 5000]);
    expect(fakeDb.record(id)).toMatchObject({
      status: 'CONFIRMED',
      nonFeeAmount: 0,
      nonFeeKind: null,
    });
  });

  it('부족 안내만 붙은 평소 입금은 확정한다', async () => {
    shortMay();
    const id = matched({ amount: 25000 });

    const { data } = await bulkConfirm([id]);

    expect(data.results.success).toEqual([id]);
    expect(amountsIn(1, 2026, 5)).toEqual([20000]);
    expect(amountsIn(1, 2026, 6)).toEqual([25000]);
  });

  it('단건 확정이 남긴 부족을 일괄 확정이 채운다', async () => {
    const first = matched({ amount: 20000 });
    await confirm(first, { year: 2026, months: [5] });
    const second = matched({ amount: 5000 });

    const { data } = await bulkConfirm([second]);

    expect(data.results.success).toEqual([second]);
    expect(amountsIn(1, 2026, 5)).toEqual([20000, 5000]);
  });

  it('같은 요청의 앞 건이 만든 부족을 뒤 건이 채운다', async () => {
    // 2027년 단가가 올라, 앞 건이 2027년 1월에 쓴 25,000원은 그 해 단가 30,000원에 5,000원 모자란다
    addRegularMonthlyRate(2027, 30000);
    for (let month = 5; month <= 11; month++) {
      fakeDb.addPayment({ clubMemberId: 1, year: 2026, month });
    }
    const a = matched({
      amount: 50000,
      transactionDate: new Date(2026, 11, 5),
    });
    const b = matched({
      amount: 5000,
      transactionDate: new Date(2026, 11, 20),
    });

    const { data } = await bulkConfirm([a, b]);

    expect(data.results.success).toEqual([a, b]);
    expect(amountsIn(1, 2026, 12)).toEqual([25000]);
    expect(amountsIn(1, 2027, 1)).toEqual([25000, 5000]);
  });

  it('앞 건이 부족을 채웠으면 뒤 건은 그 달을 다시 채우지 않는다', async () => {
    shortMay();
    const early = matched({
      amount: 5000,
      transactionDate: new Date(2026, 4, 3),
    });
    const late = matched({
      amount: 5000,
      transactionDate: new Date(2026, 4, 20),
    });

    const { data } = await bulkConfirm([early, late]);

    expect(data.results.success).toEqual([early]);
    expect(failure(data, late)).toContain('입금 부족');
    expect(amountsIn(1, 2026, 5)).toEqual([20000, 5000]);
  });

  it('빈 달에 덜 낸 두 건을 함께 일괄 확정하면 둘 다 실패하고 아무것도 남지 않는다', async () => {
    const a = matched({
      amount: 20000,
      transactionDate: new Date(2026, 4, 3),
    });
    const b = matched({
      amount: 5000,
      transactionDate: new Date(2026, 4, 4),
    });

    const { data } = await bulkConfirm([a, b]);

    expect(data.results.success).toEqual([]);
    expect(data.results.failed).toHaveLength(2);
    expect(failure(data, a)).toContain('입금 부족');
    expect(failure(data, b)).toContain('입금 부족');
    expect(paymentsOf(1)).toEqual([]);
  });
});

describe('POST records/bulk-confirm — 달을 지정했을 때', () => {
  it('지정한 달로 확정한다', async () => {
    const id = matched();

    const { data } = await bulkConfirm([id], [{ year: 2026, months: [6] }]);

    expect(data.results.success).toEqual([id]);
    expect(paymentsOf(1)).toEqual([
      { year: 2026, month: 6, amount: 25000, period: 'MONTHLY' },
    ]);
  });

  it('지정한 달 수가 금액과 맞지 않으면 실패로 돌려준다', async () => {
    const id = matched();

    const { data } = await bulkConfirm([id], [{ year: 2026, months: [6, 7] }]);

    expect(failure(data, id)).toBe(
      '지정한 월 수(2)가 입금 금액 기준 월 수(1)와 다릅니다'
    );
  });

  it('의무월이 아닌 달이나 이미 납부한 달은 실패로 돌려준다', async () => {
    fakeDb.state.leaves.push({
      clubMemberId: 1,
      startYear: 2026,
      startMonth: 7,
      endYear: 2026,
      endMonth: 7,
    });
    const onLeave = matched();
    const paid = matched({ memberIds: [2], depositorName: '마바사' });

    const leave = await bulkConfirm([onLeave], [{ year: 2026, months: [7] }]);
    const dup = await bulkConfirm([paid], [{ year: 2026, months: [4] }]);

    expect(failure(leave.data, onLeave)).toContain('의무월이 아닌 월');
    expect(failure(dup.data, paid)).toContain('이미 납부된 월');
  });
});

describe('POST records/bulk-confirm — 달을 지정해도 막는 건', () => {
  it('면제 회원에 매칭된 건은 달을 지정해도 확정하지 않는다 (대납이 면제 회원의 납부로 잡히지 않게)', async () => {
    fakeDb.state.exemptions.push({ clubMemberId: 1, year: 2026 });
    const id = matched();

    const { data } = await bulkConfirm([id], [{ year: 2026, months: [5] }]);

    expect(failure(data, id)).toBe(
      '면제 회원입니다 — 대납이면 회원을 바꾸고, 본인이 낸 것이면 개별 확정하세요'
    );
    expect(paymentsOf(1)).toEqual([]);
  });

  it('지정한 달이 면제 기간에 걸리면 자동 배정이 면제 앞의 달이어도 막는다', async () => {
    // 6월부터 면제. 자동 배정은 5월이지만 관리자가 6월을 골랐다.
    fakeDb.state.exemptions.push({
      clubMemberId: 1,
      year: 2026,
      startMonth: 6,
      endMonth: 12,
    });
    const id = matched();

    const { data } = await bulkConfirm([id], [{ year: 2026, months: [6] }]);

    expect(failure(data, id)).toBe(
      '면제 회원입니다 — 대납이면 회원을 바꾸고, 본인이 낸 것이면 개별 확정하세요'
    );
    expect(paymentsOf(1)).toEqual([]);
  });

  it('연중에 면제가 된 회원도 면제 기간 앞의 달은 확정한다', async () => {
    fakeDb.state.exemptions.push({
      clubMemberId: 1,
      year: 2026,
      startMonth: 6,
      endMonth: 12,
    });
    const id = matched();

    const { data } = await bulkConfirm([id], [{ year: 2026, months: [5] }]);

    expect(data.results.success).toEqual([id]);
    expect(paymentsOf(1)).toEqual([
      { year: 2026, month: 5, amount: 25000, period: 'MONTHLY' },
    ]);
  });
});

describe('applyPlan — 같은 회원·같은 달의 중복 납부', () => {
  const MAY = { year: 2026, month: 5 };
  const resolve = {
    perMemberPerMonth: [25000],
    firstMonthExtraPerMember: [0],
    totalPerMonth: 25000,
    monthCount: 1,
    period: 'MONTHLY',
    isCoupleRate: false,
    shortfall: false,
    overpay: 0,
  } as RecordPlan['resolve'];
  const apply = (recordId: string, over: Record<string, unknown> = {}) =>
    fakeDb.prisma.$transaction((tx) =>
      applyPlan(tx as unknown as Prisma.TransactionClient, {
        recordId,
        memberIds: [1],
        selections: [MAY],
        resolve,
        confirmedById: ADMIN_MEMBER_ID,
        ...over,
      })
    );

  it('판정한 뒤 다른 입금이 그 달을 먼저 확정했으면 던지고 아무것도 남기지 않는다', async () => {
    // 두 건 모두 "5월이 비어 있다"는 같은 판정을 들고 저장하러 온다
    const first = matched();
    const second = matched();

    await apply(first);
    await expect(apply(second)).rejects.toThrow(
      '그사이 이미 납부된 월이 있습니다: 2026년 5월'
    );

    expect(paymentsOf(1)).toEqual([
      { year: 2026, month: 5, amount: 25000, period: 'MONTHLY' },
    ]);
    expect(fakeDb.record(second).status).toBe('MATCHED');
  });

  it('부족분을 채우는 납부는 단가를 넘지 않는 한 같은 달에 둘 수 있다', async () => {
    fakeDb.addPayment({ clubMemberId: 1, ...MAY, amount: 20000 });
    const topUp = matched({ amount: 5000 });

    await apply(topUp, { distributeAmount: 5000, allowTopUp: true });

    expect(
      fakeDb.state.payments.filter((p) => p.clubMemberId === 1 && p.month === 5)
    ).toHaveLength(2);
  });

  it('부족분을 채우다 단가를 넘게 되면 던진다 (같은 부족분을 두 건이 동시에 채우는 경우)', async () => {
    fakeDb.addPayment({ clubMemberId: 1, ...MAY, amount: 20000 });
    const first = matched({ amount: 5000 });
    const second = matched({ amount: 5000 });

    await apply(first, { distributeAmount: 5000, allowTopUp: true });
    await expect(
      apply(second, { distributeAmount: 5000, allowTopUp: true })
    ).rejects.toThrow('그사이 이미 납부된 월이 있습니다: 2026년 5월');
  });

  it('칸별 금액이 있으면 칸마다 그 금액을 넣고, 0원인 칸은 만들지 않는다', async () => {
    const JUNE = { year: 2026, month: 6 };
    const id = matched({ amount: 30000 });

    await apply(id, { selections: [MAY, JUNE], amounts: [30000, 0] });

    expect(paymentsOf(1)).toEqual([
      { year: 2026, month: 5, amount: 30000, period: 'MONTHLY' },
    ]);
  });

  it('칸별 한도가 있으면 다시 읽은 합을 그 한도와 비교한다', async () => {
    fakeDb.addPayment({ clubMemberId: 1, ...MAY, amount: 15000 });
    const first = matched({ amount: 5000 });
    const second = matched({ amount: 1000 });
    const topUp = (amount: number) => ({
      amounts: [amount],
      allowTopUp: true,
      topUpLimits: [20000],
    });

    await apply(first, topUp(5000));
    // 단가(25,000원) 안이지만 칸의 한도(20,000원)를 넘는다
    await expect(apply(second, topUp(1000))).rejects.toThrow(
      '그사이 이미 납부된 월이 있습니다: 2026년 5월'
    );
    expect(amountsIn(1, 2026, 5)).toEqual([15000, 5000]);
  });

  it('그사이 연납이 확정된 달에는 한도 안이어도 채우지 않는다', async () => {
    fakeDb.addPayment({
      clubMemberId: 1,
      ...MAY,
      amount: 22916,
      period: 'ANNUAL',
    });
    const id = matched({ amount: 2000 });

    await expect(
      apply(id, { distributeAmount: 2000, allowTopUp: true })
    ).rejects.toThrow('그사이 이미 납부된 월이 있습니다: 2026년 5월');
  });
});

describe('POST records/[recordId]/confirm — 판정과 저장 사이에 바뀐 경우', () => {
  it('그사이 다른 입금이 그 달을 확정했으면 400으로 사유를 알린다', async () => {
    const id = matched();
    const realTransaction = fakeDb.prisma.$transaction;
    const spy = jest
      .spyOn(fakeDb.prisma, '$transaction')
      .mockImplementation(async (run) => {
        // 트랜잭션이 시작되기 직전에 다른 입금이 5월을 확정했다
        fakeDb.addPayment({ clubMemberId: 1, year: 2026, month: 5 });
        return realTransaction(run);
      });

    const res = await confirm(id, { year: 2026, months: [5] });
    spy.mockRestore();

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('그사이 이미 납부된 월이 있습니다: 2026년 5월');
    expect(fakeDb.record(id).status).toBe('MATCHED');
  });

  it('그사이 다른 요청이 이 건을 확정했으면 400으로 알린다', async () => {
    const id = matched();
    const realTransaction = fakeDb.prisma.$transaction;
    const spy = jest
      .spyOn(fakeDb.prisma, '$transaction')
      .mockImplementation(async (run) => {
        fakeDb.record(id).status = 'CONFIRMED';
        return realTransaction(run);
      });

    const res = await confirm(id, { year: 2026, months: [5] });
    spy.mockRestore();

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('이미 처리된 입금 내역입니다');
  });
});

describe('POST records/[recordId]/confirm', () => {
  it('고른 달로 확정한다', async () => {
    const id = matched();

    const res = await confirm(id, { year: 2026, months: [5] });

    expect(res.statusCode).toBe(200);
    expect(paymentsOf(1)).toEqual([
      { year: 2026, month: 5, amount: 25000, period: 'MONTHLY' },
    ]);
    expect(fakeDb.record(id).status).toBe('CONFIRMED');
  });

  it('여러 해에 걸친 달을 한 번에 확정한다', async () => {
    fakeDb.state.payments.length = 0;
    // 칸마다 그 해 단가가 한도라 지난해 단가도 있어야 한다
    addRegularMonthlyRate(2025, 25000);
    const id = matched({ amount: 50000 });

    const res = await confirm(id, {
      selections: [
        { year: 2025, months: [12] },
        { year: 2026, months: [1] },
      ],
    });

    expect(res.statusCode).toBe(200);
    expect(paymentsOf(1)).toEqual([
      { year: 2025, month: 12, amount: 25000, period: 'MONTHLY' },
      { year: 2026, month: 1, amount: 25000, period: 'MONTHLY' },
    ]);
  });

  it('부족한 입금은 받은 금액을 고른 달에 나눠 확정한다', async () => {
    const id = matched({ amount: 20000 });

    const res = await confirm(id, { year: 2026, months: [5] });

    expect(res.statusCode).toBe(200);
    expect(paymentsOf(1)).toEqual([
      { year: 2026, month: 5, amount: 20000, period: 'MONTHLY' },
    ]);
  });

  describe('부족분 충당', () => {
    beforeEach(() => {
      fakeDb.addPayment({
        clubMemberId: 1,
        year: 2026,
        month: 5,
        amount: 20000,
      });
    });

    it('덜 낸 달에 나머지를 더 확정할 수 있다', async () => {
      const id = matched({ amount: 5000 });

      const res = await confirm(id, { year: 2026, months: [5] });

      expect(res.statusCode).toBe(200);
      const may = fakeDb.state.payments.filter(
        (p) => p.clubMemberId === 1 && p.year === 2026 && p.month === 5
      );
      expect(may.map((p) => p.amount)).toEqual([20000, 5000]);
    });

    it('먼저 낸 금액이 작아도 뒤에 낸 금액으로 그 달을 채운다', async () => {
      fakeDb.addPayment({
        clubMemberId: 2,
        year: 2026,
        month: 5,
        amount: 5000,
      });
      const id = matched({ memberIds: [2], amount: 20000 });

      const res = await confirm(id, { year: 2026, months: [5] });

      expect(res.statusCode).toBe(200);
      expect(amountsIn(2, 2026, 5)).toEqual([5000, 20000]);
    });

    it('남은 금액보다 적으면 덜 채운 채로 두고 초과로 남기지 않는다', async () => {
      const id = matched({ amount: 3000 });

      const res = await confirm(id, { year: 2026, months: [5] });

      expect(res.statusCode).toBe(200);
      expect(amountsIn(1, 2026, 5)).toEqual([20000, 3000]);
      expect(fakeDb.record(id)).toMatchObject({
        nonFeeAmount: 0,
        nonFeeKind: null,
      });
    });

    it('덜 낸 달과 다음 달을 함께 고르면 앞 달을 채우고 나머지를 다음 달에 넣는다', async () => {
      const id = matched({ amount: 30000 });

      const res = await confirm(id, { year: 2026, months: [5, 6] });

      expect(res.statusCode).toBe(200);
      expect(amountsIn(1, 2026, 5)).toEqual([20000, 5000]);
      expect(amountsIn(1, 2026, 6)).toEqual([25000]);
    });

    it('남은 금액보다 많으면 채우고 남는 금액을 초과로 남긴다', async () => {
      const id = matched({ amount: 10000 });

      const res = await confirm(id, { year: 2026, months: [5] });

      expect(res.statusCode).toBe(200);
      expect(amountsIn(1, 2026, 5)).toEqual([20000, 5000]);
      expect(fakeDb.record(id)).toMatchObject({
        nonFeeAmount: 5000,
        nonFeeKind: 'OVERPAY',
      });
    });

    it('회비가 아닌 금액을 뗀 건이 덜 낸 달을 채우고도 남으면 남는 금액을 적을 곳이 없어 거절한다', async () => {
      // 회비 10,000원 + 가입비 5,000원. 5월에는 5,000원 자리밖에 없다
      const id = matched({
        amount: 15000,
        nonFeeAmount: 5000,
        nonFeeKind: 'JOINING_FEE',
      });

      const res = await confirm(id, { year: 2026, months: [5] });

      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('이미 납부된 월이 있습니다: 2026년 5월');
      expect(paymentsOf(1)).toEqual([]);
      expect(fakeDb.record(id)).toMatchObject({
        status: 'MATCHED',
        nonFeeAmount: 5000,
        nonFeeKind: 'JOINING_FEE',
      });
    });

    it('회비가 아닌 금액을 뗀 건도 덜 낸 달에 맞게 들어가면 확정한다', async () => {
      const id = matched({
        amount: 10000,
        nonFeeAmount: 5000,
        nonFeeKind: 'JOINING_FEE',
      });

      const res = await confirm(id, { year: 2026, months: [5] });

      expect(res.statusCode).toBe(200);
      expect(amountsIn(1, 2026, 5)).toEqual([20000, 5000]);
    });

    it('고른 달에 넣을 금액이 없으면 거절한다', async () => {
      const id = matched({ amount: 5000 });

      const res = await confirm(id, { year: 2026, months: [5, 6] });

      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe(
        '고른 달이 많습니다: 2026년 6월에 넣을 금액이 없습니다'
      );
      expect(paymentsOf(1)).toEqual([]);
      expect(fakeDb.record(id).status).toBe('MATCHED');
    });

    it('연납 달에는 채워 넣지 않는다', async () => {
      fakeDb.addPayment({
        clubMemberId: 2,
        year: 2026,
        month: 5,
        amount: 22916,
        period: 'ANNUAL',
      });
      const id = matched({ memberIds: [2], amount: 5000 });

      const res = await confirm(id, { year: 2026, months: [5] });

      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('이미 납부된 월이 있습니다: 2026년 5월');
      expect(paymentsOf(2)).toEqual([]);
    });

    describe('해가 바뀐 뒤 낸 지난해 달', () => {
      beforeEach(() => {
        addRegularMonthlyRate(2025, 20000);
        fakeDb.addPayment({
          clubMemberId: 1,
          year: 2025,
          month: 12,
          amount: 15000,
        });
      });
      const lastDecember = { selections: [{ year: 2025, months: [12] }] };
      const january = new Date(2026, 0, 10, 10);

      it('해가 바뀐 뒤 낸 지난해 달은 그 해 단가로 채운다', async () => {
        const id = matched({ amount: 5000, transactionDate: january });

        const res = await confirm(id, lastDecember);

        expect(res.statusCode).toBe(200);
        const december = amountsIn(1, 2025, 12) as number[];
        expect(december.reduce((sum, amount) => sum + amount, 0)).toBe(20000);
      });

      it('지난해 달에 넣을 수 있는 금액도 그 해 단가까지다', async () => {
        const id = matched({ amount: 10000, transactionDate: january });

        const res = await confirm(id, lastDecember);

        expect(res.statusCode).toBe(200);
        expect(amountsIn(1, 2025, 12)).toEqual([15000, 5000]);
        expect(fakeDb.record(id)).toMatchObject({
          nonFeeAmount: 5000,
          nonFeeKind: 'OVERPAY',
        });
      });
    });

    it('부부 회원 한 명이 나눠 낸 돈도 한 달에 모은다', async () => {
      fakeDb.addCouple(1, 2);
      const id = matched({ amount: 5000 });

      const res = await confirm(id, { year: 2026, months: [5] });

      expect(res.statusCode).toBe(200);
      expect(amountsIn(1, 2026, 5)).toEqual([20000, 5000]);
    });
  });

  it('칸의 해 단가가 없으면 거절한다', async () => {
    const id = matched();

    const res = await confirm(id, { year: 2025, months: [12] });

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('2025년 회비 설정이 없습니다');
    expect(paymentsOf(1)).toEqual([]);
  });

  it('부부 몫을 다 낸 달은 한도에 자리가 남아도 이미 납부된 달로 거절한다', async () => {
    // 3 아자차의 6월은 부부 몫 22,500원을 다 냈다 (배우자 4 카타파도 6월에 의무다)
    fakeDb.addPayment({ clubMemberId: 3, year: 2026, month: 6, amount: 22500 });
    const id = matched({ memberIds: [3], amount: 22500 });

    const res = await confirm(id, { year: 2026, months: [6] });

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('이미 납부된 월이 있습니다: 2026년 6월');
    expect(paymentsOf(3)).toEqual([]);
    expect(fakeDb.record(id)).toMatchObject({
      status: 'MATCHED',
      nonFeeAmount: 0,
      nonFeeKind: null,
    });
  });

  it('부부 몫을 다 내지 못한 달은 한도까지 채울 수 있다', async () => {
    fakeDb.addPayment({ clubMemberId: 3, year: 2026, month: 6, amount: 20000 });
    const id = matched({ memberIds: [3], amount: 5000 });

    const res = await confirm(id, { year: 2026, months: [6] });

    expect(res.statusCode).toBe(200);
    expect(amountsIn(3, 2026, 6)).toEqual([20000, 5000]);
  });

  it('부부 회원 한 명이 부부 몫 두 달 치를 내면 두 달을 부부 몫씩 채운다', async () => {
    // 3 아자차의 배우자 4 카타파도 6·7월에 의무다
    const id = matched({ memberIds: [3], amount: 45000 });

    const res = await confirm(id, { year: 2026, months: [6, 7] });

    expect(res.statusCode).toBe(200);
    expect(amountsIn(3, 2026, 6)).toEqual([22500]);
    expect(amountsIn(3, 2026, 7)).toEqual([22500]);
    expect(fakeDb.record(id)).toMatchObject({
      nonFeeAmount: 0,
      nonFeeKind: null,
    });
  });

  it('여러 명 입금은 한 사람의 남은 몫으로 덜 찬 다른 사람 칸을 채운다', async () => {
    // 3 아자차는 5월에 부부 몫 22,500원 가운데 20,000원을 냈고, 4 카타파는 비어 있다
    fakeDb.addPayment({ clubMemberId: 3, year: 2026, month: 5, amount: 20000 });
    const id = matched({ memberIds: [3, 4], amount: 25000 });

    const res = await confirm(id, { year: 2026, months: [5] });

    expect(res.statusCode).toBe(200);
    expect(amountsIn(3, 2026, 5)).toEqual([20000, 2500]);
    expect(amountsIn(4, 2026, 5)).toEqual([22500]);
    expect(fakeDb.record(id)).toMatchObject({
      nonFeeAmount: 0,
      nonFeeKind: null,
    });
  });

  it('부부가 함께 낸 입금은 회원마다 부부 몫까지 넣고 남는 금액을 초과로 남긴다', async () => {
    const id = matched({ memberIds: [3, 4], amount: 50000 });

    const res = await confirm(id, { year: 2026, months: [5] });

    expect(res.statusCode).toBe(200);
    expect(amountsIn(3, 2026, 5)).toEqual([22500]);
    expect(amountsIn(4, 2026, 5)).toEqual([22500]);
    expect(fakeDb.record(id)).toMatchObject({
      nonFeeAmount: 5000,
      nonFeeKind: 'OVERPAY',
    });
  });

  it('고른 달보다 많이 들어온 금액은 초과 입금으로 남긴다', async () => {
    const id = matched({ amount: 50000 });

    await confirm(id, { year: 2026, months: [5] });

    expect(paymentsOf(1)).toEqual([
      { year: 2026, month: 5, amount: 25000, period: 'MONTHLY' },
    ]);
    expect(fakeDb.record(id)).toMatchObject({
      nonFeeAmount: 25000,
      nonFeeKind: 'OVERPAY',
    });
  });

  it('연납 금액을 12개월로 확정하면 연납으로 기록한다', async () => {
    const id = matched({ amount: 275000 });
    const months = (year: number, list: number[]) => ({ year, months: list });

    await confirm(id, {
      selections: [
        months(2026, [5, 6, 7, 8, 9, 10, 11, 12]),
        months(2027, [1, 2, 3, 4]),
      ],
    });

    const payments = paymentsOf(1);
    expect(payments).toHaveLength(12);
    expect(payments.every((p) => p.period === 'ANNUAL')).toBe(true);
    expect(payments.reduce((sum, p) => sum + (p.amount as number), 0)).toBe(
      275000
    );
  });

  it.each([
    [
      '의무 기간이 아닌 달',
      {},
      { year: 2024, months: [5] },
      '의무 기간이 아닙니다',
    ],
    [
      '이미 납부한 달',
      {},
      { year: 2026, months: [4] },
      '이미 납부된 월이 있습니다: 2026년 4월',
    ],
    [
      '회비가 아닌 입금',
      { kind: 'EVENT' },
      { year: 2026, months: [5] },
      '회비가 아닌 입금입니다',
    ],
    [
      '이미 확정된 건',
      { status: 'CONFIRMED' },
      { year: 2026, months: [5] },
      '이미 확정된 입금 내역입니다',
    ],
    [
      '건너뛴 건',
      { status: 'SKIPPED' },
      { year: 2026, months: [5] },
      '건너뛴 입금 내역입니다',
    ],
    [
      '매칭 회원이 없는 건',
      { memberIds: [] },
      { year: 2026, months: [5] },
      '매칭된 회원이 없습니다',
    ],
  ])('%s은(는) 거부한다', async (_label, over, body, message) => {
    const id = matched(over);

    const res = await confirm(id, body);

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toContain(message);
    expect(paymentsOf(1)).toEqual([]);
  });

  it('없는 입금 내역은 404다', async () => {
    const res = await confirm('nope', { year: 2026, months: [5] });

    expect(res.statusCode).toBe(404);
  });
});

describe('확정 취소', () => {
  it('확정하며 남긴 초과 입금 표시를 되돌린다', async () => {
    const id = matched({ amount: 50000 });
    await confirm(id, { year: 2026, months: [5] });

    const res = await call(unconfirmHandler, { recordId: id });

    expect(res.statusCode).toBe(200);
    expect(fakeDb.record(id)).toMatchObject({
      status: 'MATCHED',
      nonFeeAmount: 0,
      nonFeeKind: null,
    });
    expect(paymentsOf(1)).toEqual([]);
  });

  it('재무가 떼어 둔 가입비는 그대로 둔다', async () => {
    const id = matched({
      amount: 125000,
      nonFeeAmount: 100000,
      nonFeeKind: 'JOINING_FEE',
    });
    await confirm(id, { year: 2026, months: [5] });

    await call(unconfirmHandler, { recordId: id });

    expect(fakeDb.record(id)).toMatchObject({
      nonFeeAmount: 100000,
      nonFeeKind: 'JOINING_FEE',
    });
  });

  it('일괄 확정 취소도 초과 입금 표시를 되돌린다', async () => {
    const id = matched({ amount: 50000 });
    await confirm(id, { year: 2026, months: [5] });

    await call(bulkUnconfirmHandler, {}, { recordIds: [id] });

    expect(fakeDb.record(id)).toMatchObject({
      status: 'MATCHED',
      nonFeeAmount: 0,
      nonFeeKind: null,
    });
  });
});

describe('대기 중인 휴회 신청은 입금 확정 계획에 들어가지 않는다', () => {
  /** 5월에 낸 한 달 치. 1~4월을 냈으니 5월로 배정된다 */
  const planDeposit = async () =>
    planRecord(
      await loadPlannerContext(
        fakeDb.prisma as unknown as PrismaClient,
        CLUB_ID
      ),
      {
        memberIds: [1],
        transactionDate: new Date(2026, 4, 10, 10),
        amount: 25000,
        nonFeeAmount: 0,
        monthHints: null,
        matchConfidence: 1,
      }
    );
  const may = { year: 2026, month: 5 };
  const requestMayAndJune = () =>
    fakeDb.addLeaveRequest({
      clubMemberId: 1,
      startYear: 2026,
      startMonth: 5,
      endYear: 2026,
      endMonth: 6,
      reason: '출장',
    });

  it('신청한 달이 그대로 배정되고 계획 전체가 같다', async () => {
    const before = await planDeposit();
    expect(before.selections).toEqual([may]);

    requestMayAndJune();

    expect(await planDeposit()).toEqual(before);
    // 같은 기간이 휴회로 등록되면 계획이 달라진다 (위 비교가 헛되지 않은지 본다)
    fakeDb.addLeave(1, may, { year: 2026, month: 6 });
    expect((await planDeposit()).selections).toEqual([
      { year: 2026, month: 7 },
    ]);
  });

  it('확정하면 신청한 달의 납부로 저장된다', async () => {
    requestMayAndJune();
    const record = matched({ memberIds: [1] });

    const { data } = await bulkConfirm([record]);

    expect(data.results.success).toEqual([record]);
    expect(paymentsOf(1)).toEqual([
      { ...may, amount: 25000, period: 'MONTHLY' },
    ]);
  });
});
