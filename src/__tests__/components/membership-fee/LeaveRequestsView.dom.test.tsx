import { ComponentProps } from 'react';

import { describe, expect, it, jest } from '@jest/globals';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import { LeaveRequestsView } from '@/components/organisms/membership-fee/LeaveRequestsView';

import type { AdminLeaveRequestItem } from '@/types/leave-request.types';

type Props = ComponentProps<typeof LeaveRequestsView>;

const request = (
  over: Partial<AdminLeaveRequestItem> = {}
): AdminLeaveRequestItem => ({
  id: 5,
  userId: 1,
  memberName: '회원 A',
  startYear: 2026,
  startMonth: 12,
  endYear: 2027,
  endMonth: 1,
  months: 2,
  reason: '개인 사정',
  status: 'PENDING',
  createdAt: '2026-11-29T03:00:00.000Z',
  decidedAt: null,
  rejectReason: null,
  paidCount: 0,
  decidedByName: null,
  ...over,
});

const render_ = (over: Partial<Props> = {}) => {
  const props: Props = {
    status: 'pending',
    onChangeStatus: jest.fn(),
    requests: [request(), request({ id: 6, memberName: '회원 B' })],
    isLoading: false,
    onApprove: jest.fn(async () => true) as Props['onApprove'],
    onReject: jest.fn(async () => true) as Props['onReject'],
    busy: false,
    ...over,
  };
  return { props, ...render(<LeaveRequestsView {...props} />) };
};

const table = () => within(screen.getByTestId('data-table-table'));
const openRow = async (name = '회원 A') => {
  await act(async () => {
    fireEvent.click(table().getByText(name));
  });
};
/** 닫는 전환이 끝날 만큼 기다린다. 닫혔어야 할 시트가 남아 있는지 가려 낼 때 쓴다 */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 400));
  });
const sheet = () => within(screen.getByRole('dialog'));
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el);
  });
};

describe('LeaveRequestsView 목록', () => {
  it('열과 상태 글을 보인다', () => {
    render_();
    for (const header of ['회원', '기간', '사유', '신청일', '상태']) {
      expect(
        table().getByRole('columnheader', { name: new RegExp(header) })
      ).toBeTruthy();
    }
    expect(table().getAllByText('회원 A').length).toBe(1);
    expect(table().getAllByText('2026.12 ~ 2027.01 · 2개월').length).toBe(2);
    expect(table().getAllByText('개인 사정').length).toBe(2);
    // 2026-11-29 03:00Z = 한국 11월 29일 낮 12시
    expect(table().getAllByText('11월 29일').length).toBe(2);
    expect(table().getAllByText('신청 중').length).toBe(2);
  });

  it('신청일은 한국 날짜로 읽는다', () => {
    render_({
      requests: [request({ createdAt: '2026-11-30T16:00:00.000Z' })],
    });
    expect(table().getByText('12월 1일')).toBeTruthy();
  });

  it('보기 전환은 "보기" 묶음의 대기·처리됨이다', async () => {
    const { props } = render_();
    const group = screen.getByRole('radiogroup', { name: '보기' });
    expect(
      within(group)
        .getByRole('radio', { name: '대기' })
        .getAttribute('aria-checked')
    ).toBe('true');
    await click(within(group).getByRole('radio', { name: '처리됨' }));
    expect(props.onChangeStatus).toHaveBeenCalledWith('decided');
  });

  it('휴대폰 리스트는 회원·기간과 사유·상태를 보인다', () => {
    render_();
    const list = within(screen.getByTestId('data-table-list'));
    expect(list.getAllByText('회원 A').length).toBe(1);
    expect(
      list.getAllByText('2026.12 ~ 2027.01 · 2개월 · 개인 사정').length
    ).toBe(2);
    expect(list.getAllByText('신청 중').length).toBe(2);
  });

  it('상태 글: 승인·거절됨·취소됨', () => {
    render_({
      status: 'decided',
      requests: [
        request({ id: 1, memberName: '회원 A', status: 'APPROVED' }),
        request({ id: 2, memberName: '회원 B', status: 'REJECTED' }),
        request({ id: 3, memberName: '회원 C', status: 'CANCELED' }),
      ],
    });
    expect(table().getByText('승인')).toBeTruthy();
    expect(table().getByText('거절됨')).toBeTruthy();
    expect(table().getByText('취소됨')).toBeTruthy();
  });

  it('빈 문구는 보기마다 다르다', () => {
    const { unmount } = render_({ requests: [] });
    expect(screen.getByText('대기 중인 휴회 신청이 없어요')).toBeTruthy();
    unmount();
    render_({ status: 'decided', requests: [] });
    expect(screen.getByText('처리한 휴회 신청이 없어요')).toBeTruthy();
  });

  it('불러오는 중에는 빈 문구를 보이지 않는다', () => {
    render_({ requests: undefined, isLoading: true });
    expect(screen.queryByText('대기 중인 휴회 신청이 없어요')).toBeNull();
  });
});

