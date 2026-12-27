import { NextApiRequest, NextApiResponse } from 'next';

import { authorizeClubPermission } from '@/lib/clubAuth';
import { loadPlannerContext } from '@/lib/membership-fee/confirmPlanner';
import { isMonthExempt } from '@/lib/membership-fee/exemption';
import { monthExpectation } from '@/lib/membership-fee/expectedAmount';
import {
  isMonthObligated,
  type LeavePeriod,
} from '@/lib/membership-fee/feeObligation';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/session';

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

  const { id: clubId, year: yearQuery, month: monthQuery } = req.query;

  if (!clubId || typeof clubId !== 'string') {
    return res.status(400).json({
      error: '클럽 ID가 필요합니다',
      status: 400,
    });
  }

  const clubIdNumber = Number(clubId);
  const year = yearQuery ? Number(yearQuery) : new Date().getFullYear();
  const month = monthQuery ? Number(monthQuery) : new Date().getMonth() + 1;

  // 회비 정산 영역 확인
  const actor = await authorizeClubPermission(
    res,
    req.user.id,
    clubIdNumber,
    'MEMBERSHIP_FEE'
  );
  if (!actor) return;

  try {
    // 클럽 회원 조회 (APPROVED 상태만, 회비 의무 시작일 포함). 회비 대상 아님(코치 등)은 뺀다.
    const clubMembers = await prisma.clubMember.findMany({
      where: {
        clubId: clubIdNumber,
        status: 'APPROVED',
        feeExcluded: false,
      },
      select: {
        id: true,
        name: true,
        phoneNumber: true,
        feeObligationStartAt: true,
      },
    });

    // 그 달이 면제 기간에 드는 회원 (연중에 면제가 된 회원은 그 전 달까지 미납 대상)
    const exemptions = await prisma.feeExemption.findMany({
      where: {
        clubMember: { clubId: clubIdNumber },
        year,
      },
      select: {
        clubMemberId: true,
        year: true,
        startMonth: true,
        endMonth: true,
      },
    });

    const exemptedMemberIds = new Set(
      exemptions
        .filter((period) => isMonthExempt([period], year, month))
        .map((period) => period.clubMemberId)
    );

    // 해당 연도와 겹치는 휴회 기간 조회 (회원별)
    const memberIds = clubMembers.map((m) => m.id);
    const leavesRaw = await prisma.memberLeave.findMany({
      where: {
        clubMemberId: { in: memberIds },
        startYear: { lte: year },
        OR: [{ endYear: null }, { endYear: { gte: year } }],
      },
    });
    const leaveMap = new Map<number, LeavePeriod[]>();
    leavesRaw.forEach((row) => {
      const list = leaveMap.get(row.clubMemberId) ?? [];
      list.push({
        startYear: row.startYear,
        startMonth: row.startMonth,
        endYear: row.endYear ?? undefined,
        endMonth: row.endMonth ?? undefined,
      });
      leaveMap.set(row.clubMemberId, list);
    });

    // 부부 그룹 조회
    const coupleGroups = await prisma.coupleGroup.findMany({
      where: { clubId: clubIdNumber },
      include: {
        members: {
          include: {
            clubMember: {
              select: { id: true, name: true },
            },
          },
        },
      },
    });

    // 부부 그룹 매핑 — clubMemberId → coupleGroupId
    const memberToCoupleGroup = new Map<number, number>();

    coupleGroups.forEach((group) => {
      group.members.forEach((m) => {
        memberToCoupleGroup.set(m.clubMemberId, group.id);
      });
    });

    // 해당 월 납부 내역 조회
    const payments = await prisma.membershipPayment.findMany({
      where: {
        clubMember: { clubId: clubIdNumber },
        year,
        month,
      },
      select: {
        clubMemberId: true,
        amount: true,
        period: true,
      },
    });

    // 연납으로 낸 달은 금액을 비교하지 않는다. 월납은 합이 내야 할 금액에 차는지 본다.
    const annualPaidIds = new Set<number>();
    const monthlyPaidSum = new Map<number, number>();
    payments.forEach((p) => {
      if (p.period === 'ANNUAL') {
        annualPaidIds.add(p.clubMemberId);
        return;
      }
      monthlyPaidSum.set(
        p.clubMemberId,
        (monthlyPaidSum.get(p.clubMemberId) ?? 0) + p.amount
      );
    });
    const paidMemberIds = new Set(payments.map((p) => p.clubMemberId));
    const expectation = await loadPlannerContext(prisma, clubIdNumber);

    // 미납 회원 목록 생성 — 부부도 본인 기준으로 의무·납부 판단
    const unpaidMembers: Array<{
      id: number;
      name: string | null;
      phoneNumber: string;
      type: 'regular' | 'couple';
      partnerName?: string | null;
      /** 덜 낸 경우 남은 금액. 그 달에 낸 돈이 없으면 null */
      shortfall: number | null;
    }> = [];

    clubMembers.forEach((member) => {
      // 그 달이 면제인 회원 제외
      if (exemptedMemberIds.has(member.id)) return;

      // 해당 연·월에 회비 의무 없으면 미납 목록에서 제외 (가입 시기·휴회 반영)
      const leavePeriodsMember = leaveMap.get(member.id) ?? [];
      if (
        !isMonthObligated(
          year,
          month,
          member.feeObligationStartAt,
          leavePeriodsMember
        )
      )
        return;

      // 이미 다 낸 회원 제외. 덜 낸 회원은 남은 금액과 함께 목록에 둔다.
      let shortfall: number | null = null;
      if (paidMemberIds.has(member.id)) {
        if (annualPaidIds.has(member.id)) return;
        const due = monthExpectation(expectation, member.id, {
          year,
          month,
        })?.due;
        const paid = monthlyPaidSum.get(member.id) ?? 0;
        if (due == null || paid >= due) return;
        shortfall = due - paid;
      }

      const coupleGroupId = memberToCoupleGroup.get(member.id);
      const coupleGroup = coupleGroupId
        ? coupleGroups.find((g) => g.id === coupleGroupId)
        : null;
      const partnerMember = coupleGroup?.members.find(
        (m) => m.clubMemberId !== member.id
      );

      unpaidMembers.push({
        id: member.id,
        name: member.name,
        phoneNumber: member.phoneNumber,
        type: coupleGroupId ? 'couple' : 'regular',
        partnerName: partnerMember?.clubMember.name ?? null,
        shortfall,
      });
    });

    // 이름순 정렬
    unpaidMembers.sort((a, b) =>
      (a.name || '').localeCompare(b.name || '', 'ko-KR')
    );

    return res.status(200).json({
      data: {
        year,
        month,
        unpaidMembers,
        totalUnpaid: unpaidMembers.length,
      },
      status: 200,
      message: '미납 회원 목록을 불러왔습니다',
    });
  } catch (error) {
    console.error('Error fetching unpaid members:', error);
    return res.status(500).json({
      error: '미납 회원 조회 중 오류가 발생했습니다',
      status: 500,
    });
  }
});
