import type { MonthHints } from '@/types/membership-fee.types';

import { type ExemptionPeriod, isMonthExempt } from './exemption';
import {
  resolveFeeAmount,
  type ResolveResult,
  splitEvenly,
} from './feeAmountResolver';
import {
  getObligationMonths,
  isMonthObligated,
  type LeavePeriod,
} from './feeObligation';
import { ratesForYear } from './feeRates';
import { kstYearMonth } from './kst';
import { assignMonths } from './monthAssigner';
import { planShortfallFill } from './shortfallFill';
import { feeAmountOf, type FeeRateSettings } from './transactionClassifier';

import type { CoupleHistoryRow } from './coupleHistory';
import type { FeePeriod, Prisma, PrismaClient } from '@prisma/client';

/**
 * 입금 한 건을 "누구의 몇 월 회비로, 얼마씩" 확정할지 계획한다.
 *
 * 업로드(미리 판정)·조회(화면에 보일 배정과 검토 사유)·확정(다시 검증)이 모두
 * 이 함수의 결과를 쓴다. 단계마다 따로 판정하면 업로드 때는 통과한 건이 확정에서
 * 실패하는 식으로 어긋난다.
 */

type YM = { year: number; month: number };

export interface PaidMonth extends YM {
  /** 그 달에 낸 금액. 부족한 달을 찾을 때 쓴다. 없으면 그 달은 금액을 비교하지 않는다 */
  amount?: number;
  /** 연납으로 낸 달은 부족한 달로 보지 않는다. 없으면 월납이다 */
  period?: FeePeriod;
}

/** 판정에 필요한 클럽 전체의 맥락. 핸들러가 한 번 읽어 여러 건에 쓴다 */
export interface PlannerContext {
  ratesByYear: Map<number, FeeRateSettings>;
  coupleHistories: CoupleHistoryRow[];
  coupleGroups: { members: { clubMemberId: number }[] }[];
  memberStartAtMap: Map<number, Date | null>;
  memberLeftAtMap: Map<number, Date | null>;
  leaveMap: Map<number, LeavePeriod[]>;
  /** 회원별 납부한 연·월 (전 연도) */
  paidByMember: Map<number, PaidMonth[]>;
  /** 회원별 면제 기간 */
  exemptionsByMember: Map<number, ExemptionPeriod[]>;
}

export interface PlanInput {
  memberIds: number[];
  transactionDate: Date;
  amount: number;
  nonFeeAmount: number;
  monthHints: MonthHints | null;
  /** 자동 매칭의 신뢰도. 사람이 고른 회원이면 null */
  matchConfidence: number | null;
}

export interface RecordPlan {
  resolve: ResolveResult;
  /** 확정할 연·월 */
  selections: YM[];
  usedHints: boolean;
  needsReview: boolean;
  reviewReasons: string[];
  /** 단가 설정이 없는 등 처리할 수 없는 사유 */
  error: string | null;
  /** 거래 연도 단가가 없어 빌려 쓴 직전 연도 */
  ratesFallbackYear: number | null;
  /** 월 힌트가 의무 시작 전일 때, 앞당기면 되는 시작월 (회원 1명일 때만) */
  suggestedStartMonth: YM | null;
  /**
   * 칸별 금액. 회원·달 순서(회원 우선, 달은 이른 순)다.
   * 부족분을 채우는 계획에만 있고, null이면 확정이 지금 규칙(단가)대로 정한다.
   */
  amounts: number[] | null;
  /** 검토로 만들지 않는 안내 (일괄 확정을 막지 않는다) */
  notices: string[];
  /** 이 입금이 채우는, 앞서 덜 낸 달 (회원 1명, 월 힌트가 없을 때만) */
  partialPaidMonth: YM | null;
  /** 채우는 달의 남은 금액. 채우지 않으면 null */
  partialRemaining: number | null;
  /** 채우는 달에 더 넣을 수 있는 금액 (한도 − 월납 합). 부부 몫인 달은 남은 금액보다 크다. 채우지 않으면 null */
  partialRoom: number | null;
  /** 확정할 달이 매칭 회원의 면제 기간에 걸릴 때의 사유 (대납이 면제 회원의 납부로 잡히지 않게 막는다) */
  exemptReason: string | null;
}

/**
 * 이 값 미만의 자동 매칭은 검토하게 한다.
 * 정확(1.0)·부부(0.95)·부분 일치(0.85, 0.8)는 통과하고 유사 매칭(0.7)만 걸린다.
 * 0.9로 두면 "가나다3월"류의 부분 일치가 전부 검토로 떨어져 일괄 확정이 무의미해진다.
 */
