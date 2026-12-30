/**
 * 내 회비: 로그인한 회원 자기 userId로 납부 이력을 읽어 보인다.
 */
import { ComponentType } from 'react';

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

import { PREVIEW_FEE_HISTORY } from '@/components/organisms/membership-fee/previewFeeHistory';

import { pickOption } from '@/__tests__/helpers/optionPicker';
import type { AuthProps } from '@/lib/withAuth';
import MyFeePage from '@/pages/clubs/[id]/my-fee';

jest.mock('next/router', () => ({
  useRouter: () => ({ query: { id: '1' }, push: jest.fn() }),
}));
jest.mock('@/lib/withAuth', () => ({
  withAuth: (Component: unknown) => Component,
}));
jest.mock('@/components/organisms/sheet/ConfirmProvider', () => ({
  useConfirm: () => mockConfirm,
}));
jest.mock('react-hot-toast', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));
jest.mock('axios', () => {
  const actual = jest.requireActual<typeof import('axios')>('axios');
  return {
    __esModule: true,
    default: {
      get: jest.fn(),
      post: jest.fn(),
      isAxiosError: actual.default.isAxiosError,
    },
  };
});

const mockConfirm = jest.fn<(options: any) => Promise<boolean>>();
const mockedGet = axios.get as jest.MockedFunction<typeof axios.get>;
const mockedPost = axios.post as jest.MockedFunction<typeof axios.post>;
const Page = MyFeePage as unknown as ComponentType<AuthProps>;
const USER = { id: 1001 } as AuthProps['user'];

const renderPage = () =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <Page user={USER} isLoggedIn />
    </QueryClientProvider>
  );

const PENDING = {
  id: 5,
  startYear: 2026,
  startMonth: 12,
  endYear: 2027,
  endMonth: 1,
  months: 2,
  reason: '개인 사정',
  status: 'PENDING',
  createdAt: '2026-11-28T16:00:00.000Z', // 한국 시각 11월 29일
  decidedAt: null,
  rejectReason: null,
};
const REJECTED = {
  ...PENDING,
  id: 4,
  status: 'REJECTED',
  startYear: 2026,
  startMonth: 6,
  endYear: 2026,
  endMonth: 6,
  reason: '출산',
  decidedAt: '2026-05-30T01:00:00.000Z',
  rejectReason: '기간이 겹쳐요',
};

/** 주소별로 가짜 응답을 준다. 휴회 신청 목록과 미리보기는 바꿔 끼울 수 있다 */
const serve = (
  history: unknown,
  requests: unknown[] = [],
  preview: unknown = { months: 2, paidCount: 0, error: null }
) => {
  mockedGet.mockImplementation((async (url: string) => {
    if (url.endsWith('/leave-requests/my')) {
      return { data: { data: { requests, maxMonths: 2 } } };
    }
    if (url.endsWith('/leave-requests/preview')) {
      return { data: { data: preview } };
    }
    return { data: { data: history } };
  }) as never);
};

/**
 * 화면 머리(제목 줄)의 [휴회 신청]. 시트에도 <header>가 있으므로 시트가 닫혀 있을 때 부른다
 * (열린 시트 뒤의 화면은 접근성 트리에서 숨는다).
 */
const headerRequestButton = async () =>
  within(await screen.findByRole('banner')).findByRole('button', {
    name: '휴회 신청',
  });

