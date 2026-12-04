import { z } from 'zod';

const INVALID = '잘못된 요청입니다';

// 모양만 본다. 직책·영역 목록 검사는 핸들러가 한다.
export const updateMemberAccessSchema = z.object(
  {
    position: z
      .string({ invalid_type_error: INVALID, required_error: INVALID })
      .max(20, '직책은 20자 이내로 입력해주세요')
      .nullable(),
    isAdmin: z.boolean({
      invalid_type_error: INVALID,
      required_error: INVALID,
    }),
    permissions: z.array(
      z.string({ invalid_type_error: INVALID, required_error: INVALID }),
      { invalid_type_error: INVALID, required_error: INVALID }
    ),
  },
  { invalid_type_error: INVALID, required_error: INVALID }
);

export type UpdateMemberAccessSchema = z.infer<typeof updateMemberAccessSchema>;
