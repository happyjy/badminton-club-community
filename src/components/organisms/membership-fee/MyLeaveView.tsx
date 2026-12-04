import { Button } from '@/components/atoms/buttons/Button';
import { StatusChip } from '@/components/atoms/StatusChip';
import { ListGroup } from '@/components/molecules/list/ListGroup';
import { ListRow } from '@/components/molecules/list/ListRow';

import { formatLeaveRange } from '@/lib/membership-fee/leaveRequest';
import type { LeaveRequestItem } from '@/types/leave-request.types';
import type { FeeHistoryLeave } from '@/types/membership-fee.types';

interface MyLeaveViewProps {
  /** 보고 있는 해. 거절된 신청은 이 해와 겹치는 것만 보인다 */
  year: number;
  /** 승인되어 등록된 휴회 (고른 해와 겹치는 것) */
  leaves: FeeHistoryLeave[];
  /** 내 신청 중 대기·거절 */
  requests: LeaveRequestItem[];
  /** 한 번에 신청할 수 있는 최대 개월 수 */
  maxMonths: number;
  canRequest: boolean;
  onOpenRequest: () => void;
  onSelectPending: (request: LeaveRequestItem) => void;
}

const withReason = (range: string, reason: string | null) =>
  reason ? `${range} · ${reason}` : range;

const requestRange = (request: LeaveRequestItem) =>
  formatLeaveRange(
    { year: request.startYear, month: request.startMonth },
    { year: request.endYear, month: request.endMonth }
  );

/**
 * 내 회비의 "휴회" 묶음. 신청 중 → 승인된 휴회 → 거절 순서로 줄을 보인다.
 * 줄이 없고 신청도 못 하면 묶음 자체를 그리지 않는다.
 */
export function MyLeaveView({
  year,
  leaves,
  requests,
  canRequest,
  onOpenRequest,
  onSelectPending,
}: MyLeaveViewProps) {
  const pending = requests.filter((r) => r.status === 'PENDING');
  const rejected = requests.filter(
    (r) => r.status === 'REJECTED' && r.startYear <= year && r.endYear >= year
  );

  if (!canRequest && pending.length + leaves.length + rejected.length === 0) {
    return null;
  }

  return (
    <ListGroup label="휴회">
      {canRequest && (
        <div className="px-4 py-3">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={onOpenRequest}
          >
            휴회 신청
          </Button>
        </div>
      )}
      {pending.map((request) => (
        <ListRow
          key={`pending-${request.id}`}
          title={withReason(requestRange(request), request.reason)}
          trailing={
            <StatusChip domain="leaveRequest" status="PENDING">
              신청 중
            </StatusChip>
          }
          onClick={() => onSelectPending(request)}
        />
      ))}
      {leaves.map((leave) => (
        <ListRow
          key={`leave-${leave.startYear}-${leave.startMonth}`}
          title={withReason(
            formatLeaveRange(
              { year: leave.startYear, month: leave.startMonth },
              leave.endYear != null && leave.endMonth != null
                ? { year: leave.endYear, month: leave.endMonth }
                : null
            ),
            leave.reason
          )}
          trailing={
            <StatusChip domain="feeMonth" status="LEAVE">
              휴회
            </StatusChip>
          }
        />
      ))}
      {rejected.map((request) => (
        <ListRow
          key={`rejected-${request.id}`}
          title={withReason(requestRange(request), request.reason)}
          subtitle={request.rejectReason ?? undefined}
          trailing={
            <StatusChip domain="leaveRequest" status="REJECTED">
              거절됨
            </StatusChip>
          }
        />
      ))}
    </ListGroup>
  );
}

export default MyLeaveView;
