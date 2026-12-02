import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, within } from '@testing-library/react';

import { PermissionsView } from '@/components/organisms/permissions/PermissionsView';

import type { PermissionMember } from '@/types/clubPermission.types';

const members: PermissionMember[] = [
  {
    clubMemberId: 1,
    userId: 1,
    name: '이나래',
    status: 'APPROVED',
    role: 'ADMIN',
    position: '재무',
    positionOrder: 1,
    permissions: ['MEMBERSHIP_FEE'],
  },
  {
    clubMemberId: 2,
    userId: 2,
    name: '한바다',
    status: 'ON_LEAVE',
    role: 'MEMBER',
    position: '이사',
    positionOrder: 2,
    permissions: [],
  },
];

const setup = () => {
  const onSelect = jest.fn();
  const onAdd = jest.fn();
  render(
    <PermissionsView
      members={members}
      isLoading={false}
      onSelect={onSelect}
      onAdd={onAdd}
    />
  );
  return { onSelect, onAdd };
};

describe('PermissionsView — 권한 관리 표', () => {
  it('사람마다 직책과 영역 체크를 보이고, 휴가 중이면 상태를 붙인다', () => {
    setup();
    const row = screen.getByRole('row', { name: /이나래/ });

    expect(within(row).getByText('재무')).toBeTruthy();
    expect(within(row).getAllByLabelText('있음')).toHaveLength(2);
    expect(within(row).queryByText('휴가중')).toBeNull();
    expect(
      within(screen.getByRole('row', { name: /한바다/ })).getByText('휴가중')
    ).toBeTruthy();
    expect(
      within(screen.getByRole('row', { name: /한바다/ })).queryAllByLabelText(
        '있음'
      )
    ).toHaveLength(0);
  });

  it('줄을 누르면 그 사람으로 onSelect, 사람 추가를 누르면 onAdd', () => {
    const { onSelect, onAdd } = setup();

    fireEvent.click(screen.getByRole('row', { name: /이나래/ }));
    expect(onSelect).toHaveBeenCalledWith(members[0]);

    fireEvent.click(screen.getByRole('button', { name: '사람 추가' }));
    expect(onAdd).toHaveBeenCalled();
  });

  it('목록을 불러오지 못하면 빈 목록 안내 대신 오류 안내를 보인다', () => {
    render(
      <PermissionsView
        members={[]}
        isLoading={false}
        isError
        onSelect={jest.fn()}
        onAdd={jest.fn()}
      />
    );
    expect(screen.getByText('목록을 불러오지 못했습니다')).toBeTruthy();
    expect(
      screen.queryByText('직책이나 권한을 가진 사람이 없습니다.')
    ).toBeNull();
  });
});
