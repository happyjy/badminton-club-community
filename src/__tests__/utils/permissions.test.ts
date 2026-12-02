import { describe, expect, it } from '@jest/globals';

import { ClubMember } from '@/types';
import {
  activePermissions,
  checkClubAdminPermission,
  checkMembershipFeePermission,
  checkPermissionAdminPermission,
  hasClubPermission,
} from '@/utils/permissions';

describe('activePermissions', () => {
  it('승인 회원의 영역을 돌려준다', () => {
    expect(
      activePermissions({ status: 'APPROVED', permissions: ['MEMBERSHIP_FEE'] })
    ).toEqual(['MEMBERSHIP_FEE']);
  });
  it.each(['ON_LEAVE', 'LEFT', 'PENDING', 'REJECTED'])(
    '%s 회원은 영역이 없다',
    (status) => {
      expect(
        activePermissions({ status, permissions: ['MEMBERSHIP_FEE'] })
      ).toEqual([]);
    }
  );
  it('회원 정보가 없으면 빈 목록', () => {
    expect(activePermissions(null)).toEqual([]);
  });
});

describe('hasClubPermission', () => {
  it('승인 회원이 가진 영역만 true', () => {
    const member = { status: 'APPROVED', permissions: ['LESSON'] };
    expect(hasClubPermission(member, 'LESSON')).toBe(true);
    expect(hasClubPermission(member, 'MEMBERSHIP_FEE')).toBe(false);
  });
});

describe('checkClubAdminPermission', () => {
  it('승인된 관리자만 통과한다', () => {
    expect(
      checkClubAdminPermission({
        role: 'ADMIN',
        status: 'APPROVED',
      } as ClubMember)
    ).toBe(true);
    expect(
      checkClubAdminPermission({
        role: 'ADMIN',
        status: 'ON_LEAVE',
      } as ClubMember)
    ).toBe(false);
  });
});

it('checkMembershipFeePermission은 관리자가 아니어도 영역이 있으면 통과한다', () => {
  expect(
    checkMembershipFeePermission({
      role: 'MEMBER',
      status: 'APPROVED',
      permissions: ['MEMBERSHIP_FEE'],
    } as ClubMember)
  ).toBe(true);
  expect(
    checkMembershipFeePermission({
      role: 'ADMIN',
      status: 'APPROVED',
      permissions: [] as string[],
    } as ClubMember)
  ).toBe(false);
});

it('checkPermissionAdminPermission은 PERMISSION_ADMIN 영역을 본다', () => {
  expect(
    checkPermissionAdminPermission({
      role: 'MEMBER',
      status: 'APPROVED',
      permissions: ['PERMISSION_ADMIN'],
    } as ClubMember)
  ).toBe(true);
});
