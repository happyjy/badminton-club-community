import type { YearMonth } from '@/lib/membership-fee/leaveRequest';

export type LeaveRequestStatus =
  'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELED';

export interface LeaveRequestItem {
  id: number;
  startYear: number;
  startMonth: number;
  endYear: number;
  endMonth: number;
  months: number;
  reason: string;
  status: LeaveRequestStatus;
  createdAt: string;
  decidedAt: string | null;
  rejectReason: string | null;
}

export interface MyLeaveRequests {
  requests: LeaveRequestItem[];
  maxMonths: number;
}

export interface LeaveRequestPreview {
  months: number;
  paidCount: number;
  error: string | null;
}

/** 임원이 보는 휴회 신청 한 건 */
export interface AdminLeaveRequestItem extends LeaveRequestItem {
  userId: number;
  memberName: string | null;
  /** 신청 기간 안에 걸린 납부 건수 */
  paidCount: number;
  decidedByName: string | null;
}

/** 승인 결과. moved는 다음 의무월로 옮긴 납부, notMoved는 옮길 달이 없어 그대로 둔 납부 */
export interface LeaveApprovalResult {
  request: LeaveRequestItem;
  moved: { from: YearMonth; to: YearMonth; amount: number }[];
  notMoved: { year: number; month: number; amount: number; reason: string }[];
}
