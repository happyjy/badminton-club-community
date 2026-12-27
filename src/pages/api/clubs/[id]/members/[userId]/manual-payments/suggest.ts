import { NextApiRequest, NextApiResponse } from 'next';

import { authorizeClubPermission } from '@/lib/clubAuth';
import { loadPlannerContext } from '@/lib/membership-fee/confirmPlanner';
import { monthExpectation } from '@/lib/membership-fee/expectedAmount';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/session';

/**
 * GET ?year=&month=: 직접 추가할 달의 기본 금액 (관리자).
 * 덜 낸 달이면 남은 금액, 아니면 그 달에 내야 할 금액(부부 몫이면 부부 월 단가의 반, 아니면 일반 월 단가).
 * 연납이 있는 달은 금액을 비교하지 않는 달이라 덜 낸 달로 보지 않는다 (직접 추가도 그 달을 막는다).
 * 그 해 단가가 없으면 amount는 null.
 */
export default withAuth(async function handler(
  req: NextApiRequest & { user: { id: number } },
  res: NextApiResponse
) {
  if (req.method !== 'GET') {
    return res.status(405).json({
      error: '허용되지 않는 메소드입니다',
      status: 405,
    });
  }

  const clubId = Number(req.query.id);
  const userId = Number(req.query.userId);
  if (!Number.isFinite(clubId) || !Number.isFinite(userId)) {
    return res.status(400).json({
      error: '클럽 ID와 회원 ID가 필요합니다',
      status: 400,
    });
  }
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  ) {
    return res.status(400).json({
      error: '연월을 확인해주세요',
      status: 400,
    });
  }

  const actor = await authorizeClubPermission(
    res,
    req.user.id,
    clubId,
    'MEMBERSHIP_FEE'
  );
  if (!actor) return;

  try {
    const member = await prisma.clubMember.findUnique({
      where: { clubId_userId: { clubId, userId } },
    });
    if (!member) {
      return res.status(404).json({
        error: '회원을 찾을 수 없습니다',
        status: 404,
      });
    }

    const [ctx, paid] = await Promise.all([
      loadPlannerContext(prisma, clubId),
      prisma.membershipPayment.findMany({
        where: { clubMemberId: member.id, year, month },
        select: { amount: true, period: true },
      }),
    ]);
    const expected = monthExpectation(ctx, member.id, { year, month });
    const paidSum = paid.reduce((sum, row) => sum + row.amount, 0);
    const hasAnnual = paid.some((row) => row.period === 'ANNUAL');
    // 덜 낸 달이면 남은 금액, 아니면 그 달에 내야 할 금액
    const amount = expected
      ? !hasAnnual && paidSum > 0 && paidSum < expected.due
        ? expected.due - paidSum
        : expected.due
      : null;

    return res.status(200).json({
      data: {
        amount,
        isCouple: expected?.isCoupleShare ?? false,
      },
      status: 200,
      message: '기본 금액을 계산했습니다',
    });
  } catch (error) {
    console.error('Error in manual-payments/suggest:', error);
    return res.status(500).json({
      error: '처리 중 오류가 발생했습니다',
      status: 500,
    });
  }
});
