import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import axios from 'axios';
import { toast } from 'react-hot-toast';

import FeeSettingsForm from '@/components/organisms/forms/FeeSettingsForm';

jest.mock('react-hot-toast', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

const RANGE_MESSAGE = '휴회 최대 개월 수는 1~12 사이로 정해주세요';
const MONTHS_LABEL = '휴회 신청 — 한 번에 신청할 수 있는 최대 개월 수';

let queryClient: QueryClient;

function renderForm() {
  return render(
    <QueryClientProvider client={queryClient}>
      <FeeSettingsForm clubId="1" />
    </QueryClientProvider>
  );
}

const submit = async () => {
  await act(async () => {
    fireEvent.submit(document.querySelector('form') as HTMLFormElement);
  });
};

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  jest.spyOn(axios, 'get').mockResolvedValue({
    data: { feeBankAccount: '카카오뱅크 0000', leaveRequestMaxMonths: 2 },
  } as never);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

describe('회비 설정 폼', () => {
  it('불러온 값을 채우고 도움말·예시를 보인다', async () => {
    renderForm();

    const account = (await screen.findByLabelText(
      '회비 계좌'
    )) as HTMLInputElement;
    await waitFor(() => expect(account.value).toBe('카카오뱅크 0000'));
    expect(
      (screen.getByLabelText(MONTHS_LABEL) as HTMLInputElement).value
    ).toBe('2');
    expect(account.placeholder).toBe('카카오뱅크 0000-00-0000000 예금주 OOO');
    expect(
      screen.getByText(
        '비우면 회원의 회비·휴회 화면에 입금 안내가 나오지 않아요.'
      )
    ).toBeTruthy();
  });

  it('저장하면 계좌와 숫자로 바꾼 개월 수를 PUT 하고 캐시를 비운다', async () => {
    const put = jest
      .spyOn(axios, 'put')
      .mockResolvedValue({ data: {} } as never);
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
    renderForm();
    const account = (await screen.findByLabelText(
      '회비 계좌'
    )) as HTMLInputElement;
    await waitFor(() => expect(account.value).toBe('카카오뱅크 0000'));

    fireEvent.change(screen.getByLabelText(MONTHS_LABEL), {
      target: { value: '3' },
    });
    await submit();

    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put).toHaveBeenCalledWith('/api/clubs/1/custom/fee', {
      feeBankAccount: '카카오뱅크 0000',
      leaveRequestMaxMonths: 3,
    });
    expect(typeof put.mock.calls[0][1]).toBe('object');
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('회비 설정을 저장했습니다')
    );
    const keys = invalidate.mock.calls.map(
      (call) => (call[0] as { queryKey: unknown[] }).queryKey
    );
    expect(keys).toContainEqual(['feeSettings', '1']);
    expect(keys).toContainEqual(['memberFeeHistory', '1']);
  });

  it('개월 수를 비우거나 범위 밖이면 서버를 부르지 않고 안내한다', async () => {
    const put = jest
      .spyOn(axios, 'put')
      .mockResolvedValue({ data: {} } as never);
    renderForm();
    await waitFor(() =>
      expect(
        (screen.getByLabelText('회비 계좌') as HTMLInputElement).value
      ).toBe('카카오뱅크 0000')
    );

    for (const value of ['', '0', '13', '1.5']) {
      fireEvent.change(screen.getByLabelText(MONTHS_LABEL), {
        target: { value },
      });
      await submit();
      expect((await screen.findByRole('alert')).textContent).toBe(
        RANGE_MESSAGE
      );
    }
    expect(put).not.toHaveBeenCalled();
  });

  it('서버가 400이면 그 메시지를 오류 토스트로 보인다', async () => {
    jest.spyOn(axios, 'put').mockRejectedValue({
      isAxiosError: true,
      response: { data: { error: '계좌는 100자까지 쓸 수 있습니다' } },
    });
    jest.spyOn(axios, 'isAxiosError').mockReturnValue(true);
    renderForm();
    await waitFor(() =>
      expect(
        (screen.getByLabelText('회비 계좌') as HTMLInputElement).value
      ).toBe('카카오뱅크 0000')
    );

    await submit();

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        '계좌는 100자까지 쓸 수 있습니다'
      )
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('저장하는 동안 버튼을 막는다', async () => {
    let resolve: (v: unknown) => void = () => {};
    jest.spyOn(axios, 'put').mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }) as never
    );
    renderForm();
    await waitFor(() =>
      expect(
        (screen.getByLabelText('회비 계좌') as HTMLInputElement).value
      ).toBe('카카오뱅크 0000')
    );

    await submit();

    const button = screen.getByRole('button', { name: '저장 중...' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    await act(async () => resolve({ data: {} }));
  });
});
