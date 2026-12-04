import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { LeaveRequestSheet } from '@/components/organisms/membership-fee/LeaveRequestSheet';

import type { LeaveRequestPreview } from '@/types/leave-request.types';

const FILLED = { start: '2026-12', end: '2027-01', reason: '개인 사정' };
const OK: LeaveRequestPreview = { months: 2, paidCount: 0, error: null };

const renderSheet = async (
  over: Partial<Parameters<typeof LeaveRequestSheet>[0]> = {}
) => {
  const onSubmit = jest.fn();
  const onChange = jest.fn();
  const onClose = jest.fn();
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(
      <LeaveRequestSheet
        open
        onClose={onClose}
        maxMonths={2}
        preview={OK}
        value={FILLED}
        onChange={onChange}
        onSubmit={onSubmit}
        submitting={false}
        {...over}
      />
    );
  });
  return { ...view, onSubmit, onChange, onClose };
};

const submitButton = () =>
  screen.getByRole('button', { name: '신청' }) as HTMLButtonElement;

describe('LeaveRequestSheet', () => {
  it('제목과 세 칸, 안내 두 줄을 보인다', async () => {
    await renderSheet({ maxMonths: 3 });
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('휴회 신청', { selector: 'h2' })).toBeTruthy();
    expect(dialog.getByLabelText(/^시작 연월/)).toHaveProperty('type', 'month');
    expect(dialog.getByLabelText(/^끝나는 연월/)).toHaveProperty(
      'type',
      'month'
    );
    const reason = dialog.getByLabelText(/^사유/) as HTMLInputElement;
    expect(reason.maxLength).toBe(50);
    expect(reason.placeholder).toBe('예: 병가, 출산, 부상, 개인 사정');
    expect(
      dialog.getByText('한 번에 최대 3개월까지 신청할 수 있어요')
    ).toBeTruthy();
    expect(dialog.getByText('임원이 승인하면 휴회가 돼요')).toBeTruthy();
  });

  it('칸을 바꾸면 나머지 값은 두고 onChange로 알린다', async () => {
    const { onChange } = await renderSheet();
    fireEvent.change(screen.getByLabelText(/^시작 연월/), {
      target: { value: '2026-11' },
    });
    expect(onChange).toHaveBeenLastCalledWith({ ...FILLED, start: '2026-11' });
    fireEvent.change(screen.getByLabelText(/^끝나는 연월/), {
      target: { value: '2027-02' },
    });
    expect(onChange).toHaveBeenLastCalledWith({ ...FILLED, end: '2027-02' });
    fireEvent.change(screen.getByLabelText(/^사유/), {
      target: { value: '출산' },
    });
    expect(onChange).toHaveBeenLastCalledWith({ ...FILLED, reason: '출산' });
  });

  it('preview.error가 있으면 칸 아래 빨간 글로 보이고 [신청]이 잠긴다', async () => {
    await renderSheet({
      preview: {
        months: 3,
        paidCount: 0,
        error: '최대 2개월까지 신청할 수 있습니다',
      },
    });
    const error = screen.getByText('최대 2개월까지 신청할 수 있습니다');
    expect(error.className).toContain('text-negative');
    expect(submitButton().disabled).toBe(true);
  });

  it('paidCount가 있으면 다음 달로 넘어간다는 안내를 보인다', async () => {
    await renderSheet({ preview: { months: 2, paidCount: 1, error: null } });
    expect(
      screen.getByText('이 기간에 낸 회비 1건은 승인되면 다음 달로 넘어가요')
    ).toBeTruthy();
  });

  it('paidCount가 0이면 이월 안내가 없다', async () => {
    await renderSheet();
    expect(screen.queryByText(/다음 달로 넘어가요/)).toBeNull();
  });

  it('막히는 범위에는 이월 안내를 같이 보이지 않는다', async () => {
    await renderSheet({ preview: { months: 3, paidCount: 2, error: '막힘' } });
    expect(screen.queryByText(/다음 달로 넘어가요/)).toBeNull();
  });

  it('다 차고 preview가 정상이면 [신청]이 눌리고 onSubmit이 불린다', async () => {
    const { onSubmit } = await renderSheet();
    expect(submitButton().disabled).toBe(false);
    fireEvent.click(submitButton());
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('preview가 아직 없으면 [신청]이 잠긴다', async () => {
    await renderSheet({ preview: undefined });
    expect(submitButton().disabled).toBe(true);
  });

  it.each([
    ['시작', { ...FILLED, start: '' }],
    ['끝', { ...FILLED, end: '' }],
    ['사유', { ...FILLED, reason: '' }],
    ['공백뿐인 사유', { ...FILLED, reason: '   ' }],
  ])('%s 칸이 비면 [신청]이 잠긴다', async (_name, value) => {
    await renderSheet({ value });
    expect(submitButton().disabled).toBe(true);
  });

  it('신청 중에는 [신청]이 잠긴다', async () => {
    await renderSheet({ submitting: true });
    expect(
      (
        screen.getByRole('button', {
          name: /신청/,
          hidden: false,
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
  });

  it('open이 false면 아무것도 그리지 않는다', async () => {
    await renderSheet({ open: false });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