const REVIEW_CONFIDENCE = 0.8;

/** 사람이 회원을 확인해야 할 만큼 불확실한 자동 매칭인지 */
export function isLowConfidenceMatch(confidence: number | null): boolean {
  return confidence != null && confidence < REVIEW_CONFIDENCE;
}

const won = (amount: number) => `${amount.toLocaleString('ko-KR')}원`;
const monthIndex = (ym: YM) => ym.year * 12 + ym.month;

/**
 * FeeType 이름('일반'·'부부'·'가입비')으로 그 해 단가를 읽는다.
 * 유형 이름을 고정으로 보는 곳은 여기 하나로 모은다.
 */
export function feeRateSettingsFromTypes(
  feeTypes: {
    name: string;
    rates: { year: number; period: FeePeriod; amount: number }[];
  }[],
  year: number
): FeeRateSettings | null {
  const pick = (name: string, period: FeePeriod) =>
    feeTypes
      .find((type) => type.name === name)
      ?.rates.find((rate) => rate.year === year && rate.period === period)
      ?.amount ?? null;

  const regularMonthly = pick('일반', 'MONTHLY');
  if (regularMonthly == null) return null;
  return {
    regularMonthly,
    coupleMonthly: pick('부부', 'MONTHLY') ?? regularMonthly,
    regularAnnual: pick('일반', 'ANNUAL'),
    coupleAnnual: pick('부부', 'ANNUAL'),
    joiningFeeAmounts:
      feeTypes
        .find((type) => type.name === '가입비')
        ?.rates.filter((rate) => rate.year === year && rate.amount > 0)
        .map((rate) => rate.amount) ?? [],
  };
}

export { ratesForYear } from './feeRates';

function obligationMonthsOf(
  ctx: PlannerContext,
  memberId: number,
  year: number
): number[] {
  return getObligationMonths(
    year,
    ctx.memberStartAtMap.get(memberId) ?? null,
    ctx.leaveMap.get(memberId) ?? [],
    ctx.memberLeftAtMap.get(memberId) ?? null
  );
}

/** 매칭 인원 모두가 그 연·월에 회비 의무가 있는지 */
export function isObligatedForAll(
  ctx: PlannerContext,
  memberIds: number[],
  ym: YM
): boolean {
  return memberIds.every((id) =>
    isMonthObligated(
      ym.year,
      ym.month,
      ctx.memberStartAtMap.get(id) ?? null,
      ctx.leaveMap.get(id) ?? [],
      ctx.memberLeftAtMap.get(id) ?? null
    )
  );
}

/**
 * 확정할 달 가운데 매칭 회원의 면제 기간에 걸리는 달이 있으면 그 사유.
 * 면제 기간 앞의 달(연중에 면제가 된 임원이 그 전에 낸 회비)은 막지 않는다.
 */
export function exemptReasonFor(
  ctx: PlannerContext,
  memberIds: number[],
  selections: YM[]
): string | null {
  const hitsExemption = memberIds.some((id) =>
    selections.some((ym) =>
      isMonthExempt(ctx.exemptionsByMember.get(id), ym.year, ym.month)
    )
  );
  return hitsExemption
    ? '면제 회원입니다 — 대납이면 회원을 바꾸고, 본인이 낸 것이면 개별 확정하세요'
    : null;
}

/** 힌트의 가장 이른 달이 의무 시작 전이면 그 달 (회원 1명일 때만) */
function findSuggestedStartMonth(
  ctx: PlannerContext,
  input: PlanInput
): YM | null {
  if (!input.monthHints || input.memberIds.length !== 1) return null;
  const startAt = ctx.memberStartAtMap.get(input.memberIds[0]);
  if (!startAt) return null;
  const earliest = [...input.monthHints.months].sort(
    (a, b) => monthIndex(a) - monthIndex(b)
  )[0];
  if (!earliest) return null;
  // 의무 시작월은 feeObligation.ts와 같은 방식으로 읽는다.
  const startIndex = startAt.getFullYear() * 12 + startAt.getMonth() + 1;
  return monthIndex(earliest) < startIndex ? earliest : null;
}

const EMPTY_RESOLVE: ResolveResult = {
  perMemberPerMonth: [],
  firstMonthExtraPerMember: [],
  totalPerMonth: 0,
  monthCount: 0,
  period: 'MONTHLY',
  isCoupleRate: false,
  shortfall: false,
  overpay: 0,
};

