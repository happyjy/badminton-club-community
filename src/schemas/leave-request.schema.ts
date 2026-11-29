import { z } from 'zod';

export const leaveRequestCreateSchema = z.object({
  start: z.string({
    required_error: '시작 연월을 골라주세요',
    invalid_type_error: '연월을 확인해주세요',
  }),
  end: z.string({
    required_error: '끝나는 연월을 골라주세요',
    invalid_type_error: '연월을 확인해주세요',
  }),
  reason: z
    .string({
      required_error: '사유를 입력해주세요',
      invalid_type_error: '사유를 입력해주세요',
    })
    .trim()
    .min(1, '사유를 입력해주세요')
    .max(50, '사유는 50자까지 쓸 수 있습니다'),
});
export type LeaveRequestCreateSchema = z.infer<typeof leaveRequestCreateSchema>;

export const leaveRequestRejectSchema = z.object({
  reason: z
    .string({
      required_error: '거절 사유를 입력해주세요',
      invalid_type_error: '거절 사유를 입력해주세요',
    })
    .trim()
    .min(1, '거절 사유를 입력해주세요')
    .max(100, '거절 사유는 100자까지 쓸 수 있습니다'),
});
export type LeaveRequestRejectSchema = z.infer<typeof leaveRequestRejectSchema>;
