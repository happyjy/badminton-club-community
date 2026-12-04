import type { LeaveApprovalResult } from '@/types/leave-request.types';

import { isMonthInLeave } from './feeObligation';
import { toLeaveRequestItem } from './leaveRequestLoader';
import { planPaymentShifts } from './paymentShift';

import type { LeavePeriod } from './feeObligation';
import type { ShiftContext } from './paymentShift';
import type {
  ClubMember,
  LeaveRequest as LeaveRequestRow,
  MembershipPayment,
  Prisma,
  PrismaClient,
} from '@prisma/client';

/**
 * 휴회 신청의 승인. 휴회 등록과 낸 회비의 이월을 한 트랜잭션에서 한다.
 * 던지면 트랜잭션이 되돌려져 일부만 바뀐 채로 남지 않는다.
 */

type Db = Prisma.TransactionClient | PrismaClient;

/** 신청을 처리할 수 없는 경우. 핸들러는 이 메시지와 상태를 그대로 알린다 */
export class LeaveRequestError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 = 400
  ) {
    super(message);
  }
}

export const REQUEST_NOT_FOUND_MESSAGE = '신청을 찾을 수 없습니다';
export const REQUEST_ALREADY_DECIDED_MESSAGE = '이미 처리된 신청입니다';

type ShiftMember = Pick<
  ClubMember,
  'id' | 'status' | 'feeObligationStartAt' | 'leftAt'
>;

/** 그 클럽 회원의 신청과 회원. 없거나 다른 클럽의 신청이면 404 */
export async function findClubLeaveRequest(
  db: Db,
  clubId: number,
  requestId: number
): Promise<{ request: LeaveRequestRow; member: ShiftMember }> {
  const request = await db.leaveRequest.findUnique({
    where: { id: requestId },
  });
  const member = request
    ? await db.clubMember.findFirst({
        where: { id: request.clubMemberId, clubId },
        select: {
          id: true,
          status: true,
          feeObligationStartAt: true,
          leftAt: true,
        },
      })
    : null;
  if (!request || !member) {
    throw new LeaveRequestError(REQUEST_NOT_FOUND_MESSAGE, 404);
  }
  return { request, member };
}

const monthIndex = (year: number, month: number) => year * 12 + month;

/** 신청 기간과 기존 휴회(끝 없는 것 포함)가 한 달이라도 겹치는지 */
function overlapsLeave(request: LeaveRequestRow, leave: LeavePeriod): boolean {
  const startsBeforeRequestEnds =
    monthIndex(leave.startYear, leave.startMonth) <=
    monthIndex(request.endYear, request.endMonth);
  const endsAfterRequestStarts =
    leave.endYear == null ||
    leave.endMonth == null ||
    monthIndex(leave.endYear, leave.endMonth) >=
      monthIndex(request.startYear, request.startMonth);
  return startsBeforeRequestEnds && endsAfterRequestStarts;
}

/** 그 회원 한 명의 이월 맥락과 모든 납부. 새 휴회를 만든 뒤에 읽어야 휴회 목록에 들어 있다 */
async function loadMemberShift(
  tx: Prisma.TransactionClient,
  member: ShiftMember
): Promise<{ context: ShiftContext; payments: MembershipPayment[] }> {
  const where = { clubMemberId: member.id };
  const [leaves, exemptions, payments] = await Promise.all([
    tx.memberLeave.findMany({ where }),
    tx.feeExemption.findMany({ where }),
    tx.membershipPayment.findMany({
      where,
      orderBy: [
        { year: 'asc' },
        { month: 'asc' },
        { confirmedAt: 'asc' },
        { id: 'asc' },
      ],
    }),
  ]);
  return {
    context: {
      memberStartAtMap: new Map([[member.id, member.feeObligationStartAt]]),
      // 다시 돌아온 회원에게 예전 탈퇴일이 남아 있을 수 있어, 탈퇴 상태일 때만 본다
      memberLeftAtMap: new Map([
        [member.id, member.status === 'LEFT' ? member.leftAt : null],
      ]),
      leaveMap: new Map([[member.id, leaves]]),
      exemptionsByMember: new Map([[member.id, exemptions]]),
      paidByMember: new Map([[member.id, payments]]),
    },
    payments,
  };
}

