import { GuestPost } from '@prisma/client';
import { NextApiRequest } from 'next';
import { createTransport } from 'nodemailer';

import { getBaseUrl } from '@/constants/urls';
import { prisma } from '@/lib/prisma';
import { getGuestPageStrategyByPostType } from '@/strategies/GuestPageStrategy';

import { generateGuestApplicationEmailTemplate } from './email/templates/guestApplication';

const transporter = createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASSWORD,
  },
});

export async function sendGuestApplicationEmail({
  req,
  application,
  writer,
}: {
  req: NextApiRequest;
  application: GuestPost;
  writer: string | null;
}) {
  const url = `${getBaseUrl(req.headers.host)}/clubs/${application.clubId}/guest/${application.id}`;

  // 유니크한 식별자 생성
  const timestamp = Date.now();
  const uniqueId = `${application.id}-${timestamp}`;

  // Gmail은 '+' 이후의 문자를 무시하므로 이를 활용
  const fromEmail = process.env.EMAIL_USER?.replace('@', `+guest${uniqueId}@`);

  // 클럽의 이메일 수신자 목록 가져오기
  const clubSettings = await prisma.clubCustomSettings.findUnique({
    where: {
      clubId: application.clubId,
    },
    select: {
      emailRecipients: true,
    },
  });

  // 이메일 수신자 목록이 없는 경우 기본 이메일 사용
  const recipients = clubSettings?.emailRecipients;

  if (!recipients) return;

  // 가입 문의도 이 메일을 쓰므로 "게스트로 초대"라고 단정하면 안 된다.
  const strategy = getGuestPageStrategyByPostType(application.postType);
  const subjectBody =
    application.postType === 'JOIN_INQUIRY_REQUEST'
      ? `${application.name}님이 가입을 문의했습니다.`
      : writer
        ? `${writer}님이 ${application.name}님을 게스트로 초대합니다.`
        : `${application.name}님을 게스트로 초대합니다.`;

  const mailOptions = {
    from: `"배드민턴 클럽 커뮤니티" <${fromEmail}>`,
    to: recipients.join(', '),
    subject: `배드민턴 클럽 ${strategy.getPageTitle()}: ` + subjectBody,
    // 확실히 스레드가 끊어지도록 하기 위한 추가 헤더
    headers: {
      'X-Entity-Ref-ID': uniqueId,
      'X-Transaction-ID': uniqueId,
    },
    html: generateGuestApplicationEmailTemplate(application, url),
  };

  try {
    await transporter.sendMail(mailOptions);
  } catch (error) {
    console.error('이메일 전송 중 오류 발생:', error);
    throw error;
  }
}

/**
 * 휴회 신청 알림을 받는 사람마다 한 통씩 보낸다.
 * 서로의 주소가 보이지 않게 하고, 한 명이 실패해도 나머지는 보낸다.
 * 실패가 있으면 건수만 담아 던진다(주소는 남기지 않는다).
 */
export async function sendLeaveRequestEmail({
  recipients,
  subject,
  html,
}: {
  recipients: string[];
  subject: string;
  html: string;
}): Promise<void> {
  const results = await Promise.allSettled(
    recipients.map((to) =>
      transporter.sendMail({
        from: process.env.EMAIL_USER,
        to,
        subject,
        html,
      })
    )
  );

  const failed = results.filter((r) => r.status === 'rejected').length;
  if (failed > 0) {
    throw new Error(
      `휴회 신청 알림 메일 전송 실패: ${failed}/${recipients.length}건`
    );
  }
}
