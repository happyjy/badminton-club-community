import { Button } from '@/components/atoms/buttons/Button';
import { Input } from '@/components/atoms/inputs/Input';
import { FormField } from '@/components/molecules/form/FormField';
import { Sheet } from '@/components/organisms/sheet/Sheet';

import type { LeaveRequestPreview } from '@/types/leave-request.types';

export interface LeaveRequestValue {
  /** 'YYYY-MM' */
  start: string;
  end: string;
  reason: string;
}

interface LeaveRequestSheetProps {
  open: boolean;
  onClose: () => void;
  /** 한 번에 신청할 수 있는 최대 개월 수 (안내 문구) */
  maxMonths: number;
  /** 서버가 본 이 범위의 판정. 범위를 바꾸어 다시 읽는 동안은 undefined */
  preview: LeaveRequestPreview | undefined;
  value: LeaveRequestValue;
  onChange: (value: LeaveRequestValue) => void;
  onSubmit: () => void;
  submitting: boolean;
}

/** 회원이 휴회를 신청하는 시트. [신청]은 세 칸이 차고 서버 판정이 통과했을 때만 눌린다 */
export function LeaveRequestSheet({
  open,
  onClose,
  maxMonths,
  preview,
  value,
  onChange,
  onSubmit,
  submitting,
}: LeaveRequestSheetProps) {
  const canSubmit =
    value.start !== '' &&
    value.end !== '' &&
    value.reason.trim() !== '' &&
    preview !== undefined &&
    !preview.error &&
    !submitting;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="휴회 신청"
      footer={
        <div className="flex justify-end">
          <Button
            type="button"
            onClick={onSubmit}
            disabled={!canSubmit}
            pending={submitting}
            pendingText="신청 중…"
            pendingPosition="left"
          >
            신청
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <FormField label="시작 연월" required>
          <Input
            type="month"
            value={value.start}
            onChange={(e) => onChange({ ...value, start: e.target.value })}
          />
        </FormField>
        <FormField label="끝나는 연월" required>
          <Input
            type="month"
            value={value.end}
            onChange={(e) => onChange({ ...value, end: e.target.value })}
          />
        </FormField>
        <FormField label="사유" required>
          <Input
            value={value.reason}
            maxLength={50}
            placeholder="예: 병가, 출산, 부상, 개인 사정"
            onChange={(e) => onChange({ ...value, reason: e.target.value })}
          />
        </FormField>

        {preview?.error && (
          <p role="alert" className="text-footnote text-negative">
            {preview.error}
          </p>
        )}
        {preview && !preview.error && preview.paidCount > 0 && (
          <p className="text-footnote text-secondary">
            {`이 기간에 낸 회비 ${preview.paidCount}건은 승인되면 다음 달로 넘어가요`}
          </p>
        )}

        <div className="space-y-1 text-footnote text-secondary">
          <p>한 번에 최대 {maxMonths}개월까지 신청할 수 있어요</p>
          <p>임원이 승인하면 휴회가 돼요</p>
        </div>
      </div>
    </Sheet>
  );
}

export default LeaveRequestSheet;
