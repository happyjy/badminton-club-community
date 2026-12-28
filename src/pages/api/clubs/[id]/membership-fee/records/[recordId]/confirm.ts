import { NextApiRequest, NextApiResponse } from 'next';

import { authorizeClubPermission } from '@/lib/clubAuth';
import {
  applyPlan,
  ConfirmConflictError,
  isObligatedForAll,
  loadPlannerContext,
  planRecord,
  ratesForYear,
} from '@/lib/membership-fee/confirmPlanner';
import { monthExpectation } from '@/lib/membership-fee/expectedAmount';
import { fillInOrder, fillSlots } from '@/lib/membership-fee/feeAllocation';
import { splitEvenly } from '@/lib/membership-fee/feeAmountResolver';
import { feeAmountOf } from '@/lib/membership-fee/transactionClassifier';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/session';
import { paymentConfirmSchema } from '@/schemas/membership-fee.schema';

type YM = { year: number; month: number };

const monthIndex = (ym: YM) => ym.year * 12 + ym.month;

/** 고를 수 없는 달을 이른 달부터 한 번씩 적는다 */
const alreadyPaidMessage = (months: YM[]) =>
  `이미 납부된 월이 있습니다: ${[
    ...new Map(
      [...months]
        .sort((a, b) => monthIndex(a) - monthIndex(b))
        .map((ym) => [monthIndex(ym), `${ym.year}년 ${ym.month}월`])
    ).values(),
  ].join(', ')}`;