function failedPlan(error: string, resolve = EMPTY_RESOLVE): RecordPlan {
  return {
    resolve,
    selections: [],
    usedHints: false,
    needsReview: true,
    reviewReasons: [],
    error,
    ratesFallbackYear: null,
    suggestedStartMonth: null,
    amounts: null,
    notices: [],
    partialPaidMonth: null,
    partialRemaining: null,
    partialRoom: null,
    exemptReason: null,
  };
}

export function planRecord(ctx: PlannerContext, input: PlanInput): RecordPlan {
  const { year: txYear } = kstYearMonth(input.transactionDate);
  const picked = ratesForYear(ctx, txYear);
  if (!picked) return failedPlan(`${txYear}년 회비 설정이 없습니다`);

  const feeAmount = feeAmountOf(input);
  const resolve = resolveFeeAmount({
    memberIds: input.memberIds,
    txDate: input.transactionDate,
    feeAmount,
    coupleHistories: ctx.coupleHistories,
    coupleGroups: ctx.coupleGroups,
    memberStartAtMap: ctx.memberStartAtMap,
    memberLeftAtMap: ctx.memberLeftAtMap,
    leaveMap: ctx.leaveMap,
    exemptionsByMember: ctx.exemptionsByMember,
    rates: picked.rates,
  });
  if (resolve.totalPerMonth <= 0) {
    return failedPlan(`${txYear}년 회비 단가가 0원입니다`, resolve);
  }

  // 매칭 인원 모두가 의무인 달만 후보로 둔다 (부부는 둘 다 의무인 달).
  // 전년은 힌트로 적은 밀린 달을 검증하려고 함께 싣는다.
  const years = new Set([
    txYear - 1,
    txYear,
    txYear + 1,
    ...(input.monthHints?.months.map((ym) => ym.year) ?? []),
  ]);
  const obligationMonthsByYear = new Map<number, number[]>();
  for (const year of years) {
    const perMember = input.memberIds.map((id) =>
      obligationMonthsOf(ctx, id, year)
    );
    obligationMonthsByYear.set(
      year,
      (perMember[0] ?? []).filter((month) =>
        perMember.every((months) => months.includes(month))
      )
    );
  }

  const assigned = assignMonths({
    monthCount: resolve.monthCount,
    hints: input.monthHints,
    txDate: input.transactionDate,
    obligationMonthsByYear,
    paid: input.memberIds.flatMap((id) => ctx.paidByMember.get(id) ?? []),
  });

  // 회원 1명이 힌트 없이 낸 입금은 앞서 덜 낸 달부터 채우는지 본다 (스펙 5.3).
  const fill =
    input.memberIds.length === 1 && !input.monthHints
      ? planShortfallFill(ctx, {
          memberId: input.memberIds[0],
          feeAmount,
          period: resolve.period,
          rate: picked.rates.regularMonthly,
          txDate: input.transactionDate,
        })
      : null;
  const filling = fill?.kind === 'fill' ? fill : null;
  const selections = filling ? filling.selections : assigned.selections;

  const reviewReasons: string[] = [];
  if (filling) {
    // 채우는 입금은 단가와 비교한 부족·초과가 아니라 채우고 남은 금액으로 본다.
    // 배정도 assignMonths가 아니라 채우기 계획을 쓰므로 그 사유도 채우기의 것이다.
    reviewReasons.push(...filling.reviewReasons);
  } else {
    if (resolve.shortfall) {
      reviewReasons.push(
        `입금 부족 (${won(feeAmount)} < ${won(resolve.totalPerMonth)})`
      );
    }
    if (resolve.overpay > 0) {
      reviewReasons.push(`초과 입금 ${won(resolve.overpay)}`);
    }
  }
  if (
    input.matchConfidence != null &&
    isLowConfidenceMatch(input.matchConfidence)
  ) {
    reviewReasons.push(
      `매칭 신뢰도 낮음 (${Math.round(input.matchConfidence * 100)}%)`
    );
  }
  if (!filling) reviewReasons.push(...assigned.reasons);
  const exemptReason = exemptReasonFor(ctx, input.memberIds, selections);
  if (exemptReason) reviewReasons.push(exemptReason);

  return {
    resolve,
    selections,
    usedHints: assigned.usedHints,
    needsReview: reviewReasons.length > 0,
    reviewReasons,
    error: null,
    ratesFallbackYear: picked.fallbackYear,
    suggestedStartMonth: findSuggestedStartMonth(ctx, input),
    amounts: filling?.amounts ?? null,
    notices: fill?.kind === 'notice' ? [fill.notice] : [],
    partialPaidMonth: filling?.target.ym ?? null,
    partialRemaining: filling?.target.remaining ?? null,
    partialRoom: filling?.target.room ?? null,
    exemptReason,
  };
}

