import { describe, expect, it, jest } from '@jest/globals';

import {
  diffAccess,
  lockPermissionAdmins,
  permissionsToLogValue,
} from '@/lib/permissionChanges';

import type { Prisma } from '@prisma/client';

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

describe('lockPermissionAdmins', () => {
  it('권한 관리를 가진 행과 대상 행을 함께 잠근다', async () => {
    const queryRaw = jest.fn(async () => [] as unknown[]);
    const tx = { $queryRaw: queryRaw } as unknown as Prisma.TransactionClient;

    await lockPermissionAdmins(tx, 3, 42);

    const [strings, ...values] = queryRaw.mock.calls[0] as unknown as [
      TemplateStringsArray,
      ...unknown[],
    ];
    const sql = strings.join('?');
    expect(sql).toContain('\'PERMISSION_ADMIN\' = ANY("permissions")');
    expect(sql).toContain('OR "id" = ?');
    expect(sql).toContain('FOR UPDATE');
    expect(values).toEqual([3, 42]);
  });
});