describe('LeaveRequestsView 상세 시트', () => {
  it('행을 누르면 회원·기간·사유·신청일을 보인다', async () => {
    render_();
    expect(screen.queryByRole('dialog')).toBeNull();
    await openRow();
    expect(sheet().getByText('휴회 신청', { selector: 'h2' })).toBeTruthy();
    expect(sheet().getByText('회원 A')).toBeTruthy();
    expect(sheet().getByText('2026.12 ~ 2027.01 · 2개월')).toBeTruthy();
    expect(sheet().getByText('개인 사정')).toBeTruthy();
    expect(sheet().getByText('11월 29일')).toBeTruthy();
  });

  it('낸 회비가 있을 때만 안내한다', async () => {
    const { unmount } = render_({
      requests: [request({ paidCount: 2 })],
    });
    await openRow();
    expect(
      sheet().getByText('이 기간에 낸 회비 2건 (승인하면 다음 의무월로 넘김)')
    ).toBeTruthy();
    unmount();
    render_();
    await openRow();
    expect(sheet().queryByText(/이 기간에 낸 회비/)).toBeNull();
  });

  it('대기 신청은 [거절] [승인]을 보이고 처리 정보는 없다', async () => {
    render_();
    await openRow();
    expect(sheet().getByRole('button', { name: '거절' })).toBeTruthy();
    expect(sheet().getByRole('button', { name: '승인' })).toBeTruthy();
    expect(sheet().queryByText('처리한 임원')).toBeNull();
    expect(sheet().queryByText('처리일')).toBeNull();
  });

  it('[승인]은 그 신청 번호로 onApprove를 부르고, 성공하면 시트를 닫는다', async () => {
    const { props } = render_();
    await openRow();
    await click(sheet().getByRole('button', { name: '승인' }));
    expect(props.onApprove).toHaveBeenCalledWith(5);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('승인이 실패하면 시트를 그대로 둔다', async () => {
    const { props } = render_({
      onApprove: jest.fn(async () => false) as Props['onApprove'],
    });
    await openRow();
    await click(sheet().getByRole('button', { name: '승인' }));
    expect(props.onApprove).toHaveBeenCalledTimes(1);
    await settle();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('[거절]을 누르면 사유 칸이 나오고, 사유가 있어야 [거절 확정]이 눌린다', async () => {
    const { props } = render_();
    await openRow();
    expect(sheet().queryByLabelText(/^거절 사유/)).toBeNull();
    await click(sheet().getByRole('button', { name: '거절' }));

    const reason = sheet().getByLabelText(/^거절 사유/) as HTMLTextAreaElement;
    expect(reason.maxLength).toBe(100);
    const confirmButton = sheet().getByRole('button', {
      name: '거절 확정',
    }) as HTMLButtonElement;
    expect(confirmButton.disabled).toBe(true);

    fireEvent.change(reason, { target: { value: '   ' } });
    expect(confirmButton.disabled).toBe(true);

    fireEvent.change(reason, { target: { value: '  증빙이 필요해요 ' } });
    expect(confirmButton.disabled).toBe(false);
    await click(confirmButton);
    expect(props.onReject).toHaveBeenCalledWith(5, '증빙이 필요해요');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('거절이 실패하면 시트와 적은 사유를 그대로 둔다', async () => {
    render_({ onReject: jest.fn(async () => false) as Props['onReject'] });
    await openRow();
    await click(sheet().getByRole('button', { name: '거절' }));
    fireEvent.change(sheet().getByLabelText(/^거절 사유/), {
      target: { value: '증빙이 필요해요' },
    });
    await click(sheet().getByRole('button', { name: '거절 확정' }));
    await settle();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(
      (sheet().getByLabelText(/^거절 사유/) as HTMLTextAreaElement).value
    ).toBe('증빙이 필요해요');
  });

  it('다시 열면 거절 입력은 비어 있고 승인·거절 버튼부터 보인다', async () => {
    render_();
    await openRow();
    await click(sheet().getByRole('button', { name: '거절' }));
    fireEvent.change(sheet().getByLabelText(/^거절 사유/), {
      target: { value: '증빙이 필요해요' },
    });
    await click(sheet().getByRole('button', { name: '닫기' }));
    await settle();
    await openRow();
    expect(sheet().queryByLabelText(/^거절 사유/)).toBeNull();
    expect(sheet().getByRole('button', { name: '승인' })).toBeTruthy();
    await click(sheet().getByRole('button', { name: '거절' }));
    expect(
      (sheet().getByLabelText(/^거절 사유/) as HTMLTextAreaElement).value
    ).toBe('');
  });

  it('처리 중(busy)에는 승인·거절 버튼이 잠긴다', async () => {
    render_({ busy: true });
    await openRow();
    // 승인 버튼은 처리 중이면 글자 대신 "로딩 중" 표시가 된다
    expect(
      (sheet().getByRole('button', { name: '로딩 중' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(
      (sheet().getByRole('button', { name: '거절' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
  });

  it('처리됨 보기에서는 처리한 임원·처리일·거절 사유를 보이고 버튼은 없다', async () => {
    render_({
      status: 'decided',
      requests: [
        request({
          status: 'REJECTED',
          decidedByName: '임원 가',
          decidedAt: '2026-11-30T03:00:00.000Z',
          rejectReason: '증빙이 필요해요',
        }),
      ],
    });
    await openRow();
    expect(sheet().getByText('처리한 임원')).toBeTruthy();
    expect(sheet().getByText('임원 가')).toBeTruthy();
    expect(sheet().getByText('처리일')).toBeTruthy();
    expect(sheet().getByText('11월 30일')).toBeTruthy();
    expect(sheet().getByText('거절 사유')).toBeTruthy();
    expect(sheet().getByText('증빙이 필요해요')).toBeTruthy();
    expect(sheet().queryByRole('button', { name: '승인' })).toBeNull();
    expect(sheet().queryByRole('button', { name: '거절' })).toBeNull();
  });

  it('대기 신청에는 처리 정보가 남아 있어도 보이지 않는다', async () => {
    render_({
      requests: [
        request({
          decidedByName: '임원 가',
          decidedAt: '2026-11-30T03:00:00.000Z',
          rejectReason: '증빙이 필요해요',
        }),
      ],
    });
    await openRow();
    expect(sheet().queryByText('처리한 임원')).toBeNull();
    expect(sheet().queryByText('처리일')).toBeNull();
    expect(sheet().queryByText('거절 사유')).toBeNull();
  });

  it('열려 있던 신청이 목록에서 사라진 뒤 다른 신청을 열면 거절 입력이 비어 있다', async () => {
    const a = request({ id: 5, memberName: '회원 A' });
    const b = request({ id: 6, memberName: '회원 B' });
    const props: Props = {
      status: 'pending',
      onChangeStatus: jest.fn(),
      requests: [a, b],
      isLoading: false,
      onApprove: jest.fn(async () => true) as Props['onApprove'],
      onReject: jest.fn(async () => true) as Props['onReject'],
      busy: false,
    };
    const { rerender } = render(<LeaveRequestsView {...props} />);
    await openRow('회원 A');
    await click(sheet().getByRole('button', { name: '거절' }));
    fireEvent.change(sheet().getByLabelText(/^거절 사유/), {
      target: { value: 'A의 거절 사유' },
    });
    // 다른 임원이 처리해 A가 목록에서 빠진다
    rerender(<LeaveRequestsView {...props} requests={[b]} />);
    await settle();
    await openRow('회원 B');
    expect(sheet().queryByLabelText(/^거절 사유/)).toBeNull();
    expect(sheet().getByRole('button', { name: '승인' })).toBeTruthy();
    await click(sheet().getByRole('button', { name: '거절' }));
    expect(
      (sheet().getByLabelText(/^거절 사유/) as HTMLTextAreaElement).value
    ).toBe('');
  });

  it.each(['APPROVED', 'REJECTED', 'CANCELED'] as const)(
    '%s 신청에는 "이 기간에 낸 회비" 안내를 보이지 않는다',
    async (status) => {
      render_({
        status: 'decided',
        requests: [request({ status, paidCount: 2 })],
      });
      await openRow();
      expect(sheet().queryByText(/이 기간에 낸 회비/)).toBeNull();
    }
  );

  it('승인된 신청에는 거절 사유 줄이 없다', async () => {
    render_({
      status: 'decided',
      requests: [
        request({
          status: 'APPROVED',
          decidedByName: '임원 가',
          decidedAt: '2026-11-30T03:00:00.000Z',
        }),
      ],
    });
    await openRow();
    expect(sheet().queryByText('거절 사유')).toBeNull();
  });
});
