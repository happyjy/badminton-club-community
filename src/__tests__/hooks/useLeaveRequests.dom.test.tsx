/**
 * 휴회 신청 훅: 요청 주소·키, 성공 뒤 비우는 캐시, 실패 사유 다시 던지기.
 */
import { ReactNode } from 'react';

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import axios from 'axios';

import {
  LEAVE_REQUESTS_KEY,
  useAdminLeaveRequests,
  useApproveLeaveRequest,
  useCancelLeaveRequest,
  useCreateLeaveRequest,
  useLeaveRequestPreview,
  useMyLeaveRequests,
  useRejectLeaveRequest,
} from '@/hooks/membership-fee/useLeaveRequests';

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

const mockGet = axios.get as jest.MockedFunction<typeof axios.get>;
const mockPost = axios.post as jest.MockedFunction<typeof axios.post>;

function setup<T>(useHook: () => T) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(useHook, { wrapper });
  const invalidatedKeys = () =>
    invalidate.mock.calls.map(([filters]) => filters?.queryKey);
  return { ...view, client, invalidatedKeys };
}

const serverError = (message: string) =>
  Object.assign(new Error('400'), {
    isAxiosError: true,
    response: { status: 400, data: { error: message, status: 400 } },
  });

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
});

describe('조회', () => {
  it('내 신청: 주소와 키', async () => {
    mockGet.mockResolvedValue({
      data: { data: { requests: [], maxMonths: 2 } },
    });
    const { result, client } = setup(() => useMyLeaveRequests('1'));

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockGet).toHaveBeenCalledWith('/api/clubs/1/leave-requests/my');
    expect(result.current.data).toEqual({ requests: [], maxMonths: 2 });
    expect(client.getQueryCache().getAll()[0].queryKey).toEqual([
      LEAVE_REQUESTS_KEY,
      '1',
      'my',
    ]);
  });

  it('미리보기: 둘 다 YYYY-MM일 때만 읽고, 키에 범위가 들어간다', async () => {
    mockGet.mockResolvedValue({
      data: { data: { months: 2, paidCount: 0, error: null } },
    });
    const { result, client } = setup(() =>
      useLeaveRequestPreview('1', '2026-12', '2027-01')
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockGet).toHaveBeenCalledWith(
      '/api/clubs/1/leave-requests/preview',
      {
        params: { start: '2026-12', end: '2027-01' },
      }
    );
    expect(client.getQueryCache().getAll()[0].queryKey).toEqual([
      LEAVE_REQUESTS_KEY,
      '1',
      'preview',
      '2026-12',
      '2027-01',
    ]);
  });

  it.each([
    ['', '2027-01'],
    ['2026-12', ''],
    ['2026-1', '2027-01'],
    ['2026-12', '2027-01-05'],
  ])('미리보기: 범위가 덜 찼으면(%s, %s) 읽지 않는다', (start, end) => {
    const { result } = setup(() => useLeaveRequestPreview('1', start, end));
    expect(mockGet).not.toHaveBeenCalled();
    expect(result.current.fetchStatus).toBe('idle');
  });

  it('미리보기: 범위를 바꾸면 새로 읽는 동안 이전 값을 보이지 않는다', async () => {
    mockGet.mockResolvedValueOnce({
      data: { data: { months: 1, paidCount: 0, error: null } },
    });
    let end = '2026-12';
    const { result, rerender } = setup(() =>
      useLeaveRequestPreview('1', '2026-12', end)
    );
    await waitFor(() => expect(result.current.data).toBeDefined());

    mockGet.mockReturnValueOnce(new Promise(() => {}));
    end = '2027-01';
    rerender();

    expect(result.current.data).toBeUndefined();
  });

  it('임원 목록: 보기에 따라 읽고 requests 묶음을 돌려준다', async () => {
    mockGet.mockResolvedValue({ data: { data: { requests: [] } } });
    const { result, client } = setup(() =>
      useAdminLeaveRequests('1', 'decided')
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockGet).toHaveBeenCalledWith('/api/clubs/1/leave-requests', {
      params: { status: 'decided' },
    });
    expect(result.current.data).toEqual({ requests: [] });
    expect(client.getQueryCache().getAll()[0].queryKey).toEqual([
      LEAVE_REQUESTS_KEY,
      '1',
      'admin',
      'decided',
    ]);
  });
});

