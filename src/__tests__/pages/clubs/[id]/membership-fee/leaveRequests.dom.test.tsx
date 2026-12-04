/**
 * 임원의 휴회 신청 화면: 승인·거절 결과를 알리는 방식.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import axios from 'axios';
import { toast } from 'react-hot-toast';

import LeaveRequestsPage from '@/pages/clubs/[id]/membership-fee/leave-requests';

const mockConfirm = jest.fn<(options: any) => Promise<boolean>>();

jest.mock('axios');
jest.mock('next/router', () => ({
  useRouter: () => ({ query: { id: '1' }, push: jest.fn() }),
}));
// 화면 막기 조건을 확인할 수 있게 withAuth에 넘긴 옵션을 부품에 붙여 둔다
jest.mock('@/lib/withAuth', () => ({
  withAuth: (Component: Record<string, unknown>, options: unknown) =>
    Object.assign(Component, { authOptions: options }),
}));
jest.mock('@/components/organisms/sheet/ConfirmProvider', () => ({
  useConfirm: () => mockConfirm,
}));
jest.mock('react-hot-toast', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

const mockedAxios = axios as jest.Mocked<typeof axios>;

const PENDING = {
  id: 5,
  userId: 1,
  memberName: '회원 A',
  startYear: 2027,
  startMonth: 2,
  endYear: 2027,
  endMonth: 3,
  months: 2,
  reason: '개인 사정',
  status: 'PENDING',
  createdAt: '2026-11-29T03:00:00.000Z',
  decidedAt: null,
  rejectReason: null,
  paidCount: 2,
  decidedByName: null,
};

const ok = (data: unknown) => ({ data: { data, status: 200, message: 'ok' } });

beforeEach(() => {
  jest.clearAllMocks();
  mockConfirm.mockResolvedValue(true);
  (mockedAxios.isAxiosError as unknown as jest.Mock<any>).mockImplementation(
    (e: any) => !!e?.isAxiosError
  );
  (mockedAxios.get as unknown as jest.Mock<any>).mockImplementation(
    async (url: string, config?: any) => {
      if (url.endsWith('/leave-requests')) {
        return ok({
          requests: config?.params?.status === 'pending' ? [PENDING] : [],
        });
      }
      throw new Error(`unexpected GET ${url}`);
    }
  );
});

const renderPage = () =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <LeaveRequestsPage />
    </QueryClientProvider>
  );

const openAndApprove = async () => {
  renderPage();
  const table = within(await screen.findByTestId('data-table-table'));
  await act(async () => {
    fireEvent.click(await table.findByText('회원 A'));
  });
  await act(async () => {
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: '승인' })
    );
  });
};

describe('임원 휴회 신청 화면', () => {
  it('대기 목록을 status=pending으로 읽는다', async () => {
    renderPage();
    await screen.findAllByText('회원 A');
    expect(mockedAxios.get).toHaveBeenCalledWith(
      '/api/clubs/1/leave-requests',
      { params: { status: 'pending' } }
    );
  });

  it('처리됨으로 바꾸면 status=decided로 읽는다', async () => {
    renderPage();
    await screen.findAllByText('회원 A');
    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: '처리됨' }));
    });
    await waitFor(() =>
      expect(mockedAxios.get).toHaveBeenCalledWith(
        '/api/clubs/1/leave-requests',
        { params: { status: 'decided' } }
      )
    );
  });

  it('옮긴 납부가 있으면 달을 알리는 토스트를 보이고 시트를 닫는다', async () => {
    mockedAxios.post.mockResolvedValue(
      ok({
        request: PENDING,
        moved: [
          {
            from: { year: 2027, month: 2 },
            to: { year: 2027, month: 4 },
            amount: 25000,
          },
          {
            from: { year: 2027, month: 3 },
            to: { year: 2027, month: 5 },
            amount: 25000,
          },
        ],
        notMoved: [],
      })
    );
    await openAndApprove();
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        '승인했어요 · 낸 회비 2건을 2027년 4월·5월로 넘겼어요'
      )
    );
    expect(mockedAxios.post).toHaveBeenCalledWith(
      '/api/clubs/1/leave-requests/5/approve'
    );
    expect(mockConfirm).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('옮긴 게 없으면 "휴회를 승인했어요"', async () => {
    mockedAxios.post.mockResolvedValue(
      ok({ request: PENDING, moved: [], notMoved: [] })
    );
    await openAndApprove();
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('휴회를 승인했어요')
    );
  });

  it('넘기지 못한 납부가 있으면 확인창으로 알린다', async () => {
    mockedAxios.post.mockResolvedValue(
      ok({
        request: PENDING,
        moved: [],
        notMoved: [
          { year: 2026, month: 12, amount: 25000, reason: '옮길 달이 없어요' },
        ],
      })
    );
    await openAndApprove();
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    expect(mockConfirm).toHaveBeenCalledWith({
      title: '넘기지 못한 납부 1건 — 회원 상세에서 확인해 주세요',
      message: '• 2026년 12월 25,000원: 옮길 달이 없어요',
      hideCancel: true,
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('승인이 실패하면 서버 사유를 토스트로 알리고 시트를 둔다', async () => {
    mockedAxios.post.mockRejectedValue({
      isAxiosError: true,
      response: { data: { error: '이미 처리된 신청입니다', status: 400 } },
    });
    await openAndApprove();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('이미 처리된 신청입니다')
    );
    expect(toast.success).not.toHaveBeenCalled();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('거절하면 사유를 보내고 알린 뒤 시트를 닫는다', async () => {
    mockedAxios.post.mockResolvedValue(ok({ request: PENDING }));
    renderPage();
    const table = within(await screen.findByTestId('data-table-table'));
    await act(async () => {
      fireEvent.click(await table.findByText('회원 A'));
    });
    const dialog = within(screen.getByRole('dialog'));
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: '거절' }));
    });
    fireEvent.change(dialog.getByLabelText(/^거절 사유/), {
      target: { value: '증빙이 필요해요' },
    });
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: '거절 확정' }));
    });
    await waitFor(() =>
      expect(mockedAxios.post).toHaveBeenCalledWith(
        '/api/clubs/1/leave-requests/5/reject',
        { reason: '증빙이 필요해요' }
      )
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('거절했어요')
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('거절이 실패하면 서버 사유를 토스트로 알리고 시트를 둔다', async () => {
    mockedAxios.post.mockRejectedValue({
      isAxiosError: true,
      response: { data: { error: '이미 처리된 신청입니다', status: 400 } },
    });
    renderPage();
    const table = within(await screen.findByTestId('data-table-table'));
    await act(async () => {
      fireEvent.click(await table.findByText('회원 A'));
    });
    const dialog = within(screen.getByRole('dialog'));
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: '거절' }));
    });
    fireEvent.change(dialog.getByLabelText(/^거절 사유/), {
      target: { value: '증빙이 필요해요' },
    });
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: '거절 확정' }));
    });
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('이미 처리된 신청입니다')
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('임원 휴회 신청 화면 — 누가 여는가', () => {
  const canOpen = (clubMember: Record<string, unknown>) => {
    const { authOptions } = LeaveRequestsPage as unknown as {
      authOptions: {
        requireAuth?: boolean;
        checkPermission: (member: unknown) => boolean;
      };
    };
    expect(authOptions.requireAuth).toBe(true);
    return authOptions.checkPermission(clubMember);
  };

  it('관리자가 아니어도 회비 정산 권한이 있는 승인 회원은 연다', () => {
    expect(
      canOpen({
        role: 'MEMBER',
        status: 'APPROVED',
        permissions: ['MEMBERSHIP_FEE'],
      })
    ).toBe(true);
  });

  it('회비 정산 권한이 없는 관리자는 막는다', () => {
    expect(
      canOpen({ role: 'ADMIN', status: 'APPROVED', permissions: ['LESSON'] })
    ).toBe(false);
  });

  it('권한이 있어도 승인 상태가 아니면 막는다', () => {
    expect(
      canOpen({
        role: 'ADMIN',
        status: 'ON_LEAVE',
        permissions: ['MEMBERSHIP_FEE'],
      })
    ).toBe(false);
  });
});
