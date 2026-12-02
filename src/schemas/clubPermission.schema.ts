import { z } from 'zod';

// 모양만 본다. 직책·영역 목록 검사는 핸들러가 한다.
export const updateMemberAccessSchema = z.object({
  position: z.string().max(20).nullable(),
  isAdmin: z.boolean(),
  permissions: z.array(z.string()),
});

export type UpdateMemberAccessSchema = z.infer<typeof updateMemberAccessSchema>;