/**
 * 휴회 신청을 승인한다. 트랜잭션 안에서 부른다.
 * 휴회를 등록하고, 신청 기간 안의 납부를 그 회원의 다음 미납 의무월로 옮긴 뒤
 * 신청을 승인으로 바꾼다. 최대 개월 수는 다시 보지 않는다(신청 때 이미 봤다).
 */
export async function approveLeaveRequest(
  tx: Prisma.TransactionClient,
  params: { clubId: number; requestId: number; deciderId: number }
): Promise<LeaveApprovalResult> {
  const { clubId, requestId, deciderId } = params;
  const found = await findClubLeaveRequest(tx, clubId, requestId);

  // 입금 확정·직접 추가·다른 승인과 겹치지 않게 회원 행을 잠근다
  await tx.$queryRaw`SELECT "id" FROM "ClubMember" WHERE "id" = ${found.member.id} FOR UPDATE`;

  // 잠금을 기다리는 사이 다른 임원이 처리했을 수 있어 다시 읽는다
  const { request, member } = await findClubLeaveRequest(tx, clubId, requestId);
  if (request.status !== 'PENDING') {
    throw new LeaveRequestError(REQUEST_ALREADY_DECIDED_MESSAGE);
  }

  // 신청 뒤에 임원이 회원 상세에서 휴회를 직접 넣었을 수 있다
  const existingLeaves = await tx.memberLeave.findMany({
    where: { clubMemberId: member.id },
  });
  if (existingLeaves.some((leave) => overlapsLeave(request, leave))) {
    throw new LeaveRequestError('이미 휴회로 등록된 달과 겹칩니다');
  }

  const leave = await tx.memberLeave.create({
    data: {
      clubMemberId: member.id,
      startYear: request.startYear,
      startMonth: request.startMonth,
      endYear: request.endYear,
      endMonth: request.endMonth,
      reason: request.reason,
    },
  });

  // 기간 밖의 의무 없는 납부(예전 휴회·가입 전·탈퇴 후)는 건드리지 않는다
  const { context, payments } = await loadMemberShift(tx, member);
  const plan = planPaymentShifts(
    context,
    payments.filter(({ year, month }) => isMonthInLeave(year, month, request))
  );

  const moved = plan.moves.map(({ payment, to }) => ({
    from: { year: payment.year, month: payment.month },
    to: { year: to.year, month: to.month },
    amount: payment.amount,
  }));
  const paymentById = new Map(payments.map((p) => [p.id, p]));
  const notMoved = plan.failed.flatMap(({ paymentId, reason }) => {
    const payment = paymentById.get(paymentId);
    if (!payment) return [];
    const { year, month, amount } = payment;
    return [{ year, month, amount, reason }];
  });

  for (const { payment, to } of plan.moves) {
    // 회원 행을 잠그지 않는 곳(회원 상세의 이월 등)이 그사이 바꾼 납부는 덮지 않는다
    const { count } = await tx.membershipPayment.updateMany({
      where: { id: payment.id, year: payment.year, month: payment.month },
      data: { year: to.year, month: to.month },
    });
    if (count !== 1) {
      throw new Error(`이월할 납부가 그사이 바뀌었습니다: ${payment.id}`);
    }
  }

  // 취소·거절은 회원 행을 잠그지 않으므로 상태 조건을 다시 건다
  const decidedAt = new Date();
  const { count } = await tx.leaveRequest.updateMany({
    where: { id: request.id, status: 'PENDING' },
    data: {
      status: 'APPROVED',
      decidedById: deciderId,
      decidedAt,
      memberLeaveId: leave.id,
    },
  });
  if (count === 0) {
    throw new LeaveRequestError(REQUEST_ALREADY_DECIDED_MESSAGE);
  }

  return {
    request: toLeaveRequestItem({ ...request, status: 'APPROVED', decidedAt }),
    moved,
    notMoved,
  };
}
