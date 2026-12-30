import { useState } from 'react';

import { toast } from 'react-hot-toast';

import {
  useCreateLeaveRequest,
  useLeaveRequestPreview,
  useMyLeaveRequests,
} from '@/hooks/membership-fee/useLeaveRequests';

import { DEFAULT_LEAVE_REQUEST_MAX_MONTHS } from '@/lib/membership-fee/leaveRequest';

import { LeaveRequestSheet, LeaveRequestValue } from './LeaveRequestSheet';

interface MyLeaveRequestSheetProps {
  clubId: string;
  open: boolean;
  onClose: () => void;
}

const EMPTY_VALUE: LeaveRequestValue = { start: '', end: '', reason: '' };

const messageOf = (error: unknown, fallback: string) =>
  (error instanceof Error && error.message) || fallback;

/**
 * 회비·휴회의 휴회 신청 시트. 입력값·미리보기·신청을 맡는다.
 * 화면 머리와 아래 휴회 묶음의 [휴회 신청]이 함께 연다.
 * 납부 이력 부품 바깥에 두므로, 고른 해의 이력을 다시 읽는 중이거나 읽지 못해도 열리고
 * 연도를 바꿔도 쓰던 입력이 남는다.
 */
export function MyLeaveRequestSheet({
  clubId,
  open,
  onClose,
}: MyLeaveRequestSheetProps) {
  // 아래 휴회 묶음과 같은 쿼리 키라 요청이 더 생기지 않는다
  const { data } = useMyLeaveRequests(clubId);
  const createRequest = useCreateLeaveRequest(clubId);
  const [value, setValue] = useState(EMPTY_VALUE);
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
      onClose();
      setValue(EMPTY_VALUE);
    } catch (error) {
      toast.error(messageOf(error, '휴회 신청에 실패했습니다'));
    }
  };

  return (
    <LeaveRequestSheet
      open={open}
      onClose={onClose}
      maxMonths={maxMonths}
      preview={preview}
      value={value}
      onChange={setValue}
      onSubmit={() => void submit()}
      submitting={createRequest.isPending}
    />
  );
}

export default MyLeaveRequestSheet;
