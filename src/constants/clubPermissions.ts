// 회원에게 따로 줄 수 있는 영역(권한) 목록
export const CLUB_PERMISSIONS = [
  'MEMBERSHIP_FEE',
  'LESSON',
  'PERMISSION_ADMIN',
] as const;

export type ClubPermission = (typeof CLUB_PERMISSIONS)[number];

export const CLUB_PERMISSION_LABELS: Record<ClubPermission, string> = {
  MEMBERSHIP_FEE: '회비 정산',
  LESSON: '레슨',
  PERMISSION_ADMIN: '권한 관리',
};

export const CLUB_POSITIONS = [
  '회장',
  '부회장',
  '총무',
  '재무',
  '감사',
  '이사',
  '레슨 반장',
] as const;

export type ClubPosition = (typeof CLUB_POSITIONS)[number];

// 직책을 고를 때 채워 주는 기본값 (고른 뒤 바꿀 수 있다)
export const POSITION_DEFAULTS: Record<
  ClubPosition,
  { isAdmin: boolean; permissions: ClubPermission[] }
> = {
  회장: { isAdmin: true, permissions: ['PERMISSION_ADMIN'] },
  부회장: { isAdmin: true, permissions: [] },
  총무: { isAdmin: true, permissions: [] },
  재무: { isAdmin: true, permissions: ['MEMBERSHIP_FEE'] },
  감사: { isAdmin: false, permissions: [] },
  이사: { isAdmin: false, permissions: [] },
  '레슨 반장': { isAdmin: false, permissions: ['LESSON'] },
};

export const isClubPermission = (value: unknown): value is ClubPermission =>
  typeof value === 'string' &&
  (CLUB_PERMISSIONS as readonly string[]).includes(value);

export const isClubPosition = (value: unknown): value is ClubPosition =>
  typeof value === 'string' &&
  (CLUB_POSITIONS as readonly string[]).includes(value);

// 모르는 값은 버리고, 중복을 없애고, CLUB_PERMISSIONS 순서로 맞춘다
export const normalizePermissions = (
  list: readonly string[]
): ClubPermission[] => CLUB_PERMISSIONS.filter((p) => list.includes(p));