/** 아래 휴회 묶음의 [휴회 신청]. 머리 버튼보다 뒤에 있다 */
const bottomRequestButton = async () => {
  const buttons = await screen.findAllByRole('button', { name: '휴회 신청' });
  return buttons[buttons.length - 1];
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('내 회비', () => {
  it('내 userId로 납부 이력을 읽어 제목·요약·휴회를 보인다', async () => {
    serve(PREVIEW_FEE_HISTORY);
    renderPage();

    expect(screen.getByRole('heading', { name: '회비·휴회' })).toBeTruthy();
    expect(await screen.findByText('2026년 미납 1달 · 22,500원')).toBeTruthy();
    expect(screen.getByText('2026.03 ~ 2026.04 · 병가')).toBeTruthy();
    expect(mockedGet).toHaveBeenCalledWith(
      '/api/clubs/1/members/1001/fee-history',
      { params: {} }
    );
  });

  it('서버가 거절하면 그 사유를 보인다', async () => {
    const error = Object.assign(new Error('403'), {
      isAxiosError: true,
      response: {
        status: 403,
        data: { error: '권한이 없습니다', status: 403 },
      },
    });
    mockedGet.mockRejectedValue(error);
    renderPage();

    expect(await screen.findByText('권한이 없습니다')).toBeTruthy();
  });

  it('계좌가 있으면 입금 안내를 보인다', async () => {
    serve(PREVIEW_FEE_HISTORY);
    renderPage();

    expect(await screen.findByText('입금 안내')).toBeTruthy();
    expect(screen.getByText(PREVIEW_FEE_HISTORY.feeBankAccount!)).toBeTruthy();
  });

  it('휴회 묶음에 신청 중·승인 휴회·거절을 보인다', async () => {
    serve(PREVIEW_FEE_HISTORY, [PENDING, REJECTED]);
    renderPage();

    expect(
      await screen.findByText('2026.12 ~ 2027.01 · 개인 사정')
    ).toBeTruthy();
    expect(screen.getByText('신청 중')).toBeTruthy();
    expect(screen.getByText('2026.03 ~ 2026.04 · 병가')).toBeTruthy();
    expect(screen.getByText('2026.06 ~ 2026.06 · 출산')).toBeTruthy();
    expect(screen.getByText('기간이 겹쳐요')).toBeTruthy();
    expect(mockedGet).toHaveBeenCalledWith('/api/clubs/1/leave-requests/my');
  });

  it('신청: 칸을 채우면 미리보기를 읽고 [신청]이 POST로 신청해 토스트를 띄우고 시트를 닫는다', async () => {
    serve(PREVIEW_FEE_HISTORY);
    mockedPost.mockResolvedValue({ data: { status: 200, data: {} } });
    renderPage();

    fireEvent.click(await bottomRequestButton());
    const dialog = within(await screen.findByRole('dialog'));
    const submit = dialog.getByRole('button', {
      name: '신청',
    }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);

    fireEvent.change(dialog.getByLabelText(/^시작 연월/), {
      target: { value: '2026-12' },
    });
    fireEvent.change(dialog.getByLabelText(/^끝나는 연월/), {
      target: { value: '2027-01' },
    });
    fireEvent.change(dialog.getByLabelText(/^사유/), {
      target: { value: '개인 사정' },
    });

    await waitFor(() => expect(submit.disabled).toBe(false));
    expect(mockedGet).toHaveBeenCalledWith(
      '/api/clubs/1/leave-requests/preview',
      {
        params: { start: '2026-12', end: '2027-01' },
      }
    );

    await act(async () => {
      fireEvent.click(submit);
    });

    expect(mockedPost).toHaveBeenCalledWith('/api/clubs/1/leave-requests', {
      start: '2026-12',
      end: '2027-01',
      reason: '개인 사정',
    });
    expect(toast.success).toHaveBeenCalledWith('휴회를 신청했습니다');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // 다시 열면 칸이 비어 있다
    fireEvent.click(await bottomRequestButton());
    const reopened = within(await screen.findByRole('dialog'));
    expect((reopened.getByLabelText(/^사유/) as HTMLInputElement).value).toBe(
      ''
    );
    expect(
      (reopened.getByLabelText(/^시작 연월/) as HTMLInputElement).value
    ).toBe('');
  });

  it('신청 실패: 서버 사유를 토스트로 띄우고 시트와 칸을 그대로 둔다', async () => {
    serve(PREVIEW_FEE_HISTORY);
    mockedPost.mockRejectedValue(
      Object.assign(new Error('400'), {
        isAxiosError: true,
        response: {
          status: 400,
          data: { error: '이미 신청 중인 기간입니다', status: 400 },
        },
      })
    );
    renderPage();

    fireEvent.click(await bottomRequestButton());
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByLabelText(/^시작 연월/), {
      target: { value: '2026-12' },
    });
    fireEvent.change(dialog.getByLabelText(/^끝나는 연월/), {
      target: { value: '2027-01' },
    });
    fireEvent.change(dialog.getByLabelText(/^사유/), {
      target: { value: '개인 사정' },
    });
    const submit = dialog.getByRole('button', {
      name: '신청',
    }) as HTMLButtonElement;
    await waitFor(() => expect(submit.disabled).toBe(false));

    await act(async () => {
      fireEvent.click(submit);
    });

    expect(toast.error).toHaveBeenCalledWith('이미 신청 중인 기간입니다');
    // 닫히는 전환이 끝날 시간을 주고도 시트가 남아 있어야 한다
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect((dialog.getByLabelText(/^사유/) as HTMLInputElement).value).toBe(
      '개인 사정'
    );
  });

  it('미리보기에 막히는 사유가 있으면 [신청]이 잠긴다', async () => {
    serve(PREVIEW_FEE_HISTORY, [], {
      months: 3,
      paidCount: 0,
      error: '최대 2개월까지 신청할 수 있습니다',
    });
    renderPage();

    fireEvent.click(await bottomRequestButton());
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByLabelText(/^시작 연월/), {
      target: { value: '2026-12' },
    });
    fireEvent.change(dialog.getByLabelText(/^끝나는 연월/), {
      target: { value: '2027-02' },
    });
    fireEvent.change(dialog.getByLabelText(/^사유/), {
      target: { value: '개인 사정' },
    });

    expect(
      await dialog.findByText('최대 2개월까지 신청할 수 있습니다')
    ).toBeTruthy();
    expect(
      (dialog.getByRole('button', { name: '신청' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
  });

  it('신청 취소: 대기 줄 → 상세 → 확인창 → POST cancel → 토스트', async () => {
    serve(PREVIEW_FEE_HISTORY, [PENDING]);
    mockedPost.mockResolvedValue({ data: { status: 200, data: {} } });
    mockConfirm.mockResolvedValue(true);
    renderPage();

    fireEvent.click(await screen.findByText('2026.12 ~ 2027.01 · 개인 사정'));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('2026.12 ~ 2027.01')).toBeTruthy();
    expect(dialog.getByText('개인 사정')).toBeTruthy();
    expect(dialog.getByText('2026년 11월 29일')).toBeTruthy();

    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: '신청 취소' }));
    });

    expect(mockConfirm).toHaveBeenCalledWith({
      title: '휴회 신청을 취소할까요?',
      confirmLabel: '신청 취소',
      destructive: true,
    });
    expect(mockedPost).toHaveBeenCalledWith(
      '/api/clubs/1/leave-requests/5/cancel'
    );
    expect(toast.success).toHaveBeenCalledWith('휴회 신청을 취소했습니다');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('확인창에서 아니라고 하면 취소하지 않는다', async () => {
    serve(PREVIEW_FEE_HISTORY, [PENDING]);
    mockConfirm.mockResolvedValue(false);
    renderPage();

    fireEvent.click(await screen.findByText('2026.12 ~ 2027.01 · 개인 사정'));
    const dialog = within(await screen.findByRole('dialog'));
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: '신청 취소' }));
    });

    expect(mockedPost).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('회비 대상이 아니어도 대기 신청은 보이고 취소할 수 있다. 신청 버튼과 입금 안내는 없다', async () => {
    serve(
      {
        ...PREVIEW_FEE_HISTORY,
        member: { name: '가나다', feeExcluded: true },
        months: [],
      },
      [PENDING]
    );
    renderPage();

    expect(await screen.findByText('회비 대상이 아니에요')).toBeTruthy();
    expect(
      await screen.findByText('2026.12 ~ 2027.01 · 개인 사정')
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: '휴회 신청' })).toBeNull();
    expect(screen.queryByText('입금 안내')).toBeNull();
  });
  it('머리 [휴회 신청]을 누르면 신청 시트가 열린다', async () => {
    serve(PREVIEW_FEE_HISTORY);
    renderPage();

    fireEvent.click(await headerRequestButton());
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByLabelText(/^시작 연월/)).toBeTruthy();
  });

  it('머리에서 연 시트로 신청하면 POST 후 닫고, 다시 열면 칸이 비어 있다', async () => {
    serve(PREVIEW_FEE_HISTORY);
    mockedPost.mockResolvedValue({ data: { status: 200, data: {} } });
    renderPage();

    fireEvent.click(await headerRequestButton());
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByLabelText(/^시작 연월/), {
      target: { value: '2026-12' },
    });
    fireEvent.change(dialog.getByLabelText(/^끝나는 연월/), {
      target: { value: '2027-01' },
    });
    fireEvent.change(dialog.getByLabelText(/^사유/), {
      target: { value: '개인 사정' },
    });
    const submit = dialog.getByRole('button', {
      name: '신청',
    }) as HTMLButtonElement;
    await waitFor(() => expect(submit.disabled).toBe(false));

    await act(async () => {
      fireEvent.click(submit);
    });

    expect(mockedPost).toHaveBeenCalledWith('/api/clubs/1/leave-requests', {
      start: '2026-12',
      end: '2027-01',
      reason: '개인 사정',
    });
    expect(toast.success).toHaveBeenCalledWith('휴회를 신청했습니다');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(await headerRequestButton());
    const reopened = within(await screen.findByRole('dialog'));
    expect((reopened.getByLabelText(/^사유/) as HTMLInputElement).value).toBe(
      ''
    );
    expect(
      (reopened.getByLabelText(/^시작 연월/) as HTMLInputElement).value
    ).toBe('');
  });

  it('머리와 아래 [휴회 신청]은 같은 시트를 연다', async () => {
    serve(PREVIEW_FEE_HISTORY);
    renderPage();

    fireEvent.click(await headerRequestButton());
    const first = within(await screen.findByRole('dialog'));
    fireEvent.change(first.getByLabelText(/^사유/), {
      target: { value: '개인 사정' },
    });
    fireEvent.click(first.getByRole('button', { name: '닫기' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(await bottomRequestButton());
    const second = within(await screen.findByRole('dialog'));
    expect((second.getByLabelText(/^사유/) as HTMLInputElement).value).toBe(
      '개인 사정'
    );
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  it('납부 이력을 읽지 못하면 머리 [휴회 신청]이 없다', async () => {
    mockedGet.mockRejectedValue(
      Object.assign(new Error('403'), {
        isAxiosError: true,
        response: {
          status: 403,
          data: { error: '권한이 없습니다', status: 403 },
        },
      })
    );
    renderPage();

    expect(await screen.findByText('권한이 없습니다')).toBeTruthy();
    expect(
      within(screen.getByRole('banner')).queryByRole('button', {
        name: '휴회 신청',
      })
    ).toBeNull();
  });

  it('연도를 바꿔도 머리 [휴회 신청]으로 시트를 연다', async () => {
    serve(PREVIEW_FEE_HISTORY);
    renderPage();

    expect(await screen.findByText('2026년 미납 1달 · 22,500원')).toBeTruthy();
    await pickOption('연도', '2025년');
    // jsdom에서는 OptionPicker가 시트(dialog)로 열린다. 닫힐 때까지 기다린다
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() =>
      expect(mockedGet).toHaveBeenCalledWith(
        '/api/clubs/1/members/1001/fee-history',
        { params: { year: 2025 } }
      )
    );

    fireEvent.click(await headerRequestButton());
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });
  it('고른 해의 이력을 읽지 못해도 머리 [휴회 신청]은 시트를 연다', async () => {
    serve(PREVIEW_FEE_HISTORY);
    const served = mockedGet.getMockImplementation()!;
    mockedGet.mockImplementation((async (url: string, config?: unknown) => {
      const params = (config as { params?: { year?: number } } | undefined)
        ?.params;
      if (url.endsWith('/fee-history') && params?.year === 2025) {
        throw new Error('network');
      }
      return served(url, config as never);
    }) as never);
    renderPage();

    expect(await screen.findByText('2026년 미납 1달 · 22,500원')).toBeTruthy();
    await pickOption('연도', '2025년');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(
      await screen.findByText('납부 이력을 불러올 수 없습니다')
    ).toBeTruthy();

    fireEvent.click(await headerRequestButton());
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByLabelText(/^시작 연월/)).toBeTruthy();
  });
});
