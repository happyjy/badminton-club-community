import { NextApiRequest, NextApiResponse } from 'next';

import { ClubAuthError, requireClubAdminRequest } from '@/lib/clubAuth';
import { prisma } from '@/lib/prisma';
import { feeSettingsSchema } from '@/schemas/membership-fee.schema';

const DEFAULT_LEAVE_REQUEST_MAX_MONTHS = 2;

// 클럽 회비 설정 관리: 회비 계좌와 휴회 신청 최대 개월 수
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== 'GET' && req.method !== 'PUT') {
    res.setHeader('Allow', ['GET', 'PUT']);
    return res.status(405).json({ error: '허용되지 않는 메소드입니다' });
  }

  const clubId = Number(req.query.id);
  if (!Number.isInteger(clubId) || clubId < 1) {
    return res.status(400).json({ error: '클럽 ID가 필요합니다' });
  }

  // 계좌 번호가 들어 있어 조회·저장 모두 클럽 임원만 할 수 있다.
  try {
    await requireClubAdminRequest(req, clubId);
  } catch (error) {
    if (error instanceof ClubAuthError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('Error checking fee settings permission:', error);
    return res.status(500).json({ error: 'Failed to check permission' });
  }

  if (req.method === 'GET') {
    try {
      const settings = await prisma.clubCustomSettings.findUnique({
        where: { clubId },
        select: { feeBankAccount: true, leaveRequestMaxMonths: true },
      });

      return res.status(200).json({
        feeBankAccount: settings?.feeBankAccount ?? null,
        leaveRequestMaxMonths:
          settings?.leaveRequestMaxMonths ?? DEFAULT_LEAVE_REQUEST_MAX_MONTHS,
      });
    } catch (error) {
      console.error('Error fetching fee settings:', error);
      return res.status(500).json({ error: 'Failed to fetch fee settings' });
    }
  }

  const parsed = feeSettingsSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.errors[0].message });
  }

  try {
    const { feeBankAccount, leaveRequestMaxMonths } = parsed.data;
    const settings = await prisma.clubCustomSettings.upsert({
      where: { clubId },
      update: { feeBankAccount, leaveRequestMaxMonths },
      create: { clubId, feeBankAccount, leaveRequestMaxMonths },
      select: { feeBankAccount: true, leaveRequestMaxMonths: true },
    });

    return res.status(200).json({
      feeBankAccount: settings.feeBankAccount,
      leaveRequestMaxMonths: settings.leaveRequestMaxMonths,
    });
  } catch (error) {
    console.error('Error updating fee settings:', error);
    return res.status(500).json({ error: 'Failed to update fee settings' });
  }
}
