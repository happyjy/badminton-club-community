import { useState } from 'react';

import { toast } from 'react-hot-toast';

import { Button } from '@/components/atoms/buttons/Button';
import { ListGroup } from '@/components/molecules/list/ListGroup';
import { ListRow } from '@/components/molecules/list/ListRow';
import { useConfirm } from '@/components/organisms/sheet/ConfirmProvider';
import { Sheet } from '@/components/organisms/sheet/Sheet';

import {
  useCancelLeaveRequest,
  useMyLeaveRequests,
} from '@/hooks/membership-fee/useLeaveRequests';

import {
  DEFAULT_LEAVE_REQUEST_MAX_MONTHS,
  formatLeaveRange,
} from '@/lib/membership-fee/leaveRequest';
import type { LeaveRequestItem } from '@/types/leave-request.types';
import type { FeeHistoryLeave } from '@/types/membership-fee.types';

import { MyLeaveView } from './MyLeaveView';

interface MyLeaveSectionProps {
  clubId: string;
  year: number;
  /** 승인되어 등록된 휴회 (납부 이력이 준 것) */
  leaves: FeeHistoryLeave[];
  /** 회비 대상이 아니면 새로 신청할 수 없다 (대기 중인 신청은 취소할 수 있다) */
  canRequest: boolean;
  /**
   * [휴회 신청]을 누르면 부른다. 신청 시트(MyLeaveRequestSheet)는 화면 머리의 버튼도 함께 열므로
   * 화면이 납부 이력 부품 바깥에 둔다.
   */
  onOpenRequest: () => void;
}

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
 * 회비·휴회의 휴회 묶음: 신청 목록을 읽어 MyLeaveView로 그리고,
 * 대기 신청의 상세·취소를 맡는다.
 */
export function MyLeaveSection({
  clubId,
  year,
  leaves,
  canRequest,
  onOpenRequest,
}: MyLeaveSectionProps) {
  const confirm = useConfirm();
  const { data } = useMyLeaveRequests(clubId);
  const cancelRequest = useCancelLeaveRequest(clubId);

  const [selected, setSelected] = useState<LeaveRequestItem | null>(null);

  const maxMonths = data?.maxMonths ?? DEFAULT_LEAVE_REQUEST_MAX_MONTHS;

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
        onOpenRequest={onOpenRequest}
        onSelectPending={setSelected}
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
