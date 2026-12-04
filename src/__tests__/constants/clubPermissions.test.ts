import { describe, expect, it } from '@jest/globals';

import {
  ClubPosition,
  POSITION_DEFAULTS,
  isClubPermission,
  isClubPosition,
  normalizePermissions,
} from '@/constants/clubPermissions';

describe('직책 기본값 (설계 6.1)', () => {
  it.each([
    ['회장', true, ['PERMISSION_ADMIN']],
    ['부회장', true, []],
    ['총무', true, []],
    ['재무', true, ['MEMBERSHIP_FEE']],
    ['감사', false, []],
    ['이사', false, []],
    ['레슨 반장', false, ['LESSON']],
  ])('%s → 관리자 %s, 영역 %j', (position, isAdmin, permissions) => {
    expect(POSITION_DEFAULTS[position as ClubPosition]).toEqual({
      isAdmin,
      permissions,
    });
  });
});

describe('normalizePermissions', () => {
  it('모르는 값과 중복을 버리고 정해진 순서로 둔다', () => {
    expect(
      normalizePermissions([
        'PERMISSION_ADMIN',
        'X',
        'MEMBERSHIP_FEE',
        'MEMBERSHIP_FEE',
      ])
    ).toEqual(['MEMBERSHIP_FEE', 'PERMISSION_ADMIN']);
  });
});

it('isClubPosition은 목록 밖 직책을 거른다', () => {
  expect(isClubPosition('레슨 반장')).toBe(true);
  expect(isClubPosition('고문')).toBe(false);
});

it('isClubPermission은 목록 밖 값을 거른다', () => {
  expect(isClubPermission('LESSON')).toBe(true);
  expect(isClubPermission('X')).toBe(false);
  expect(isClubPermission(1)).toBe(false);
});
