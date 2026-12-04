import { getBaseUrl } from '@/constants/urls';
import { sendLeaveRequestEmail } from '@/lib/email';
import { generateLeaveRequestEmailTemplate } from '@/lib/email/templates/leaveRequest';

import { formatLeaveRange, leaveMonthCount } from './leaveRequest';

import type { YearMonth } from './leaveRequest';
import type { PrismaClient } from '@prisma/client';

/**
 * 회원이 휴회를 신청하면 회비 정산 권한자(승인 상태) 모두에게 메일을 보낸다. 관리자인지는 보지 않는다.
 * 신청 자체는 이미 저장된 뒤이므로 어떤 실패도 던지지 않고 로그만 남긴다.
 */
export async function notifyLeaveRequested({
  prisma,
  host,
  clubId,
  requesterClubMemberId,
  memberName,
  start,
  end,
  reason,
  paidCount,
}: {
  prisma: PrismaClient;
  host: string | undefined;
  clubId: number;
  requesterClubMemberId: number;
  memberName: string;
  start: YearMonth;
  end: YearMonth;
  reason: string;
  paidCount: number;
}): Promise<void> {
  try {
    const [club, feeManagers] = await Promise.all([
      prisma.club.findUnique({
        where: { id: clubId },
        select: { name: true },
      }),
      prisma.clubMember.findMany({
        where: {
          clubId,
          status: 'APPROVED',
          permissions: { has: 'MEMBERSHIP_FEE' },
        },
        select: { id: true, user: { select: { email: true } } },
      }),
    ]);

    const emails = feeManagers
      .filter((manager) => manager.id !== requesterClubMemberId)
      .map((manager) => manager.user?.email?.trim())
      .filter((email): email is string => !!email);
    const recipients = Array.from(new Set(emails));
    if (recipients.length === 0) return;

    const clubName = club?.name ?? '';
    const url = `${getBaseUrl(host)}/clubs/${clubId}/membership-fee/leave-requests`;

    await sendLeaveRequestEmail({
      recipients,
      subject: `[${clubName}] ${memberName}님이 휴회를 신청했습니다`,
      html: generateLeaveRequestEmailTemplate({
        clubName,
        memberName,
        range: formatLeaveRange(start, end),
        months: leaveMonthCount(start, end),
        reason,
        paidCount,
        url,
      }),
    });
  } catch (error) {
    console.error('Error in notifyLeaveRequested:', error);
  }
}
