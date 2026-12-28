import { kstYearMonth } from './kst';
import { type MemberYearStatus } from './memberYearStatus';

import type {
  NonFeeKind,
  PaymentRecordKind,
  PaymentRecordStatus,
} from '@prisma/client';

/**
 * 엑셀 「월별 회비」 시트의 숫자를 계산한다.
 * 설계: docs/superpowers/specs/2026-12-29-monthly-fee-sheet-design.md
 *
 * - 결산용: 통장에 들어온 날 기준. 그 달에 들어온 회비가 어느 달 몫인지
 * - 걷힘 확인용: 그 달 몫 기준. 받아야 할 돈 가운데 얼마를 받았고 얼마가 덜 들어왔는지
 */

/** 결산용 계산에 쓰는 입금 한 건 (전년과 그 해의 입금을 함께 받는다) */
export interface BankRecordInput {
  transactionDate: Date;
  amount: number;
  status: PaymentRecordStatus;
  kind: PaymentRecordKind;
  nonFeeAmount: number;
  nonFeeKind: NonFeeKind | null;
  /** 이 입금에 걸린 납부 */
  payments: { year: number; month: number; amount: number }[];
}

/** 결산용 표의 한 달 */
export interface BankFeeMonth {
  month: number;
  /** 통장에 들어온 회비 = 세 칸의 합 */
  total: number;
  /** 이번 달 회비 — 입금이 들어온 달 몫 */
  current: number;
  /** 밀린 회비 — 입금이 들어온 달보다 앞선 달 몫 (전년 몫 포함) */
  arrears: number;
  /** 미리 낸 회비 — 입금이 들어온 달보다 뒤 달 몫 (다음 해 몫 포함) */
  advance: number;
}

/** 결산용 표 아래 메모 줄. 값이 0이면 시트에 쓰지 않는다 */
export interface BankFeeNotes {
  /** 전년에 들어와 확정한 회비 가운데 그 해 몫 */
  prepaidFromLastYear: number;
  /** 통장 밖에서 직접 추가한 그 해 몫 회비 */
  manual: { count: number; amount: number };
  /** 그 해에 들어왔지만 아직 확정하지 않은 입금 (회비가 아닌 입금도 섞인다) */
  unconfirmed: { count: number; amount: number };
  /** 결산용 표에 든 입금 가운데 달에 넣지 않은 초과 금액 */
  unassignedOverpay: number;
}

/** 「월별 회비」 시트에 싣는 숫자. 두 표 모두 길이 12, 채우지 않는 달은 `null` */
export interface MonthlyFeeSummary {
  bank: (BankFeeMonth | null)[];
  bankNotes: BankFeeNotes;
  collection: (CollectionMonth | null)[];
}

/** 걷힘 확인용 표의 한 달 */
export interface CollectionMonth {
  month: number;
  /** 그 달 회비를 내야 하는 회원 수 */
  members: number;
  /** 받아야 할 돈 */
  due: number;
  /** 받은 돈 = 받아야 할 돈 − 덜 받은 돈 */
  received: number;
  /** 덜 받은 돈 — 남은 회원 몫 */
  shortStaying: number;
  /** 덜 받은 돈 — 탈퇴한 회원 몫 */
  shortLeft: number;
  /**
   * 연납 할인분. 연납 칸도 월 회비(`due`)로 세므로 받은 돈에 이만큼이 더 들어 있다.
   * 연납 몫이 내야 할 금액보다 크면 세지 않는다.
   */
  annualDiscount: number;
}

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** 표를 채우는 마지막 달. 지난해는 12월, 다음 해 이후는 0(채우지 않음) */
export function lastFilledMonth(year: number, today: Date): number {
  const now = kstYearMonth(today);
  if (year < now.year) return 12;
  if (year > now.year) return 0;
  return now.month;
}

