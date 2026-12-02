import type { ClubPermission } from '@/constants/clubPermissions';
import type { PermissionLogField } from '@/lib/permissionChanges';

export interface PermissionMember {
  clubMemberId: number;
  userId: number;
  name: string | null;
  status: string;
  role: string;
  position: string | null;
  positionOrder: number | null;
  permissions: ClubPermission[];
}

export interface PermissionLogItem {
  id: number;
  field: PermissionLogField;
  before: string | null;
  after: string | null;
  createdAt: string;
  actorName: string | null;
}

export interface UpdateMemberAccessInput {
  position: string | null;
  isAdmin: boolean;
  permissions: ClubPermission[];
}
