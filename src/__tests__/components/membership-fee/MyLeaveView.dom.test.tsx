import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';

import { MyLeaveView } from '@/components/organisms/membership-fee/MyLeaveView';

import type { LeaveRequestItem } from '@/types/leave-request.types';
import type { FeeHistoryLeave } from '@/types/membership-fee.types';

const request = (over: Partial<LeaveRequestItem> = {}): LeaveRequestItem => ({
  id: 5,
  startYear: 2026,
  startMonth: 12,
  endYear: 2027,
  endMonth: 1,
  months: 2,
  reason: '개인 사정',
  status: 'PENDING',
  createdAt: '2026-11-28T01:00:00.000Z',
  decidedAt: null,
  rejectReason: null,
  ...over,
});

const LEAVE: FeeHistoryLeave = {
  startYear: 2026,
  startMonth: 3,
  endYear: 2026,
  endMonth: 4,
  reason: '병가',
};

const renderView = (over: Partial<Parameters<typeof MyLeaveView>[0]> = {}) => {
  const onOpenRequest = jest.fn();
  const onSelectPending = jest.fn();
  const view = render(
    <MyLeaveView
      year={2026}
      leaves={[LEAVE]}
      requests={[]}
      maxMonths={2}
      canRequest
      onOpenRequest={onOpenRequest}
      onSelectPending={onSelectPending}
      {...over}
    />
  );
  return { ...view, onOpenRequest, onSelectPending };
};

const rowOrder = () =>
  Array.from(document.querySelectorAll('section [class*="min-h-11"]')).map(
    (row) => row.textContent ?? ''
  );

describe('MyLeaveView', () => {
  it('"휴회" 묶음에 줄을 대기 → 승인 휴회 → 거절 순서로 보인다', () => {
    renderView({
      requests: [
        request({
          id: 7,
          status: 'REJECTED',
          startMonth: 6,
          startYear: 2026,
          endYear: 2026,
          endMonth: 6,
          reason: '출산',
          rejectReason: '기간이 겹쳐요',
        }),
        request({ id: 5 }),
      ],
    });

    expect(screen.getByText('휴회', { selector: 'h3' })).toBeTruthy();
    const rows = rowOrder().filter((text) => text.includes('·'));
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('2026.12 ~ 2027.01 · 개인 사정');
    expect(rows[0]).toContain('신청 중');
    expect(rows[1]).toContain('2026.03 ~ 2026.04 · 병가');
    expect(rows[1]).toContain('휴회');
    expect(rows[2]).toContain('2026.06 ~ 2026.06 · 출산');
    expect(rows[2]).toContain('거절됨');
    expect(rows[2]).toContain('기간이 겹쳐요');
  });

  it('끝이 없는 승인 휴회는 미정으로, 사유가 없으면 기간만 적는다', () => {
    renderView({
      leaves: [
        {
          startYear: 2026,
          startMonth: 12,
          endYear: null,
          endMonth: null,
          reason: null,
        },
      ],
    });
    expect(screen.getByText('2026.12 ~ 미정')).toBeTruthy();
  });

  it('고른 해와 겹치지 않는 거절은 숨긴다. 걸치는 거절은 보인다', () => {
    renderView({
      requests: [
        request({
          id: 8,
          status: 'REJECTED',
          startYear: 2025,
          startMonth: 5,
          endYear: 2025,
          endMonth: 6,
          reason: '지난해',
          rejectReason: '사유 A',
        }),
        request({
          id: 10,
          status: 'REJECTED',
          startYear: 2027,
          startMonth: 2,
          endYear: 2027,
          endMonth: 3,
          reason: '내년',
          rejectReason: '사유 C',
        }),
        request({
          id: 9,
          status: 'REJECTED',
          startYear: 2025,
          startMonth: 12,
          endYear: 2026,
          endMonth: 1,
          reason: '해를 걸침',
          rejectReason: '사유 B',
        }),
      ],
    });
    expect(screen.queryByText(/지난해/)).toBeNull();
    expect(screen.queryByText(/내년/)).toBeNull();
    expect(screen.getByText(/해를 걸침/)).toBeTruthy();
  });

  it('대기는 다른 해여도 보인다', () => {
    renderView({
      year: 2025,
      requests: [request()],
    });
    expect(screen.getByText(/2026\.12 ~ 2027\.01 · 개인 사정/)).toBeTruthy();
  });

  it('대기 줄을 누르면 그 신청으로 onSelectPending이 불린다', () => {
    const pending = request();
    const { onSelectPending } = renderView({ requests: [pending] });
    fireEvent.click(screen.getByText(/2026\.12 ~ 2027\.01 · 개인 사정/));
    expect(onSelectPending).toHaveBeenCalledWith(pending);
  });

  it('승인 휴회·거절 줄은 누를 수 없다', () => {
    renderView({
      requests: [
        request({
          id: 7,
          status: 'REJECTED',
          reason: '출산',
          startYear: 2026,
          startMonth: 6,
          endYear: 2026,
          endMonth: 6,
          rejectReason: '이유',
        }),
      ],
    });
    expect(screen.queryByRole('button', { name: /병가/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /출산/ })).toBeNull();
  });

  it('canRequest면 [휴회 신청]이 있고 누르면 onOpenRequest가 불린다', () => {
    const { onOpenRequest } = renderView();
    fireEvent.click(screen.getByRole('button', { name: '휴회 신청' }));
    expect(onOpenRequest).toHaveBeenCalledTimes(1);
  });

  it('canRequest가 false면 [휴회 신청]이 없다', () => {
    renderView({ canRequest: false });
    expect(screen.queryByRole('button', { name: '휴회 신청' })).toBeNull();
    expect(screen.getByText('2026.03 ~ 2026.04 · 병가')).toBeTruthy();
  });

  it('줄이 없고 신청도 못 하면 묶음을 숨긴다', () => {
    const { container } = renderView({ leaves: [], canRequest: false });
    expect(container.textContent).toBe('');
  });

  it('줄이 없어도 신청할 수 있으면 [휴회 신청]만 있는 묶음을 보인다', () => {
    renderView({ leaves: [] });
    expect(screen.getByText('휴회', { selector: 'h3' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '휴회 신청' })).toBeTruthy();
  });

  it('줄이 있고 신청은 못 하는 대기 신청도 묶음을 보인다', () => {
    renderView({ leaves: [], canRequest: false, requests: [request()] });
    expect(screen.getByText(/개인 사정/)).toBeTruthy();
  });
});
