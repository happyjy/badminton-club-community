import { describe, expect, it } from '@jest/globals';

import { formatPermissionLog } from '@/components/organisms/permissions/permissionLogDisplay';

import type { PermissionLogItem } from '@/types/clubPermission.types';

const log = (over: Partial<PermissionLogItem>): PermissionLogItem => ({
  id: 1,
  field: 'PERMISSION',
  before: null,
  after: null,
  createdAt: '2026-12-01T03:00:00Z',
  actorName: '김가온',
  ...over,
});

describe('formatPermissionLog — 권한 변경 기록 문구', () => {
  it('영역을 끈 기록', () => {
    expect(
      formatPermissionLog(log({ before: 'MEMBERSHIP_FEE', after: '' }))
    ).toBe('12/01 김가온 · 회비 정산 끔');
  });

  it('영역을 켠 기록은 바꾼 사람이 없으면 처음 설정', () => {
    expect(
      formatPermissionLog(
        log({
          before: '',
          after: 'MEMBERSHIP_FEE',
          createdAt: '2026-12-02T03:00:00Z',
          actorName: null,
        })
      )
    ).toBe('12/02 처음 설정 · 회비 정산 켬');
  });

  it('다른 영역을 켜면 그것만 켬으로 적는다', () => {
    expect(
      formatPermissionLog(
        log({
          before: 'MEMBERSHIP_FEE',
          after: 'MEMBERSHIP_FEE,PERMISSION_ADMIN',
        })
      )
    ).toBe('12/01 김가온 · 권한 관리 켬');
  });

  it('켬·끔이 함께면 영역 순서로 잇는다', () => {
    expect(
      formatPermissionLog(
        log({ before: 'MEMBERSHIP_FEE', after: 'PERMISSION_ADMIN' })
      )
    ).toBe('12/01 김가온 · 회비 정산 끔 · 권한 관리 켬');
  });

  it('관리자 지정과 해제', () => {
    expect(
      formatPermissionLog(
        log({ field: 'ROLE', before: 'MEMBER', after: 'ADMIN' })
      )
    ).toBe('12/01 김가온 · 관리자 지정');
    expect(
      formatPermissionLog(
        log({ field: 'ROLE', before: 'ADMIN', after: 'MEMBER' })
      )
    ).toBe('12/01 김가온 · 관리자 해제');
  });

  it('직책 지정과 해제', () => {
    expect(
      formatPermissionLog(
        log({ field: 'POSITION', before: null, after: '총무' })
      )
    ).toBe('12/01 김가온 · 직책 총무');
    expect(
      formatPermissionLog(
        log({ field: 'POSITION', before: '총무', after: null })
      )
    ).toBe('12/01 김가온 · 직책 없음');
  });
});
