import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockSendMail = jest.fn<(options: unknown) => Promise<void>>();
jest.mock('nodemailer', () => ({
  createTransport: () => ({
    sendMail: (options: unknown) => mockSendMail(options),
  }),
}));
jest.mock('@/lib/prisma', () => ({ prisma: {} }));

import { sendLeaveRequestEmail } from './email';

describe('sendLeaveRequestEmail', () => {
  beforeEach(() => {
    mockSendMail.mockReset();
    mockSendMail.mockResolvedValue(undefined);
  });

  it('받는 사람마다 한 통씩 보낸다', async () => {
    await sendLeaveRequestEmail({
      recipients: ['a@example.com', 'b@example.com'],
      subject: '제목',
      html: '<p>본문</p>',
    });

    expect(mockSendMail).toHaveBeenCalledTimes(2);
    const calls = mockSendMail.mock.calls.map(
      ([options]) =>
        options as { from?: string; to: string; subject: string; html: string }
    );
    expect(calls.map((c) => c.to)).toEqual(['a@example.com', 'b@example.com']);
    calls.forEach((c) => {
      expect(c.from).toBe(process.env.EMAIL_USER);
      expect(c.subject).toBe('제목');
      expect(c.html).toBe('<p>본문</p>');
    });
  });

  it('한 명이 실패해도 나머지는 보내고, 실패 건수를 담아 던진다', async () => {
    mockSendMail.mockRejectedValueOnce(new Error('smtp 실패'));

    const result = sendLeaveRequestEmail({
      recipients: ['a@example.com', 'b@example.com'],
      subject: '제목',
      html: '본문',
    });

    await expect(result).rejects.toThrow('1/2');
    expect(mockSendMail).toHaveBeenCalledTimes(2);
    await result.catch((error: Error) => {
      expect(error.message).not.toContain('@');
    });
  });
});
