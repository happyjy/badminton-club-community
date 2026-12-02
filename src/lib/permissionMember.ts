import { normalizePermissions } from '@/constants/clubPermissions';
import type { PermissionMember } from '@/types/clubPermission.types';

export type PermissionMemberRow = {
  id: number;
  userId: number;
  name: string | null;
  status: string;
  role: string;
  position?: string | null;
  positionOrder?: number | null;
  permissions: string[];
};

export function toPermissionMember(row: PermissionMemberRow): PermissionMember {
  return {
    clubMemberId: row.id,
    userId: row.userId,
    name: row.name,
    status: row.status,
    role: row.role,
    position: row.position ?? null,
    positionOrder: row.positionOrder ?? null,
    permissions: normalizePermissions(row.permissions),
  };
}

/** 직책 있는 사람(순서 → 이름) 뒤에 직책 없는 사람(이름) */
export function comparePermissionMembers(
  a: PermissionMember,
  b: PermissionMember
): number {
  const byName = (a.name ?? '').localeCompare(b.name ?? '', 'ko-KR');
  if (a.position !== null && b.position === null) return -1;
  if (a.position === null && b.position !== null) return 1;
  if (a.position !== null) {
    const ao = a.positionOrder;
    const bo = b.positionOrder;
    if (ao !== bo) {
      if (ao === null) return 1;
      if (bo === null) return -1;
      return ao - bo;
    }
  }
  return byName;
}
