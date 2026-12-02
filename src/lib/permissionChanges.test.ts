import { describe, expect, it } from '@jest/globals';

import { diffAccess, permissionsToLogValue } from '@/lib/permissionChanges';

describe('diffAccess', () => {
  it('바뀐 칸만, 정해진 순서로 기록한다', () => {
    expect(
      diffAccess(
        {
          role: 'ADMIN',
          position: '총무',
          permissions: ['PERMISSION_ADMIN', 'MEMBERSHIP_FEE'],
        },
        { role: 'MEMBER', position: '총무', permissions: [] }
      )
    ).toEqual([
      { field: 'ROLE', before: 'ADMIN', after: 'MEMBER' },
      {
        field: 'PERMISSION',
        before: 'MEMBERSHIP_FEE,PERMISSION_ADMIN',
        after: '',
      },
    ]);
  });

  it('순서만 다른 영역은 바뀐 것이 아니다', () => {
    expect(
      diffAccess(
        {
          role: 'ADMIN',
          position: null,
          permissions: ['PERMISSION_ADMIN', 'MEMBERSHIP_FEE'],
        },
        {
          role: 'ADMIN',
          position: null,
          permissions: ['MEMBERSHIP_FEE', 'PERMISSION_ADMIN'],
        }
      )
    ).toEqual([]);
  });

  it('직책이 바뀌면 POSITION을 기록한다', () => {
    expect(
      diffAccess(
        { role: 'MEMBER', position: null, permissions: [] },
        { role: 'MEMBER', position: '회장', permissions: [] }
      )
    ).toEqual([{ field: 'POSITION', before: null, after: '회장' }]);
  });
});

describe('permissionsToLogValue', () => {
  it('빈 목록은 빈 문자열이다', () => {
    expect(permissionsToLogValue([])).toBe('');
  });
});
