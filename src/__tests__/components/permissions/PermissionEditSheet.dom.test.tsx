import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { PermissionEditSheet } from '@/components/organisms/permissions/PermissionEditSheet';
import { ConfirmProvider } from '@/components/organisms/sheet/ConfirmProvider';

import type {
  PermissionLogItem,
  PermissionMember,
} from '@/types/clubPermission.types';

const member = (over: Partial<PermissionMember> = {}): PermissionMember => ({
  clubMemberId: 11,
  userId: 1,
  name: '가나다',
  status: 'APPROVED',
  role: 'MEMBER',
  position: null,
  positionOrder: null,
  permissions: [],
  ...over,
});

const renderSheet = (
  m: PermissionMember,
  onSave = jest.fn(),
  logs: PermissionLogItem[] = []
) => {
  render(
    <ConfirmProvider>
      <PermissionEditSheet
        member={m}
        logs={logs}
        saving={false}
        onClose={() => {}}
        onSave={onSave}
      />
    </ConfirmProvider>
  );
  return onSave;
};

const dialog = () => within(screen.getByRole('dialog'));
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el);
  });
};

describe('PermissionEditSheet — 직책·관리자·영역 편집', () => {
  it('재무를 고르면 관리자·회비 정산이 채워지고 그대로 저장된다', async () => {
    const onSave = renderSheet(member());

    await act(async () => {
      fireEvent.change(dialog().getByLabelText('직책'), {
        target: { value: '재무' },
      });
    });
    expect(dialog().getByText('직책 기본 권한으로 채웠습니다')).toBeTruthy();
    expect(
      (dialog().getByRole('checkbox', { name: '관리자' }) as HTMLInputElement)
        .checked
    ).toBe(true);

    await click(dialog().getByRole('button', { name: '저장' }));

    expect(onSave).toHaveBeenCalledWith({
      position: '재무',
      isAdmin: true,
      permissions: ['MEMBERSHIP_FEE'],
    });
  });

  it('직책 없음으로 바꾸면 체크는 그대로고 안내도 없다', async () => {
    renderSheet(
      member({
        role: 'ADMIN',
        position: '재무',
        permissions: ['MEMBERSHIP_FEE'],
      })
    );

    await act(async () => {
      fireEvent.change(dialog().getByLabelText('직책'), {
        target: { value: '' },
      });
    });

    expect(dialog().queryByText('직책 기본 권한으로 채웠습니다')).toBeNull();
    expect(
      (
        dialog().getByRole('checkbox', {
          name: '회비 정산',
        }) as HTMLInputElement
      ).checked
    ).toBe(true);
  });

  it('관리자를 끄고 저장하면 영역도 뺄지 묻고, "함께 빼기"면 영역을 비운다', async () => {
    const onSave = renderSheet(
      member({ role: 'ADMIN', permissions: ['MEMBERSHIP_FEE'] })
    );

    await click(dialog().getByRole('checkbox', { name: '관리자' }));
    await click(dialog().getByRole('button', { name: '저장' }));
    expect(onSave).not.toHaveBeenCalled();
    await click(await screen.findByRole('button', { name: '함께 빼기' }));

    expect(onSave).toHaveBeenCalledWith({
      position: null,
      isAdmin: false,
      permissions: [],
    });
  });

  it('"관리자만 해제"면 영역을 남긴다', async () => {
    const onSave = renderSheet(
      member({ role: 'ADMIN', permissions: ['MEMBERSHIP_FEE'] })
    );

    await click(dialog().getByRole('checkbox', { name: '관리자' }));
    await click(dialog().getByRole('button', { name: '저장' }));
    await click(await screen.findByRole('button', { name: '관리자만 해제' }));

    expect(onSave).toHaveBeenCalledWith({
      position: null,
      isAdmin: false,
      permissions: ['MEMBERSHIP_FEE'],
    });
  });

  it('확인창을 ESC로 닫기만 하면 저장하지 않는다', async () => {
    const onSave = renderSheet(
      member({ role: 'ADMIN', permissions: ['MEMBERSHIP_FEE'] })
    );

    await click(dialog().getByRole('checkbox', { name: '관리자' }));
    await click(dialog().getByRole('button', { name: '저장' }));
    await screen.findByRole('button', { name: '함께 빼기' });
    await act(async () => {
      fireEvent.keyDown(
        screen.getByRole('dialog', { name: '영역 권한도 함께 뺄까요?' }),
        { key: 'Escape' }
      );
    });

    expect(onSave).not.toHaveBeenCalled();
  });

  it('관리자를 끄고 영역도 없으면 묻지 않고 저장한다', async () => {
    const onSave = renderSheet(member({ role: 'ADMIN' }));

    await click(dialog().getByRole('checkbox', { name: '관리자' }));
    await click(dialog().getByRole('button', { name: '저장' }));

    expect(onSave).toHaveBeenCalledWith({
      position: null,
      isAdmin: false,
      permissions: [],
    });
  });

  it('목록 밖 옛 직책도 선택지에 보인다', () => {
    renderSheet(member({ position: '고문' }));

    expect((dialog().getByLabelText('직책') as HTMLSelectElement).value).toBe(
      '고문'
    );
  });

  it('변경 기록을 보인다', () => {
    renderSheet(member(), jest.fn(), [
      {
        id: 1,
        field: 'PERMISSION',
        before: 'MEMBERSHIP_FEE',
        after: '',
        createdAt: '2026-12-01T03:00:00Z',
        actorName: '김가온',
      },
    ]);

    expect(dialog().getByText('12/01 김가온 · 회비 정산 끔')).toBeTruthy();
  });
});
