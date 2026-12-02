BEGIN;

-- AlterTable
ALTER TABLE "ClubMember" ADD COLUMN     "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "ClubPermissionLog" (
    "id" SERIAL NOT NULL,
    "clubId" INTEGER NOT NULL,
    "targetMemberId" INTEGER NOT NULL,
    "actorMemberId" INTEGER,
    "field" TEXT NOT NULL,
    "before" TEXT,
    "after" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClubPermissionLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClubPermissionLog_clubId_targetMemberId_createdAt_idx" ON "ClubPermissionLog"("clubId", "targetMemberId", "createdAt");

-- AddForeignKey
ALTER TABLE "ClubPermissionLog" ADD CONSTRAINT "ClubPermissionLog_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubPermissionLog" ADD CONSTRAINT "ClubPermissionLog_targetMemberId_fkey" FOREIGN KEY ("targetMemberId") REFERENCES "ClubMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubPermissionLog" ADD CONSTRAINT "ClubPermissionLog_actorMemberId_fkey" FOREIGN KEY ("actorMemberId") REFERENCES "ClubMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- 첫 권한 채우기 (설계 6.3). 출시 날 아무도 지금 쓰던 기능을 잃지 않게 한다.
-- 1. 승인 관리자 모두 회비 정산
UPDATE "ClubMember" SET "permissions" = ARRAY['MEMBERSHIP_FEE']
WHERE "role" = 'ADMIN' AND "status" = 'APPROVED';

-- 2. 승인 상태의 회장에게 권한 관리
UPDATE "ClubMember" SET "permissions" = array_append("permissions", 'PERMISSION_ADMIN')
WHERE "position" = '회장' AND "status" = 'APPROVED';

-- 3. 승인 회장이 없는 클럽은 승인 관리자 모두에게 권한 관리
UPDATE "ClubMember" m SET "permissions" = array_append(m."permissions", 'PERMISSION_ADMIN')
WHERE m."role" = 'ADMIN' AND m."status" = 'APPROVED'
  AND NOT EXISTS (
    SELECT 1 FROM "ClubMember" p
    WHERE p."clubId" = m."clubId" AND p."position" = '회장' AND p."status" = 'APPROVED'
  );

-- 4. 바뀐 사람마다 기록 한 줄 (바꾼 사람 없음 = 처음 설정)
INSERT INTO "ClubPermissionLog" ("clubId", "targetMemberId", "actorMemberId", "field", "before", "after")
SELECT "clubId", "id", NULL, 'PERMISSION', '', array_to_string("permissions", ',')
FROM "ClubMember" WHERE cardinality("permissions") > 0;

COMMIT;
