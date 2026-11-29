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