/** 판정한 뒤 다른 요청이 먼저 처리해 확정할 수 없게 된 경우 */
export const ALREADY_PROCESSED_MESSAGE = '이미 처리된 입금 내역입니다';

/**
 * 판정과 저장 사이에 상황이 바뀌어 확정할 수 없는 경우.
 * 서버 오류가 아니라 다시 시도하면 되는 일이므로, 핸들러는 이 메시지를 그대로 알린다.
 */
export class ConfirmConflictError extends Error {}

/**
 * 계획대로 납부 내역을 만들고 입금 내역을 확정으로 바꾼다. 트랜잭션 안에서 부른다.
 *
 * 판정(계획)은 트랜잭션 밖에서 읽은 데이터로 했으므로, 저장하기 전에 두 가지를 다시 본다.
 * 어긋나면 던지고, 트랜잭션이 되돌려져 납부가 두 번 생기지 않는다.
 *  1) 이 입금이 아직 매칭됨인지 — 다른 요청이 같은 건을 먼저 확정했을 수 있다.
 *  2) 그 회원의 그 달이 아직 비어 있는지 (채우는 확정이면 연납이 없고 한도 안인지)
 *     — 다른 입금이 같은 달을 먼저 확정했을 수 있다.
 *     같은 회원·같은 달의 납부를 DB가 막지 않으므로(부족분을 채우는 두 번째 납부를 허용),
 *     회원 행을 잠가 같은 회원의 확정이 한 번에 하나씩만 지나가게 한 뒤 다시 읽는다.
 */
export async function applyPlan(
  tx: Prisma.TransactionClient,
  params: {
    recordId: string;
    memberIds: number[];
    selections: YM[];
    resolve: ResolveResult;
    confirmedById: number;
    /** 있으면 단가 대신 이 금액을 모든 회원·달에 고르게 나눈다 (연납을 12개월이 아닌 달 수로 확정) */
    distributeAmount?: number;
    /** 앞서 덜 낸 달에 나머지를 채우는 확정인지. 그때만 이미 납부가 있는 달에 더 둘 수 있다 */
    allowTopUp?: boolean;
    /**
     * 칸별 금액 (회원 우선, 달은 이른 순). 있으면 단가·`distributeAmount` 대신 이 금액을 쓰고 월납으로 기록한다.
     * 0원인 칸은 만들지 않는다.
     */
    amounts?: number[];
    /**
     * 칸별 같은 달 한도 (`amounts`와 같은 순서). 값이 없는 칸은 그 회원의 `resolve.perMemberPerMonth`다.
     * 일반 단가가 해마다 다를 수 있어 회원이 아니라 칸마다 둔다.
     */
    topUpLimits?: number[];
  }
): Promise<void> {
  const {
    recordId,
    memberIds,
    resolve,
    confirmedById,
    distributeAmount,
    amounts,
    topUpLimits,
  } = params;
  const selections = [...params.selections].sort(
    (a, b) => monthIndex(a) - monthIndex(b)
  );

  const guarded = await tx.paymentRecord.updateMany({
    where: { id: recordId, status: 'MATCHED' },
    data: {
      status: 'CONFIRMED',
      errorReason: null,
      needsReview: false,
      reviewReason: null,
    },
  });
  if (guarded.count === 0) {
    throw new ConfirmConflictError(ALREADY_PROCESSED_MESSAGE);
  }

  // 같은 회원의 확정이 겹치지 않게 회원 행을 잠근다 (id 순서로 잠가 서로 기다리다 멈추지 않게).
  const lockIds = [...memberIds].sort((a, b) => a - b);
  await tx.$queryRaw`SELECT "id" FROM "ClubMember" WHERE "id" = ANY(${lockIds}::int[]) ORDER BY "id" FOR UPDATE`;
  const existing = await tx.membershipPayment.findMany({
    where: {
      clubMemberId: { in: memberIds },
      year: { in: [...new Set(selections.map((ym) => ym.year))] },
    },
    select: {
      clubMemberId: true,
      year: true,
      month: true,
      amount: true,
      period: true,
    },
  });
  const paidSoFar = (memberId: number, ym: YM) =>
    existing.filter(
      (paid) =>
        paid.clubMemberId === memberId &&
        paid.year === ym.year &&
        paid.month === ym.month
    );

  const evenShares =
    distributeAmount === undefined
      ? null
      : splitEvenly(distributeAmount, memberIds.length * selections.length);
  for (let i = 0; i < memberIds.length; i++) {
    for (let s = 0; s < selections.length; s++) {
      const slot = i * selections.length + s;
      const amount = amounts
        ? (amounts[slot] ?? 0)
        : evenShares
          ? evenShares[slot]
          : resolve.perMemberPerMonth[i] +
            (s === 0 ? resolve.firstMonthExtraPerMember[i] : 0);
      if (amount === 0) continue;

      const already = paidSoFar(memberIds[i], selections[s]);
      // 연납 달은 채우지 않는다 (금액을 비교하지 않는 달이다)
      const fillsShortfall =
        params.allowTopUp === true &&
        already.every((paid) => paid.period !== 'ANNUAL') &&
        already.reduce((sum, paid) => sum + paid.amount, 0) + amount <=
          (topUpLimits?.[slot] ?? resolve.perMemberPerMonth[i]);
      if (already.length > 0 && !fillsShortfall) {
        throw new ConfirmConflictError(
          `그사이 이미 납부된 월이 있습니다: ${selections[s].year}년 ${selections[s].month}월`
        );
      }

      await tx.membershipPayment.create({
        data: {
          clubMemberId: memberIds[i],
          paymentRecordId: recordId,
          year: selections[s].year,
          month: selections[s].month,
          amount,
          // 칸별로 정하거나 고르게 나눈 금액은 연납 단가가 아니다
          period: amounts || evenShares ? 'MONTHLY' : resolve.period,
          confirmedById,
        },
      });
    }
  }
}

