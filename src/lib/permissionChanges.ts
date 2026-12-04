import { normalizePermissions } from '@/constants/clubPermissions';
import { APPROVED_STATUS } from '@/lib/clubAuth';

import type { Prisma } from '@prisma/client';

export type MemberAccess = {
  role: string;
  position: string | null;
  permissions: readonly string[];
};

export type PermissionLogField = 'ROLE' | 'POSITION' | 'PERMISSION';

export interface PermissionLogEntry {
  field: PermissionLogField;
  before: string | null;
  after: string | null;
}

export const LAST_PERMISSION_ADMIN_ERROR =
  '권한 관리를 가진 사람이 한 명은 있어야 합니다';
export const LAST_PERMISSION_ADMIN_STATUS_ERROR =
  '권한 관리를 가진 마지막 사람입니다. 먼저 다른 사람에게 권한 관리를 주세요';

/** 영역 목록을 기록용 문자열로 바꾼다. 정해진 순서로 쉼표로 잇고, 빈 목록은 빈 문자열 */
export function permissionsToLogValue(list: readonly string[]): string {
  return normalizePermissions(list).join(',');
}

/** 바뀐 칸만 ROLE → POSITION → PERMISSION 순서로 돌려준다 */
export function diffAccess(
  before: MemberAccess,
  after: MemberAccess
): PermissionLogEntry[] {
  const entries: PermissionLogEntry[] = [];
  if (before.role !== after.role) {
    entries.push({ field: 'ROLE', before: before.role, after: after.role });
  }
  if (before.position !== after.position) {
    entries.push({
      field: 'POSITION',
      before: before.position,
      after: after.position,
    });
  }
  const beforePermissions = permissionsToLogValue(before.permissions);
  const afterPermissions = permissionsToLogValue(after.permissions);
  if (beforePermissions !== afterPermissions) {
    entries.push({
      field: 'PERMISSION',
      before: beforePermissions,
      after: afterPermissions,
    });
  }
  return entries;
}

/**
 * 권한 관리를 가진 회원 행과 바꿀 대상 행을 함께 잠가, 동시에 마지막 사람을 빼는 요청이 겹치지 않게 한다.
 * 잠근 뒤에 대상을 트랜잭션 안에서 다시 읽어 그 값으로 판단한다.
 */
export async function lockPermissionAdmins(
  tx: Prisma.TransactionClient,
  clubId: number,
  targetMemberId: number
): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "ClubMember" WHERE "clubId" = ${clubId} AND ('PERMISSION_ADMIN' = ANY("permissions") OR "id" = ${targetMemberId}) ORDER BY "id" FOR UPDATE`;
}

/** 지정한 회원을 뺀, 권한 관리를 가진 승인 회원 수 */
export async function countOtherPermissionAdmins(
  tx: Prisma.TransactionClient,
  clubId: number,
  excludeMemberId: number
): Promise<number> {
  return tx.clubMember.count({
    where: {
      clubId,
      status: APPROVED_STATUS,
      permissions: { has: 'PERMISSION_ADMIN' },
      id: { not: excludeMemberId },
    },
  });
}

export async function writePermissionLogs(
  tx: Prisma.TransactionClient,
  args: {
    clubId: number;
    targetMemberId: number;
    actorMemberId: number | null;
    entries: PermissionLogEntry[];
  }
): Promise<void> {
  if (args.entries.length === 0) return;
  await tx.clubPermissionLog.createMany({
    data: args.entries.map((entry) => ({
      clubId: args.clubId,
      targetMemberId: args.targetMemberId,
      actorMemberId: args.actorMemberId,
      field: entry.field,
      before: entry.before,
      after: entry.after,
    })),
  });
}
