import { NextApiRequest, NextApiResponse } from 'next';

import { authorizeClubPermission } from '@/lib/clubAuth';
import { buildFeeStatusWorkbook } from '@/lib/membership-fee/exportWorkbook';
import { loadFeeStatusExport } from '@/lib/membership-fee/feeStatusExport';
import { kstYearMonth } from '@/lib/membership-fee/kst';
import { loadMonthlyFeeSummary } from '@/lib/membership-fee/monthlyFeeSummaryLoader';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/session';

/**
 * GET: 연간 월회비 납부현황표와 월별 회비 시트를 엑셀 파일 하나로 내려 준다 (관리자).
 * 성공하면 JSON이 아니라 파일 본문을 보낸다. 실패 응답은 다른 API와 같은 `{ error, status }`다.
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

  const { id: clubId, year: yearQuery } = req.query;

  if (!clubId || typeof clubId !== 'string') {
    return res.status(400).json({
      error: '클럽 ID가 필요합니다',
      status: 400,
    });
  }
  const clubIdNumber = Number(clubId);

  const now = new Date();
  const year =
    yearQuery === undefined ? kstYearMonth(now).year : Number(yearQuery);
  if (!Number.isInteger(year) || year < 2020 || year > 2100) {
    return res.status(400).json({
      error: '연도가 올바르지 않습니다',
      status: 400,
    });
  }

  const actor = await authorizeClubPermission(
    res,
    req.user.id,
    clubIdNumber,
    'MEMBERSHIP_FEE'
  );
  if (!actor) return;

  try {
    const { rows, asOf, stamp, manualPayments } = await loadFeeStatusExport(
      prisma,
      clubIdNumber,
      year,
      now
    );
    const monthly = await loadMonthlyFeeSummary(prisma, {
      clubId: clubIdNumber,
      year,
      now,
      rows,
      manualPayments,
    });
    const buffer = await buildFeeStatusWorkbook({
      year,
      asOf,
      rows,
      monthly,
    });

    const fileName = `회비납부현황_${year}_${stamp}.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`
    );
    return res.status(200).send(buffer);
  } catch (error) {
    console.error('Error exporting fee status:', error);
    return res.status(500).json({
      error: '납부현황 내보내기 중 오류가 발생했습니다',
      status: 500,
    });
  }
});