/** 핸들러가 한 번 부르는 조회. 클럽의 단가·부부·의무·납부·면제를 읽어 온다 */
export async function loadPlannerContext(
  prisma: PrismaClient,
  clubId: number
): Promise<PlannerContext> {
  const [
    feeTypes,
    coupleHistories,
    coupleGroups,
    members,
    leaves,
    payments,
    exemptions,
  ] = await Promise.all([
    prisma.feeType.findMany({
      where: { clubId, isActive: true },
      select: {
        name: true,
        rates: { select: { year: true, period: true, amount: true } },
      },
    }),
    prisma.coupleHistory.findMany({
      where: { clubId },
      select: {
        clubMemberId: true,
        partnerClubMemberId: true,
        startedAt: true,
        endedAt: true,
      },
    }),
    prisma.coupleGroup.findMany({
      where: { clubId },
      select: { members: { select: { clubMemberId: true } } },
    }),
    prisma.clubMember.findMany({
      where: { clubId },
      select: { id: true, feeObligationStartAt: true, leftAt: true },
    }),
    prisma.memberLeave.findMany({
      where: { clubMember: { clubId } },
      select: {
        clubMemberId: true,
        startYear: true,
        startMonth: true,
        endYear: true,
        endMonth: true,
      },
    }),
    prisma.membershipPayment.findMany({
      where: { clubMember: { clubId } },
      select: {
        clubMemberId: true,
        year: true,
        month: true,
        amount: true,
        period: true,
      },
    }),
    prisma.feeExemption.findMany({
      where: { clubMember: { clubId } },
      select: {
        clubMemberId: true,
        year: true,
        startMonth: true,
        endMonth: true,
      },
    }),
  ]);

  const ratesByYear = new Map<number, FeeRateSettings>();
  const rateYears = new Set(
    feeTypes.flatMap((type) => type.rates.map((rate) => rate.year))
  );
  for (const year of rateYears) {
    const settings = feeRateSettingsFromTypes(feeTypes, year);
    if (settings) ratesByYear.set(year, settings);
  }

  const leaveMap = new Map<number, LeavePeriod[]>();
  for (const { clubMemberId, ...period } of leaves) {
    leaveMap.set(clubMemberId, [...(leaveMap.get(clubMemberId) ?? []), period]);
  }

  const paidByMember = new Map<number, PaidMonth[]>();
  for (const { clubMemberId, ...paid } of payments) {
    paidByMember.set(clubMemberId, [
      ...(paidByMember.get(clubMemberId) ?? []),
      paid,
    ]);
  }

  const exemptionsByMember = new Map<number, ExemptionPeriod[]>();
  for (const { clubMemberId, ...period } of exemptions) {
    exemptionsByMember.set(clubMemberId, [
      ...(exemptionsByMember.get(clubMemberId) ?? []),
      period,
    ]);
  }

  return {
    ratesByYear,
    coupleHistories,
    coupleGroups,
    memberStartAtMap: new Map(
      members.map((member) => [member.id, member.feeObligationStartAt])
    ),
    memberLeftAtMap: new Map(
      members.map((member) => [member.id, member.leftAt])
    ),
    leaveMap,
    paidByMember,
    exemptionsByMember,
  };
}
