import { useState } from 'react';

import { Button } from '@/components/atoms/buttons/Button';
import { StatusChip } from '@/components/atoms/StatusChip';
import { Textarea } from '@/components/atoms/Textarea';
import { FormField } from '@/components/molecules/form/FormField';
import { SegmentedControl } from '@/components/molecules/SegmentedControl';
import { Sheet } from '@/components/organisms/sheet/Sheet';
import { DataTable } from '@/components/organisms/table/DataTable';
import { Toolbar } from '@/components/organisms/table/Toolbar';

import { formatLeaveRange } from '@/lib/membership-fee/leaveRequest';
import type {
  AdminLeaveRequestItem,
  LeaveRequestStatus,
} from '@/types/leave-request.types';

type View = 'pending' | 'decided';

interface LeaveRequestsViewProps {
  status: View;
  onChangeStatus: (status: View) => void;
  /** 아직 받지 못했으면 undefined */
  requests: AdminLeaveRequestItem[] | undefined;
  isLoading: boolean;
  /** 승인에 성공하면 true. true일 때 시트를 닫는다 */
  onApprove: (id: number) => Promise<boolean>;
  /** 거절에 성공하면 true. true일 때 시트를 닫는다 */
  onReject: (id: number, reason: string) => Promise<boolean>;
  /** 승인·거절을 처리하는 중 */
  busy: boolean;
}

const VIEW_OPTIONS: Array<{ value: View; label: string }> = [
  { value: 'pending', label: '대기' },
  { value: 'decided', label: '처리됨' },
];

const STATUS_LABEL: Record<LeaveRequestStatus, string> = {
  PENDING: '신청 중',
  APPROVED: '승인',
  REJECTED: '거절됨',
  CANCELED: '취소됨',
};

const REJECT_REASON_MAX = 100;

const KST = { timeZone: 'Asia/Seoul' } as const;

/** 한국 날짜 "11월 29일" */
function formatMonthDay(iso: string): string {
  const date = new Date(iso);
  const month = new Intl.DateTimeFormat('en-US', {
    ...KST,
    month: 'numeric',
  }).format(date);
  const day = new Intl.DateTimeFormat('en-US', {
    ...KST,
    day: 'numeric',
  }).format(date);
  return `${month}월 ${day}일`;
}

const rangeText = (request: AdminLeaveRequestItem) =>
  `${formatLeaveRange(
    { year: request.startYear, month: request.startMonth },
    { year: request.endYear, month: request.endMonth }
  )} · ${request.months}개월`;

const statusChip = (request: AdminLeaveRequestItem) => (
  <StatusChip domain="leaveRequest" status={request.status}>
    {STATUS_LABEL[request.status]}
  </StatusChip>
);

function Detail({ label, children }: { label: string; children: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-footnote text-secondary">{label}</dt>
      <dd className="whitespace-pre-wrap break-words text-body text-primary">
        {children}
      </dd>
    </div>
  );
}

/**
 * 임원이 보는 휴회 신청 목록. 행을 누르면 상세 시트에서 승인·거절한다.
 * 데이터와 실제 처리는 페이지가 맡는다.
 */
