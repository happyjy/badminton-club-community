import {
  ClubPermission,
  normalizePermissions,
} from '@/constants/clubPermissions';
import { ClubMember } from '@/types';

// 화면에서 영역을 판단할 때 필요한 최소 회원 정보
export type PermissionSubject =
  | { status?: string | null; permissions?: readonly string[] | null }
  | null
  | undefined;

/**
 * 회원이 지금 쓸 수 있는 영역 목록. 승인 상태가 아니면 비어 있다.
 */
export const activePermissions = (
  member: PermissionSubject
): ClubPermission[] => {
  if (!member || member.status !== 'APPROVED') return [];
  return normalizePermissions(member.permissions ?? []);
};

export const hasClubPermission = (
  member: PermissionSubject,
  permission: ClubPermission
): boolean => activePermissions(member).includes(permission);

/**
 * 클럽 관리자 권한을 확인하는 함수
 * @param clubMember 클럽 멤버 정보
 * @returns 관리자 권한 여부 (boolean)
 */
export const checkClubAdminPermission = (clubMember: ClubMember) => {
  return clubMember?.role === 'ADMIN' && clubMember?.status === 'APPROVED';
};

/**
 * 클럽 멤버 권한을 확인하는 함수
 * @param clubMember 클럽 멤버 정보
 * @returns 멤버 권한 여부 (boolean)
 */
export const checkClubMemberPermission = (clubMember: ClubMember) => {
  return clubMember?.role === 'MEMBER';
};

export const checkMembershipFeePermission = (clubMember: ClubMember) =>
  hasClubPermission(clubMember, 'MEMBERSHIP_FEE');

export const checkPermissionAdminPermission = (clubMember: ClubMember) =>
  hasClubPermission(clubMember, 'PERMISSION_ADMIN');