describe('변경', () => {
  const ok = { data: { status: 200, data: { request: { id: 5 } } } };

  it('신청: 본문을 보내고 [키, clubId]만 비운다', async () => {
    mockPost.mockResolvedValue(ok);
    const { result, invalidatedKeys } = setup(() => useCreateLeaveRequest('1'));
    const input = { start: '2026-12', end: '2027-01', reason: '개인 사정' };

    await act(async () => {
      await result.current.mutateAsync(input);
    });

    expect(mockPost).toHaveBeenCalledWith('/api/clubs/1/leave-requests', input);
    expect(invalidatedKeys()).toEqual([[LEAVE_REQUESTS_KEY, '1']]);
  });

  it('취소: 신청 번호 주소로 보내고 [키, clubId]만 비운다', async () => {
    mockPost.mockResolvedValue(ok);
    const { result, invalidatedKeys } = setup(() => useCancelLeaveRequest('1'));

    await act(async () => {
      await result.current.mutateAsync(5);
    });

    expect(mockPost).toHaveBeenCalledWith(
      '/api/clubs/1/leave-requests/5/cancel'
    );
    expect(invalidatedKeys()).toEqual([[LEAVE_REQUESTS_KEY, '1']]);
  });

  it('승인: 신청·납부 대시보드·납부 이력을 비운다', async () => {
    mockPost.mockResolvedValue(ok);
    const { result, invalidatedKeys } = setup(() =>
      useApproveLeaveRequest('1')
    );

    await act(async () => {
      await result.current.mutateAsync(5);
    });

    expect(mockPost).toHaveBeenCalledWith(
      '/api/clubs/1/leave-requests/5/approve'
    );
    expect(invalidatedKeys()).toEqual([
      [LEAVE_REQUESTS_KEY, '1'],
      ['paymentDashboard', '1'],
      ['memberFeeHistory', '1'],
    ]);
  });

  it('거절: 사유를 보내고 신청·납부 대시보드를 비운다', async () => {
    mockPost.mockResolvedValue(ok);
    const { result, invalidatedKeys } = setup(() => useRejectLeaveRequest('1'));

    await act(async () => {
      await result.current.mutateAsync({ requestId: 5, reason: '기간 겹침' });
    });

    expect(mockPost).toHaveBeenCalledWith(
      '/api/clubs/1/leave-requests/5/reject',
      { reason: '기간 겹침' }
    );
    expect(invalidatedKeys()).toEqual([
      [LEAVE_REQUESTS_KEY, '1'],
      ['paymentDashboard', '1'],
    ]);
  });

  it.each([
    [
      '신청',
      () => useCreateLeaveRequest('1'),
      { start: 'a', end: 'b', reason: 'c' },
    ],
    ['취소', () => useCancelLeaveRequest('1'), 5],
    ['승인', () => useApproveLeaveRequest('1'), 5],
    ['거절', () => useRejectLeaveRequest('1'), { requestId: 5, reason: 'x' }],
  ] as const)(
    '%s 실패: 서버 사유를 Error로 다시 던지고 캐시는 그대로',
    async (_n, useHook, input) => {
      mockPost.mockRejectedValue(serverError('이미 처리된 신청입니다'));
      const { result, invalidatedKeys } = setup(useHook as () => any);

      await act(async () => {
        await expect(
          result.current.mutateAsync(input as never)
        ).rejects.toThrow('이미 처리된 신청입니다');
      });
      expect(invalidatedKeys()).toEqual([]);
    }
  );
});
