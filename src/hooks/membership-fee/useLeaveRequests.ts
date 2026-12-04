import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';

import type {
  AdminLeaveRequestItem,
  LeaveApprovalResult,
  LeaveRequestItem,
  LeaveRequestPreview,
  MyLeaveRequests,
} from '@/types/leave-request.types';

import { MEMBER_FEE_HISTORY_KEY } from './useMemberFeeHistory';

/** 휴회 신청 캐시 키의 앞부분. 신청·취소·처리하면 [키, clubId]로 비운다 */
export const LEAVE_REQUESTS_KEY = 'leaveRequests';

const YEAR_MONTH = /^\d{4}-\d{2}$/;

const base = (clubId: string) => `/api/clubs/${clubId}/leave-requests`;

/** 서버가 알려 준 실패 사유가 있으면 그것을 담은 Error로 다시 던진다 */
function rethrow(err: unknown): never {
  if (axios.isAxiosError(err) && err.response?.data?.error) {
    throw new Error(err.response.data.error);
  }
  throw err;
}

/** 내 휴회 신청 (대기 전부·거절 전부)과 한 번에 신청할 수 있는 최대 개월 수 */
export function useMyLeaveRequests(clubId: string) {
  return useQuery<MyLeaveRequests>({
    queryKey: [LEAVE_REQUESTS_KEY, clubId, 'my'],
    queryFn: async () => {
      const response = await axios.get(`${base(clubId)}/my`);
      return response.data.data;
    },
    enabled: !!clubId,
  });
}

/**
 * 신청 전 미리보기. 시작·끝이 모두 'YYYY-MM'일 때만 읽는다.
 * 범위를 바꾸면 새로 읽는 동안 값이 없다(이전 범위의 결과로 [신청]이 눌리지 않게).
 */
export function useLeaveRequestPreview(
  clubId: string,
  start: string,
  end: string
) {
  return useQuery<LeaveRequestPreview>({
    queryKey: [LEAVE_REQUESTS_KEY, clubId, 'preview', start, end],
    queryFn: async () => {
      const response = await axios.get(`${base(clubId)}/preview`, {
        params: { start, end },
      });
      return response.data.data;
    },
    enabled: !!clubId && YEAR_MONTH.test(start) && YEAR_MONTH.test(end),
  });
}

interface CreateLeaveRequestInput {
  start: string;
  end: string;
  reason: string;
}

/** 휴회를 신청한다 */
export function useCreateLeaveRequest(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateLeaveRequestInput) => {
      try {
        const response = await axios.post(base(clubId), input);
        return response.data.data as { request: LeaveRequestItem };
      } catch (err) {
        return rethrow(err);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [LEAVE_REQUESTS_KEY, clubId] });
    },
  });
}

/** 대기 중인 내 신청을 취소한다 */
export function useCancelLeaveRequest(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (requestId: number) => {
      try {
        const response = await axios.post(
          `${base(clubId)}/${requestId}/cancel`
        );
        return response.data.data;
      } catch (err) {
        return rethrow(err);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [LEAVE_REQUESTS_KEY, clubId] });
    },
  });
}

/** 임원이 보는 휴회 신청 목록. 'pending'은 대기, 'decided'는 승인·거절·취소 */
export function useAdminLeaveRequests(
  clubId: string,
  status: 'pending' | 'decided'
) {
  return useQuery<{ requests: AdminLeaveRequestItem[] }>({
    queryKey: [LEAVE_REQUESTS_KEY, clubId, 'admin', status],
    queryFn: async () => {
      const response = await axios.get(base(clubId), { params: { status } });
      return response.data.data;
    },
    enabled: !!clubId,
  });
}

/** 임원이 승인한다. 휴회가 등록되고 납부가 옮겨지므로 대시보드·납부 이력도 비운다 */
export function useApproveLeaveRequest(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (requestId: number) => {
      try {
        const response = await axios.post(
          `${base(clubId)}/${requestId}/approve`
        );
        return response.data.data as LeaveApprovalResult;
      } catch (err) {
        return rethrow(err);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [LEAVE_REQUESTS_KEY, clubId] });
      queryClient.invalidateQueries({ queryKey: ['paymentDashboard', clubId] });
      queryClient.invalidateQueries({
        queryKey: [MEMBER_FEE_HISTORY_KEY, clubId],
      });
    },
  });
}

/** 임원이 사유를 적어 거절한다 */
export function useRejectLeaveRequest(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      requestId,
      reason,
    }: {
      requestId: number;
      reason: string;
    }) => {
      try {
        const response = await axios.post(
          `${base(clubId)}/${requestId}/reject`,
          { reason }
        );
        return response.data.data as { request: LeaveRequestItem };
      } catch (err) {
        return rethrow(err);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [LEAVE_REQUESTS_KEY, clubId] });
      queryClient.invalidateQueries({ queryKey: ['paymentDashboard', clubId] });
    },
  });
}