/**
 * 달마다 받아야 할 돈과 덜 받은 돈. 길이 12, 인덱스는 `month - 1`이다.
 * `lastMonth` 뒤의 달은 `null`이다.
 *
 * 칸 상태(`cells`)로 대상을 고른다. 휴회(LEAVE)·의무 없음(NONE)·면제(EXEMPT)는
 * `buildMemberYearStatus`가 이미 가려 두므로 PAID·PARTIAL·UNPAID만 센다.
 * 미리 낸 회원의 앞으로 올 달은 PAID라서, 대상은 달(`lastMonth`)로 먼저 자른다.
 */
export function summarizeCollection(
  rows: MemberYearStatus[],
  lastMonth: number
): (CollectionMonth | null)[] {
  return MONTHS.map((month) => {
    if (month > lastMonth) return null;
    const summary: CollectionMonth = {
      month,
      members: 0,
      due: 0,
      received: 0,
      shortStaying: 0,
      shortLeft: 0,
      annualDiscount: 0,
    };
    for (const row of rows) {
      const cell = row.cells[month];
      if (cell !== 'PAID' && cell !== 'PARTIAL' && cell !== 'UNPAID') {
        continue;
      }
      const due = row.dues[month] ?? 0;
      // 회원마다 따로 구한다. 더 낸 회원의 몫이 다른 회원의 덜 낸 몫을 가리지 않는다
      const short =
        cell === 'UNPAID'
          ? due
          : cell === 'PARTIAL'
            ? (row.shortfalls[month] ?? 0)
            : 0;
      summary.members += 1;
      summary.due += due;
      if (row.isLeft) summary.shortLeft += short;
      else summary.shortStaying += short;
      const annual = row.annualPaid[month];
      if (cell === 'PAID' && annual != null && annual < due) {
        summary.annualDiscount += due - annual;
      }
    }
    summary.received = summary.due - summary.shortStaying - summary.shortLeft;
    return summary;
  });
}

const UNCONFIRMED: PaymentRecordStatus[] = ['PENDING', 'MATCHED', 'ERROR'];

/**
 * 결산용 표. 금액은 입금액이 아니라 걸린 납부의 합이다.
 * 그래서 회비가 아닌 몫(행사비·초과 등)은 저절로 빠진다.
 */
export function summarizeBankFees(params: {
  year: number;
  lastMonth: number;
  /** 전년과 그 해에 들어온 입금 */
  records: BankRecordInput[];
  manual: { count: number; amount: number };
}): { months: (BankFeeMonth | null)[]; notes: BankFeeNotes } {
  const { year, lastMonth, records, manual } = params;
  const months: (BankFeeMonth | null)[] = MONTHS.map((month) =>
    month > lastMonth
      ? null
      : { month, total: 0, current: 0, arrears: 0, advance: 0 }
  );
  const notes: BankFeeNotes = {
    prepaidFromLastYear: 0,
    manual: { ...manual },
    unconfirmed: { count: 0, amount: 0 },
    unassignedOverpay: 0,
  };

  for (const record of records) {
    const received = kstYearMonth(record.transactionDate);
    const isFee = record.status === 'CONFIRMED' && record.kind === 'FEE';

    if (received.year === year - 1) {
      if (!isFee) continue;
      for (const payment of record.payments) {
        if (payment.year === year) notes.prepaidFromLastYear += payment.amount;
      }
      continue;
    }
    if (received.year !== year) continue;

    if (UNCONFIRMED.includes(record.status)) {
      notes.unconfirmed.count += 1;
      notes.unconfirmed.amount += record.amount;
      continue;
    }
    if (!isFee) continue;
    if (record.nonFeeKind === 'OVERPAY') {
      notes.unassignedOverpay += record.nonFeeAmount;
    }

    const row = months[received.month - 1];
    if (!row) continue;
    const receivedIndex = received.year * 12 + received.month;
    for (const payment of record.payments) {
      const index = payment.year * 12 + payment.month;
      if (index === receivedIndex) row.current += payment.amount;
      else if (index < receivedIndex) row.arrears += payment.amount;
      else row.advance += payment.amount;
      row.total += payment.amount;
    }
  }
  return { months, notes };
}
