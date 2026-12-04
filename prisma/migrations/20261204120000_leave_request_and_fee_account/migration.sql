-- 휴회 신청(LeaveRequest)과 클럽 설정의 회비 계좌·휴회 최대 개월 수

BEGIN;

-- 5초 안에 잠금을 못 얻으면 아무것도 바꾸지 않고 실패한다(다시 시도하면 된다)
SET LOCAL lock_timeout = '5s';

-- CreateEnum
CREATE TYPE "LeaveRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELED');

-- AlterTable
ALTER TABLE "ClubCustomSettings" ADD COLUMN     "feeBankAccount" TEXT,
ADD COLUMN     "leaveRequestMaxMonths" INTEGER NOT NULL DEFAULT 2;

-- CreateTable
CREATE TABLE "LeaveRequest" (
    "id" SERIAL NOT NULL,
    "clubMemberId" INTEGER NOT NULL,
    "startYear" INTEGER NOT NULL,
    "startMonth" INTEGER NOT NULL,
    "endYear" INTEGER NOT NULL,
    "endMonth" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "LeaveRequestStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" INTEGER,
    "decidedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "memberLeaveId" INTEGER,

    CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LeaveRequest_memberLeaveId_key" ON "LeaveRequest"("memberLeaveId");

-- CreateIndex
CREATE INDEX "LeaveRequest_clubMemberId_status_idx" ON "LeaveRequest"("clubMemberId", "status");

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_clubMemberId_fkey" FOREIGN KEY ("clubMemberId") REFERENCES "ClubMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "ClubMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_memberLeaveId_fkey" FOREIGN KEY ("memberLeaveId") REFERENCES "MemberLeave"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