export default withAuth(async function handler(
  req: NextApiRequest & { user: { id: number } },
  res: NextApiResponse
) {
  if (req.method !== 'POST') {
    return res.status(405).json({
      error: '허용되지 않는 메소드입니다',
      status: 405,
    });
  }

  const { id: clubId, recordId } = req.query;

  if (!clubId || typeof clubId !== 'string') {
    return res.status(400).json({
      error: '클럽 ID가 필요합니다',
      status: 400,
    });
  }

  if (!recordId || typeof recordId !== 'string') {
    return res.status(400).json({
      error: '레코드 ID가 필요합니다',
      status: 400,
    });
  }

  const clubIdNumber = Number(clubId);

  // 회비 정산 영역 확인
  const actor = await authorizeClubPermission(
    res,
    req.user.id,
    clubIdNumber,
    'MEMBERSHIP_FEE'
  );
  if (!actor) return;

  try {
    const body = req.body;
    if (!body || typeof body !== 'object') {
      return res.status(400).json({
        error: '요청 본문(year, months)이 필요합니다',
        status: 400,
      });
    }

    const parseResult = paymentConfirmSchema.safeParse(body);

    if (!parseResult.success) {
      const firstError = parseResult.error.errors[0];
      const message =
        firstError?.message === 'Required'
          ? 'year(연도)와 months(월 배열) 또는 selections를 입력해주세요'
          : (firstError?.message ?? '입력값을 확인해주세요');
      return res.status(400).json({
        error: message,
        status: 400,
      });
    }

    const data = parseResult.data;
    const selections: { year: number; months: number[] }[] =
      'selections' in data &&
      Array.isArray(data.selections) &&
      data.selections.length > 0
        ? data.selections
        : [
            {
              year: (data as { year: number; months: number[] }).year,
              months: (data as { year: number; months: number[] }).months,
            },
          ];

    // 레코드 조회 (다중 매칭 회원 포함)
    const record = await prisma.paymentRecord.findFirst({
      where: {
        id: recordId,
        clubId: clubIdNumber,
      },
      include: {
        matchedMembers: {
          include: {
            clubMember: { select: { id: true } },
          },
        },
      },
    });

    if (!record) {
      return res.status(404).json({
        error: '입금 내역을 찾을 수 없습니다',
        status: 404,
      });
    }

    const memberIds =
      record.matchedMembers?.length > 0
        ? record.matchedMembers.map((m) => m.clubMemberId)
        : record.matchedMemberId
          ? [record.matchedMemberId]
          : [];

    if (memberIds.length === 0) {
      return res.status(400).json({
        error: '매칭된 회원이 없습니다',
        status: 400,
      });
    }

    if (record.status === 'CONFIRMED') {
      return res.status(400).json({
        error: '이미 확정된 입금 내역입니다',
        status: 400,
      });
    }

    if (record.status === 'SKIPPED') {
      return res.status(400).json({
        error: '건너뛴 입금 내역입니다. 건너뛰기를 해제한 뒤 확정해주세요',
        status: 400,
      });
    }

    if (record.kind !== 'FEE') {
      return res.status(400).json({
        error: '회비가 아닌 입금입니다. 분류를 회비로 바꾼 뒤 확정해주세요',
        status: 400,
      });
    }

    // 고른 연·월 (겹친 달은 한 번만, 이른 달부터)
    const requested = [
      ...new Map(
        selections
          .flatMap((selection) =>
            selection.months.map((month) => ({ year: selection.year, month }))
          )
          .map((ym) => [ym.year * 12 + ym.month, ym] as const)
      ).values(),
    ].sort((a, b) => a.year * 12 + a.month - (b.year * 12 + b.month));

    const ctx = await loadPlannerContext(prisma, clubIdNumber);

    const notObligated = requested.find(
      (ym) => !isObligatedForAll(ctx, memberIds, ym)
    );
    if (notObligated) {
      return res.status(400).json({
        error: `${notObligated.year}년 ${notObligated.month}월은 해당 회원의 회비 의무 기간이 아닙니다 (가입 시기·휴회 확인)`,
        status: 400,
      });
    }

    // 단가와 개월 수는 업로드·일괄 확정과 같은 함수로 판정한다
    const plan = planRecord(ctx, {
      memberIds,
      transactionDate: record.transactionDate,
      amount: record.amount,
      nonFeeAmount: record.nonFeeAmount,
      monthHints: null,
      matchConfidence: null,
    });
    if (plan.error) {
      return res.status(400).json({ error: plan.error, status: 400 });
    }

    const feeAmount = feeAmountOf(record);
    const { resolve } = plan;

    /**
     * 고른 달에 넣을 금액:
     * - 연납 금액 → 12개월이면 연납 단가 그대로, 다른 달 수면 받은 금액을 고르게 나눈다.
     *   이미 납부가 있는 달은 고를 수 없다.
     * - 월납 → 고른 달을 앞에서부터 그 달 한도까지 채우고, 다 채우고 남는 금액은 초과 입금으로 남긴다 (스펙 5.3).
     *   한도는 부부 입금이면 회원별 부부 몫, 그 밖에는 칸의 해의 일반 월 단가다.
     *   부부 몫인 달처럼 내야 할 금액이 한도보다 작으면, 고른 달을 모두 내야 할 금액까지 먼저 채운다.
     */
    let write: Pick<
      Parameters<typeof applyPlan>[1],
      'distributeAmount' | 'allowTopUp' | 'amounts' | 'topUpLimits'
    >;
    let overpay = 0;
    if (resolve.period === 'ANNUAL') {
      const requestedIndexes = new Set(requested.map(monthIndex));
      const alreadyPaid = memberIds.flatMap((memberId) =>
        (ctx.paidByMember.get(memberId) ?? []).filter((paid) =>
          requestedIndexes.has(monthIndex(paid))
        )
      );
      if (alreadyPaid.length > 0) {
        return res
          .status(400)
          .json({ error: alreadyPaidMessage(alreadyPaid), status: 400 });
      }
      write =
        requested.length === resolve.monthCount
          ? {}
          : { distributeAmount: feeAmount };
    } else {
      if (!resolve.isCoupleRate) {
        const noRate = requested.find((ym) => !ratesForYear(ctx, ym.year));
        if (noRate) {
          return res.status(400).json({
            error: `${noRate.year}년 회비 설정이 없습니다`,
            status: 400,
          });
        }
      }
      const expectationOf = (memberIndex: number, ym: YM) =>
        // 위에서 고른 달의 해마다 단가가 있는지 확인했다 (없을 때만 null이다)
        monthExpectation(ctx, memberIds[memberIndex], ym)!;
      const slots = fillSlots({
        memberIds,
        selections: requested,
        paidByMember: ctx.paidByMember,
        limitOf: (memberIndex, ym) =>
          resolve.isCoupleRate
            ? resolve.perMemberPerMonth[memberIndex]
            : expectationOf(memberIndex, ym).cap,
        // 부부 입금은 한도가 곧 부부 몫이라 내야 할 금액을 따로 주지 않는다
        dueOf: resolve.isCoupleRate
          ? undefined
          : (memberIndex, ym) => expectationOf(memberIndex, ym).due,
      });

      // 이미 다 낸 달은 고를 수 없다. 부부 몫인 달은 한도(일반 월 단가)에 자리가 남아도
      // 앞서 낸 금액이 내야 할 금액(부부 몫)에 닿았으면 다 낸 달이다 (직접 추가와 같은 규칙).
      // 이번 확정 안에서 빈 부부 몫 달을 한도까지 채우는 것(fillInOrder 3·4단계)은 그대로 둔다.
      const full = slots.filter(
        (slot) =>
          slot.hasAnnual ||
          slot.room <= 0 ||
          (slot.monthlySum > 0 && slot.dueRoom <= 0)
      );
      if (full.length > 0) {
        return res.status(400).json({
          error: alreadyPaidMessage(full.map((slot) => slot.ym)),
          status: 400,
        });
      }

      const fill = fillInOrder(splitEvenly(feeAmount, memberIds.length), slots);
      const empty = slots.find((_, k) => fill.amounts[k] === 0);
      if (empty) {
        return res.status(400).json({
          error: `고른 달이 많습니다: ${empty.ym.year}년 ${empty.ym.month}월에 넣을 금액이 없습니다`,
          status: 400,
        });
      }
      // 남는 회비는 회비가 아닌 금액이 없을 때만 초과 입금으로 적는다 (같은 자리를 쓴다).
      // 회비가 아닌 금액을 뗀 건이 앞서 낸 달을 채우고도 남으면 남는 금액이 어디에도 적히지 않으므로,
      // 그 달을 넘치게 채우는 것으로 보고 이미 납부된 달로 거절한다.
      if (fill.leftover > 0 && record.nonFeeAmount > 0) {
        const toppedUp = slots.filter((slot) => slot.monthlySum > 0);
        if (toppedUp.length > 0) {
          return res.status(400).json({
            error: alreadyPaidMessage(toppedUp.map((slot) => slot.ym)),
            status: 400,
          });
        }
      }
      write = {
        amounts: fill.amounts,
        allowTopUp: true,
        topUpLimits: slots.map((slot) => slot.limit),
      };
      overpay = fill.leftover;
    }

    const result = await prisma.$transaction(async (tx) => {
      // 단건 확정은 대기·에러 상태에서도 할 수 있다 (사람이 회원과 달을 직접 골랐다)
      await tx.paymentRecord.updateMany({
        where: { id: record.id, status: { in: ['PENDING', 'ERROR'] } },
        data: { status: 'MATCHED' },
      });
      await applyPlan(tx, {
        recordId: record.id,
        memberIds,
        selections: requested,
        resolve,
        confirmedById: actor.id,
        ...write,
      });

      const updatedRecord = await tx.paymentRecord.update({
        where: { id: record.id },
        data:
          overpay > 0 && record.nonFeeAmount === 0
            ? { nonFeeAmount: overpay, nonFeeKind: 'OVERPAY' }
            : {},
        include: {
          matchedMember: {
            select: { id: true, name: true },
          },
          matchedMembers: {
            include: {
              clubMember: { select: { id: true, name: true } },
            },
          },
          payments: true,
        },
      });

      return { record: updatedRecord, payments: updatedRecord.payments };
    });

    return res.status(200).json({
      data: result,
      status: 200,
      message: '입금이 확정되었습니다',
    });
  } catch (error) {
    // 판정과 저장 사이에 다른 요청이 먼저 처리했다. 서버 오류가 아니다.
    if (error instanceof ConfirmConflictError) {
      return res.status(400).json({ error: error.message, status: 400 });
    }
    console.error('Error confirming payment:', error);
    return res.status(500).json({
      error: '입금 확정 처리 중 오류가 발생했습니다',
      status: 500,
    });
  }
});