export function LeaveRequestsView({
  status,
  onChangeStatus,
  requests,
  isLoading,
  onApprove,
  onReject,
  busy,
}: LeaveRequestsViewProps) {
  // 행 객체가 아니라 id를 들고 있는다. 처리 뒤 목록이 새로 와도 시트가 옛 값을 보이지 않게 한다.
  // 닫는 동안 시트 내용이 사라지지 않도록 닫아도 openId는 둔다.
  const [openId, setOpenId] = useState<number | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');

  const rows = requests ?? [];
  const open = rows.find((request) => request.id === openId) ?? null;

  const close = () => {
    setIsOpen(false);
    setRejecting(false);
    setReason('');
  };

  const openRequest = (id: number) => {
    // 열어 둔 신청이 목록에서 사라져 close()를 거치지 않았더라도 앞 신청의 입력이 따라오지 않게 한다.
    setRejecting(false);
    setReason('');
    setOpenId(id);
    setIsOpen(true);
  };

  const approve = async (id: number) => {
    if (await onApprove(id)) close();
  };

  const reject = async (id: number) => {
    if (await onReject(id, reason.trim())) close();
  };

  const trimmedReason = reason.trim();

  return (
    <>
      <Toolbar>
        <SegmentedControl<View>
          aria-label="보기"
          options={VIEW_OPTIONS}
          value={status}
          onChange={onChangeStatus}
        />
      </Toolbar>

      <DataTable
        aria-label="휴회 신청"
        rows={rows}
        rowKey={(request) => request.id}
        columns={[
          {
            key: 'member',
            header: '회원',
            cell: (request) => request.memberName ?? '',
            sortValue: (request) => request.memberName,
            className: 'whitespace-nowrap',
          },
          {
            key: 'range',
            header: '기간',
            cell: rangeText,
            className: 'whitespace-nowrap',
          },
          { key: 'reason', header: '사유', cell: (request) => request.reason },
          {
            key: 'createdAt',
            header: '신청일',
            cell: (request) => formatMonthDay(request.createdAt),
            sortValue: (request) => new Date(request.createdAt).getTime(),
            className: 'whitespace-nowrap',
          },
          { key: 'status', header: '상태', cell: statusChip },
        ]}
        list={{
          title: (request) => request.memberName ?? '',
          subtitle: (request) => `${rangeText(request)} · ${request.reason}`,
          trailing: statusChip,
        }}
        onRowClick={(request) => openRequest(request.id)}
        empty={
          isLoading
            ? ''
            : status === 'pending'
              ? '대기 중인 휴회 신청이 없어요'
              : '처리한 휴회 신청이 없어요'
        }
      />

      <Sheet
        open={isOpen && open !== null}
        onClose={close}
        title="휴회 신청"
        footer={
          open?.status === 'PENDING' && (
            <div className="flex justify-end gap-2">
              {rejecting ? (
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => reject(open.id)}
                  disabled={trimmedReason === '' || busy}
                  pending={busy}
                >
                  거절 확정
                </Button>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setRejecting(true)}
                    disabled={busy}
                  >
                    거절
                  </Button>
                  <Button
                    type="button"
                    onClick={() => approve(open.id)}
                    disabled={busy}
                    pending={busy}
                  >
                    승인
                  </Button>
                </>
              )}
            </div>
          )
        }
      >
        {open && (
          <div className="space-y-4">
            <dl className="space-y-3">
              <Detail label="회원">{open.memberName ?? ''}</Detail>
              <Detail label="기간">{rangeText(open)}</Detail>
              <Detail label="사유">{open.reason}</Detail>
              <Detail label="신청일">{formatMonthDay(open.createdAt)}</Detail>
              {open.status !== 'PENDING' && (
                <>
                  {open.decidedByName && (
                    <Detail label="처리한 임원">{open.decidedByName}</Detail>
                  )}
                  {open.decidedAt && (
                    <Detail label="처리일">
                      {formatMonthDay(open.decidedAt)}
                    </Detail>
                  )}
                  {open.rejectReason && (
                    <Detail label="거절 사유">{open.rejectReason}</Detail>
                  )}
                </>
              )}
            </dl>

            {open.status === 'PENDING' && open.paidCount > 0 && (
              <p className="text-footnote text-secondary">
                {`이 기간에 낸 회비 ${open.paidCount}건 (승인하면 다음 의무월로 넘김)`}
              </p>
            )}

            {open.status === 'PENDING' && rejecting && (
              <FormField label="거절 사유" required>
                <Textarea
                  value={reason}
                  maxLength={REJECT_REASON_MAX}
                  minRows={2}
                  onChange={(e) => setReason(e.target.value)}
                />
              </FormField>
            )}
          </div>
        )}
      </Sheet>
    </>
  );
}

export default LeaveRequestsView;
