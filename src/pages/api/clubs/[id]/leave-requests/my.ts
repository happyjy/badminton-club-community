import { NextApiRequest, NextApiResponse } from 'next';

import { ClubAuthError, requireClubMember } from '@/lib/clubAuth';
import { DEFAULT_LEAVE_REQUEST_MAX_MONTHS } from '@/lib/membership-fee/leaveRequest';
import { toLeaveRequestItem } from '@/lib/membership-fee/leaveRequestLoader';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/session';
import type { MyLeaveRequests } from '@/types/leave-request.types';

/** GET: 내 휴회 신청 중 대기 전부와 거절 전부. 대기가 먼저 */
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
  if (!Number.isInteger(clubId) || clubId < 1) {
    return res.status(400).json({ error: '클럽 ID가 필요합니다', status: 400 });
  }

  try {
    const me = await requireClubMember(req.user.id, clubId);

    const [rows, settings] = await Promise.all([
      prisma.leaveRequest.findMany({
        where: {
          clubMemberId: me.id,
          status: { in: ['PENDING', 'REJECTED'] },
        },
      }),
      prisma.clubCustomSettings.findUnique({ where: { clubId } }),
    ]);

    const time = (date: Date | null) => (date ? date.getTime() : 0);
    const pending = rows
      .filter((r) => r.status === 'PENDING')
      .sort((a, b) => time(a.createdAt) - time(b.createdAt));
    const rejected = rows
      .filter((r) => r.status === 'REJECTED')
      .sort((a, b) => time(b.decidedAt) - time(a.decidedAt));

    const data: MyLeaveRequests = {
      requests: [...pending, ...rejected].map(toLeaveRequestItem),
      maxMonths:
        settings?.leaveRequestMaxMonths ?? DEFAULT_LEAVE_REQUEST_MAX_MONTHS,
    };
    return res.status(200).json({ data, status: 200, message: '조회했습니다' });
  } catch (error) {
    if (error instanceof ClubAuthError) {
      return res.status(error.status).json({
        error: error.message,
        status: error.status,
      });
    }
    console.error('Error in leave-requests/my:', error);
    return res.status(500).json({
      error: '처리 중 오류가 발생했습니다',
      status: 500,
    });
  }
});
