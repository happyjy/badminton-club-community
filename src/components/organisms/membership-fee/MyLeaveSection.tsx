import { useState } from 'react';

import { toast } from 'react-hot-toast';

import { Button } from '@/components/atoms/buttons/Button';
import { ListGroup } from '@/components/molecules/list/ListGroup';
import { ListRow } from '@/components/molecules/list/ListRow';
import { useConfirm } from '@/components/organisms/sheet/ConfirmProvider';
import { Sheet } from '@/components/organisms/sheet/Sheet';

import {
  useCancelLeaveRequest,
  useCreateLeaveRequest,
  useLeaveRequestPreview,
  useMyLeaveRequests,
} from '@/hooks/membership-fee/useLeaveRequests';

import {
  DEFAULT_LEAVE_REQUEST_MAX_MONTHS,
  formatLeaveRange,
} from '@/lib/membership-fee/leaveRequest';
import type { LeaveRequestItem } from '@/types/leave-request.types';
import type { FeeHistoryLeave } from '@/types/membership-fee.types';

import { LeaveRequestSheet, LeaveRequestValue } from './LeaveRequestSheet';
import { MyLeaveView } from './MyLeaveView';

interface MyLeaveSectionProps {
  clubId: string;
  year: number;
  /** 승인되어 등록된 휴회 (납부 이력이 준 것) */
  leaves: FeeHistoryLeave[];
  /** 회비 대상이 아니면 새로 신청할 수 없다 (대기 중인 신청은 취소할 수 있다) */
  canRequest: boolean;
  /** 신청 시트가 열려 있는지. 화면 머리의 [휴회 신청]도 같은 시트를 열므로 화면이 갖는다 */
  requestOpen: boolean;
  onRequestOpenChange: (open: boolean) => void;
}

const EMPTY_VALUE: LeaveRequestValue = { start: '', end: '', reason: '' };

const messageOf = (error: unknown, fallback: string) =>
  (error instanceof Error && error.message) || fallback;

/** "2026년 11월 28일" (한국 시각) */
const formatCreatedAt = (iso: string) =>
  new Date(iso).toLocaleDateString('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

/**
 * 내 회비의 휴회: 신청 목록을 읽어 MyLeaveView로 그리고,
 * 신청 시트와 대기 신청의 상세·취소를 맡는다.
 */
export function MyLeaveSection({
  clubId,
  year,
  leaves,
  canRequest,
  requestOpen,
  onRequestOpenChange,
}: MyLeaveSectionProps) {
  const confirm = useConfirm();
  const { data } = useMyLeaveRequests(clubId);
  const createRequest = useCreateLeaveRequest(clubId);
  const cancelRequest = useCancelLeaveRequest(clubId);

  const [value, setValue] = useState(EMPTY_VALUE);
  const [selected, setSelected] = useState<LeaveRequestItem | null>(null);

  const { data: preview } = useLeaveRequestPreview(
    clubId,
    value.start,
    value.end
  );
  const maxMonths = data?.maxMonths ?? DEFAULT_LEAVE_REQUEST_MAX_MONTHS;

  const submit = async () => {
    try {
      await createRequest.mutateAsync({
        start: value.start,
        end: value.end,
        reason: value.reason,
      });
      toast.success('휴회를 신청했습니다');
      onRequestOpenChange(false);
      setValue(EMPTY_VALUE);
    } catch (error) {
      toast.error(messageOf(error, '휴회 신청에 실패했습니다'));
    }
  };

  const cancelSelected = async () => {
    if (!selected) return;
    const ok = await confirm({
      title: '휴회 신청을 취소할까요?',
      confirmLabel: '신청 취소',
      destructive: true,
    });
    if (!ok) return;
    try {
      await cancelRequest.mutateAsync(selected.id);
      toast.success('휴회 신청을 취소했습니다');
      setSelected(null);
    } catch (error) {
      toast.error(messageOf(error, '신청 취소에 실패했습니다'));
    }
  };

  return (
    <>
      <MyLeaveView
        year={year}
        leaves={leaves}
        requests={data?.requests ?? []}
        maxMonths={maxMonths}
        canRequest={canRequest}
        onOpenRequest={() => onRequestOpenChange(true)}
        onSelectPending={setSelected}
      />

      <LeaveRequestSheet
        open={requestOpen}
        onClose={() => onRequestOpenChange(false)}
        maxMonths={maxMonths}
        preview={preview}
        value={value}
        onChange={setValue}
        onSubmit={() => void submit()}
        submitting={createRequest.isPending}
      />

      <Sheet
        open={selected !== null}
        onClose={() => setSelected(null)}
        title="휴회 신청"
        footer={
          <div className="flex justify-end">
            <Button
              type="button"
              variant="destructive"
              onClick={() => void cancelSelected()}
              pending={cancelRequest.isPending}
              pendingText="취소 중…"
              pendingPosition="left"
            >
              신청 취소
            </Button>
          </div>
        }
      >
        {selected && (
          <ListGroup tone="inset">
            <ListRow
              title={formatLeaveRange(
                { year: selected.startYear, month: selected.startMonth },
                { year: selected.endYear, month: selected.endMonth }
              )}
              subtitle="기간"
            />
            <ListRow title={selected.reason} subtitle="사유" />
            <ListRow
              title={formatCreatedAt(selected.createdAt)}
              subtitle="신청일"
            />
          </ListGroup>
        )}
      </Sheet>
    </>
  );
}

export default MyLeaveSection;
