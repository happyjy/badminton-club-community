import { kstDate } from './kst';
import { type MemberYearStatus } from './memberYearStatus';
import {
  lastFilledMonth,
  type MonthlyFeeSummary,
  summarizeBankFees,
  summarizeCollection,
} from './monthlyFeeSummary';

import type { PrismaClient } from '@prisma/client';

/**
 * 「월별 회비」 시트의 숫자를 만든다.
 * 걷힘 확인용은 「납부현황」과 같은 `rows`에서, 결산용은 전년·그 해의 입금에서 계산한다.
 */
export async function loadMonthlyFeeSummary(
  prisma: PrismaClient,
  params: {
    clubId: number;
    year: number;
    now: Date;
    /** `loadFeeStatusExport`의 rows */
    rows: MemberYearStatus[];
    /** `loadFeeStatusExport`의 manualPayments */
    manualPayments: { count: number; amount: number };
  }
): Promise<MonthlyFeeSummary> {
  const { clubId, year, now, rows, manualPayments } = params;
  const lastMonth = lastFilledMonth(year, now);

  // 전년 입금은 "전년에 미리 받은 그 해 몫" 메모에 쓴다
  const records = await prisma.paymentRecord.findMany({
    where: {
      clubId,
      transactionDate: {
        gte: kstDate(year - 1, 1, 1),
        lt: kstDate(year + 1, 1, 1),
      },
    },
    select: {
      transactionDate: true,
      amount: true,
      status: true,
      kind: true,
      nonFeeAmount: true,
      nonFeeKind: true,
      payments: { select: { year: true, month: true, amount: true } },
    },
  });

  const { months, notes } = summarizeBankFees({
    year,
    lastMonth,
    records,
    manual: manualPayments,
  });
  return {
    bank: months,
    bankNotes: notes,
    collection: summarizeCollection(rows, lastMonth),
  };
}
