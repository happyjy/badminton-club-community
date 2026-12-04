import { useState } from 'react';

import { useRouter } from 'next/router';

import { toast } from 'react-hot-toast';

import { LeaveRequestsView } from '@/components/organisms/membership-fee/LeaveRequestsView';
import { PageHeader } from '@/components/organisms/PageHeader';
import { useConfirm } from '@/components/organisms/sheet/ConfirmProvider';

import {
  useAdminLeaveRequests,
  useApproveLeaveRequest,
  useRejectLeaveRequest,
} from '@/hooks/membership-fee/useLeaveRequests';

import {
  approvalConfirmLines,
  approvalToastMessage,
} from '@/lib/membership-fee/leaveApprovalMessage';
import { withAuth } from '@/lib/withAuth';
import { checkMembershipFeePermission } from '@/utils/permissions';

const errorMessage = (err: unknown) =>
  err instanceof Error && err.message ? err.message : '처리하지 못했어요';

function LeaveRequestsPage() {
  const router = useRouter();
  const clubId = typeof router.query.id === 'string' ? router.query.id : '';
  const confirm = useConfirm();
  const [status, setStatus] = useState<'pending' | 'decided'>('pending');

  const { data, isLoading } = useAdminLeaveRequests(clubId, status);
  const approve = useApproveLeaveRequest(clubId);
  const reject = useRejectLeaveRequest(clubId);

  const handleApprove = async (id: number) => {
    try {
      const result = await approve.mutateAsync(id);
      toast.success(approvalToastMessage(result.moved));
      if (result.notMoved.length > 0) {
        // 확인창을 기다리지 않는다. 시트가 확인창이 닫힐 때까지 남아 있으면 안 된다.
        void confirm({
          title: `넘기지 못한 납부 ${result.notMoved.length}건 — 회원 상세에서 확인해 주세요`,
          message: approvalConfirmLines(result.notMoved),
          hideCancel: true,
        });
      }
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return false;
    }
  };

  const handleReject = async (id: number, reason: string) => {
    try {
      await reject.mutateAsync({ requestId: id, reason });
      toast.success('거절했어요');
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return false;
    }
  };

  return (
    <>
      <PageHeader
        title="휴회 신청"
        backHref={`/clubs/${clubId}/membership-fee`}
      />
      <LeaveRequestsView
        status={status}
        onChangeStatus={setStatus}
        requests={data?.requests}
        isLoading={isLoading}
        onApprove={handleApprove}
        onReject={handleReject}
        busy={approve.isPending || reject.isPending}
      />
    </>
  );
}

export default withAuth(LeaveRequestsPage, {
  requireAuth: true,
  checkPermission: checkMembershipFeePermission,
});
