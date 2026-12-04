/**
 * @jest-environment jsdom
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react';

import { withAuth } from '@/lib/withAuth';
import { checkMembershipFeePermission } from '@/utils/permissions';

const push = jest.fn();
let authState: { user: unknown; clubMember: unknown };

jest.mock('next/router', () => ({
  useRouter: () => ({ push }),
}));

jest.mock('react-redux', () => ({
  useSelector: (selector: (state: unknown) => unknown) =>
    selector({ auth: authState }),
}));

jest.mock('@/utils/auth', () => ({
  KakaoAuth: { login: jest.fn() },
}));

const Page = () => <div>회비 화면</div>;
const Guarded = withAuth(Page as never, {
  requireAuth: true,
  checkPermission: checkMembershipFeePermission,
});

describe('withAuth — 권한이 없을 때', () => {
  beforeEach(() => {
    push.mockClear();
    authState = { user: { id: 1 }, clubMember: null };
  });

  it('권한 검사에 걸리면 "권한이 없습니다"를 보이고 홈으로 보내지 않는다', () => {
    authState.clubMember = {
      role: 'ADMIN',
      status: 'APPROVED',
      permissions: [],
    };
    render(<Guarded />);
    expect(screen.getByText('권한이 없습니다')).toBeTruthy();
    expect(screen.queryByText('회비 화면')).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it('회원 정보를 불러오기 전에는 화면을 그린다', () => {
    render(<Guarded />);
    expect(screen.getByText('회비 화면')).toBeTruthy();
    expect(screen.queryByText('권한이 없습니다')).toBeNull();
  });

  it('권한이 있으면 화면을 그린다', () => {
    authState.clubMember = {
      role: 'MEMBER',
      status: 'APPROVED',
      permissions: ['MEMBERSHIP_FEE'],
    };
    render(<Guarded />);
    expect(screen.getByText('회비 화면')).toBeTruthy();
  });
});
