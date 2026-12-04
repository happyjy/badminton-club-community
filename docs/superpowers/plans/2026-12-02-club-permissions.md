# 클럽 영역 권한 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 회비 정산·레슨·권한 관리 영역을 회원마다 체크해, 영역이 없는 사람에게 메뉴·화면·API를 막고, 권한 관리 영역을 가진 사람이 새 "권한 관리" 화면에서 직책·관리자·영역을 바꾸게 한다.

**Architecture:** `ClubMember.permissions String[]`에 영역을 담고, 바뀐 것은 `ClubPermissionLog`에 남긴다. 서버는 `clubAuth.ts`의 영역 검사 함수 하나로 회비 API를 막고, 화면은 같은 상수와 `hasClubPermission`으로 메뉴와 화면을 막는다. `role`은 `ADMIN`/`MEMBER` 그대로라 게시판 등 기존 기능은 바뀌지 않는다.

**Tech Stack:** Next.js Pages Router, Prisma(PostgreSQL), zod, React Query, Jest(`fakeFeeDb` 메모리 DB, jsdom DOM 테스트), Tailwind 토큰, lucide-react.

**Spec:** `docs/superpowers/specs/2026-12-02-club-permissions-design.md` — 실행자는 계획과 함께 이 설계를 읽는다. 절 번호(예: 설계 6.4)는 이 문서를 가리킨다.

## Global Constraints

- 영역 값은 `MEMBERSHIP_FEE`·`LESSON`·`PERMISSION_ADMIN` 셋이고, 이름은 회비 정산·레슨·권한 관리다.
- 직책 목록은 회장·부회장·총무·재무·감사·이사·레슨 반장이다.
- 영역은 회원 상태가 `APPROVED`일 때만 동작한다. 휴가(`ON_LEAVE`)도 동작하지 않는다.
- `role`에는 `ADMIN`/`MEMBER` 말고 다른 값을 쓰지 않는다.
- `prisma migrate dev`를 쓰지 않는다. 마이그레이션 적용은 마지막 태스크에서 사용자 승인 뒤, 사용자가 `!`로 실행한다.
- `schema.prisma`는 직접 고치지 않는다. `prisma/schema/*.prisma`를 고치고 `npm run build:schema`.
- API 응답은 `.claude/rules/api-handler-conventions.md`를 따른다: 성공 `{ data, status: 200, message }`, 실패 `{ error, status }`.
- 403 문구는 `'권한이 없습니다'` 하나다.
- 화면은 `docs/가이드/디자인-시스템.md`를 따른다: 토큰만, 부품 먼저, 관리 화면은 `Toolbar` + `DataTable` + `Sheet`, 아이콘은 `lucide-react`, 확인창은 `useConfirm`.
- 테스트 파일은 `src/pages/` 안에 두지 않는다. 페이지·핸들러 import는 `@/` 경로.
- 문서·테스트의 사람 이름은 가명만 쓴다 (공개 저장소).
- 커밋 메시지에 `Co-Authored-By` 트레일러를 넣지 않는다. 형식은 `type(scope): 한국어 설명`.
- 워크트리에서 lint는 `npx eslint --no-eslintrc -c .eslintrc.js --ext .ts,.tsx <경로>`로 돌린다 (`npm run lint`는 상위 설정과 충돌).

## Review Focus

- **목록에 없는 옛 직책(예: "고문")을 가진 사람의 영역만 바꾸기** → 직책을 그대로 보내면 저장돼야 한다. 막히면 그 사람의 권한을 아무도 못 바꾼다. (Task 7 테스트)
- **휴가 중인 재무** → 회비 메뉴가 안 보이고 회비 API는 403이어야 한다. (Task 1 `activePermissions`, Task 4 테스트)
- **회원 정보를 아직 불러오기 전의 회비 화면** → "권한이 없습니다"가 잠깐이라도 보이면 안 된다. 지금처럼 화면을 그리고 API가 막는다. (Task 8 테스트)
- **두 사람이 동시에 서로의 권한 관리를 빼기** → 잠금 쿼리가 남은 사람 세기보다 먼저 실행돼야 한다. (Task 7 테스트)
- **관리자가 아닌 회비 권한자(감사)가 대시보드에서 회원 상세로 들어가기** → 회원 기본 정보 API가 200이어야 한다. (Task 5 테스트)

---

## 파일 지도

| 파일 | 책임 | 태스크 |
| --- | --- | --- |
| `src/constants/clubPermissions.ts` (새) | 영역·직책 목록, 이름, 직책 기본값, 값 검사, 정규화 | 1 |
| `src/utils/permissions.ts` | 화면용 권한 판단 (`activePermissions`, `hasClubPermission`, `check…Permission`) | 1 |
| `src/types/club.types.ts` | `ClubMember`에 `permissions`·`position` | 1 |
| `prisma/schema/club.prisma`, `prisma/migrations/20261202120000_club_member_permissions/` | 칸·표·첫 권한 채우기 SQL | 2 |
| `src/lib/clubAuth.ts` | 서버 영역 검사 | 3, 5 |
| `src/pages/api/clubs/[id]/membership-fee/**` (31개) | 회비 API의 검사를 영역 검사로 | 4 |
| `src/pages/api/clubs/[id]/members/[userId]/…` | 회원 회비 API의 검사 | 5 |
| `src/lib/permissionChanges.ts` (새) | 바뀐 칸 계산, 기록 쓰기, 권한 관리 잠금·세기 | 6 |
| `src/pages/api/clubs/[id]/members/[userId]/status.ts` | 탈퇴·거절 시 권한 해제, 마지막 권한 관리 보호 | 6 |
| `src/pages/api/clubs/[id]/permissions/**` (새), `src/schemas/clubPermission.schema.ts` (새), `src/types/clubPermission.types.ts` (새) | 권한 관리 API | 7 |
| `src/constants/navItems.ts`, `src/components/templates/Layout.tsx`, `src/lib/withAuth.tsx`, 회비 화면들 | 메뉴·화면 막기 | 8 |
| `src/hooks/usePermissions.ts` (새), `src/components/organisms/permissions/*` (새), `src/pages/clubs/[id]/permissions.tsx` (새), `src/pages/dev/admin-preview.tsx` | 권한 관리 화면 | 9 |
| `MemberFeeDetailView.tsx`, `members/[userId].tsx`, `fee-obligation.ts` | 직책 칸 읽기 전용 | 10 |
| `docs/클럽 운영/권한 관리/**` (새), `.claude/rules/*.md` | 문서 | 11 |

테스트 메모리 DB `src/__tests__/api/clubs/membership-fee/fakeFeeDb.ts`는 Task 4·6·7에서 필요한 만큼 늘린다.

---

### Task 1: 영역·직책 상수와 화면용 권한 판단

**Files:**
- Create: `src/constants/clubPermissions.ts`
- Modify: `src/utils/permissions.ts`
- Modify: `src/types/club.types.ts:42-55` (`ClubMember`)
- Test: `src/__tests__/constants/clubPermissions.test.ts`, `src/__tests__/utils/permissions.test.ts`

**Interfaces:**
- Produces (`src/constants/clubPermissions.ts`):
  - `CLUB_PERMISSIONS = ['MEMBERSHIP_FEE', 'LESSON', 'PERMISSION_ADMIN'] as const`, `type ClubPermission = (typeof CLUB_PERMISSIONS)[number]`
  - `CLUB_PERMISSION_LABELS: Record<ClubPermission, string>`
  - `CLUB_POSITIONS = ['회장', '부회장', '총무', '재무', '감사', '이사', '레슨 반장'] as const`, `type ClubPosition`
  - `POSITION_DEFAULTS: Record<ClubPosition, { isAdmin: boolean; permissions: ClubPermission[] }>`
  - `isClubPermission(value: unknown): value is ClubPermission`
  - `isClubPosition(value: unknown): value is ClubPosition`
  - `normalizePermissions(list: readonly string[]): ClubPermission[]` — 모르는 값은 버리고, 중복을 없애고, `CLUB_PERMISSIONS` 순서로
- Produces (`src/utils/permissions.ts`):
  - `type PermissionSubject = { status?: string | null; permissions?: readonly string[] | null } | null | undefined`
  - `activePermissions(member: PermissionSubject): ClubPermission[]` — 승인 상태가 아니면 `[]`
  - `hasClubPermission(member: PermissionSubject, permission: ClubPermission): boolean`
  - `checkClubAdminPermission(clubMember: ClubMember): boolean` — 이제 `status === 'APPROVED'`도 본다
  - `checkMembershipFeePermission(clubMember: ClubMember): boolean`
  - `checkPermissionAdminPermission(clubMember: ClubMember): boolean`
- Produces (`ClubMember` 타입): `permissions?: string[]`, `position?: string | null`

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```ts
// src/__tests__/constants/clubPermissions.test.ts
describe('직책 기본값 (설계 6.1)', () => {
  it.each([
    ['회장', true, ['PERMISSION_ADMIN']],
    ['부회장', true, []],
    ['총무', true, []],
    ['재무', true, ['MEMBERSHIP_FEE']],
    ['감사', false, []],
    ['이사', false, []],
    ['레슨 반장', false, ['LESSON']],
  ])('%s → 관리자 %s, 영역 %j', (position, isAdmin, permissions) => {
    expect(POSITION_DEFAULTS[position as ClubPosition]).toEqual({ isAdmin, permissions });
  });
});
describe('normalizePermissions', () => {
  it('모르는 값과 중복을 버리고 정해진 순서로 둔다', () => {
    expect(normalizePermissions(['PERMISSION_ADMIN', 'X', 'MEMBERSHIP_FEE', 'MEMBERSHIP_FEE']))
      .toEqual(['MEMBERSHIP_FEE', 'PERMISSION_ADMIN']);
  });
});
it('isClubPosition은 목록 밖 직책을 거른다', () => {
  expect(isClubPosition('레슨 반장')).toBe(true);
  expect(isClubPosition('고문')).toBe(false);
});

// src/__tests__/utils/permissions.test.ts
describe('activePermissions', () => {
  it('승인 회원의 영역을 돌려준다', () => {
    expect(activePermissions({ status: 'APPROVED', permissions: ['MEMBERSHIP_FEE'] })).toEqual(['MEMBERSHIP_FEE']);
  });
  it.each(['ON_LEAVE', 'LEFT', 'PENDING', 'REJECTED'])('%s 회원은 영역이 없다', (status) => {
    expect(activePermissions({ status, permissions: ['MEMBERSHIP_FEE'] })).toEqual([]);
  });
  it('회원 정보가 없으면 빈 목록', () => {
    expect(activePermissions(null)).toEqual([]);
  });
});
describe('checkClubAdminPermission', () => {
  it('승인된 관리자만 통과한다', () => {
    expect(checkClubAdminPermission({ role: 'ADMIN', status: 'APPROVED' } as ClubMember)).toBe(true);
    expect(checkClubAdminPermission({ role: 'ADMIN', status: 'ON_LEAVE' } as ClubMember)).toBe(false);
  });
});
it('checkMembershipFeePermission은 관리자가 아니어도 영역이 있으면 통과한다', () => {
  expect(checkMembershipFeePermission({ role: 'MEMBER', status: 'APPROVED', permissions: ['MEMBERSHIP_FEE'] } as ClubMember)).toBe(true);
  expect(checkMembershipFeePermission({ role: 'ADMIN', status: 'APPROVED', permissions: [] } as ClubMember)).toBe(false);
});
```

- [ ] **Step 2: 실패를 확인한다**

Run: `npx jest src/__tests__/constants/clubPermissions.test.ts src/__tests__/utils/permissions.test.ts`
Expected: FAIL — 모듈·함수가 없다.

- [ ] **Step 3: 위 Interfaces대로 구현한다**

`src/utils/permissions.ts`의 `checkClubMemberPermission`은 그대로 둔다. `ClubMember` 타입에 두 칸을 더한다.

- [ ] **Step 4: 통과를 확인한다**

Run: `npx jest src/__tests__/constants/clubPermissions.test.ts src/__tests__/utils/permissions.test.ts`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add src/constants/clubPermissions.ts src/utils/permissions.ts src/types/club.types.ts src/__tests__/constants/clubPermissions.test.ts src/__tests__/utils/permissions.test.ts
git commit -m "feat(permissions): 영역·직책 목록과 화면용 권한 판단 함수"
```

---

### Task 2: 스키마와 마이그레이션 파일 (적용하지 않음)

**Files:**
- Modify: `prisma/schema/club.prisma` (`Club`, `ClubMember`, 새 `ClubPermissionLog`)
- Generated: `prisma/schema.prisma` (`npm run build:schema`)
- Create: `prisma/migrations/20261202120000_club_member_permissions/migration.sql`

**Interfaces:**
- Produces: Prisma 클라이언트의 `ClubMember.permissions: string[]`, `prisma.clubPermissionLog` (`id`, `clubId`, `targetMemberId`, `actorMemberId: number | null`, `field`, `before: string | null`, `after: string | null`, `createdAt`). 모양은 설계 6.2 그대로.
- `Club`에 `permissionLogs ClubPermissionLog[]`, `ClubMember`에 `permissionLogsAsTarget`·`permissionLogsAsActor` 관계.

- [ ] **Step 1: 지금 드리프트가 없는지 본다 (읽기 전용)**

Run: `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script`
Expected: `-- This is an empty migration.` 다른 SQL이 나오면 멈추고 사용자에게 알린다.

- [ ] **Step 2: `club.prisma`를 설계 6.2대로 고치고 통합 스키마를 만든다**

Run: `npm run build:schema && npx prisma validate`
Expected: `The schema at prisma/schema.prisma is valid`

- [ ] **Step 3: 바뀌는 SQL을 본다**

Run: Step 1과 같은 명령
Expected: `ALTER TABLE "ClubMember" ADD COLUMN "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[]`, `CREATE TABLE "ClubPermissionLog"`, 인덱스 하나, 외래 키 셋만. 그 밖의 SQL이 있으면 멈추고 알린다.

- [ ] **Step 4: 마이그레이션 파일을 쓴다**

Step 3의 SQL을 그대로 옮기고, 뒤에 첫 권한 채우기(설계 6.3)를 붙인다. 순서가 결과를 정하므로 그대로 쓴다.

```sql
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
```

- [ ] **Step 5: 클라이언트를 만들고 타입을 확인한다**

Run: `npx prisma generate && npx tsc --noEmit`
Expected: 오류 없음. DB에는 아무것도 적용하지 않았다.

- [ ] **Step 6: 커밋**

```bash
git add prisma/schema/club.prisma prisma/schema.prisma prisma/migrations/20261202120000_club_member_permissions
git commit -m "chore(prisma): 회원 영역 권한 칸과 권한 변경 기록 표, 첫 권한 채우기 마이그레이션"
```

---

### Task 3: 서버 영역 검사

**Files:**
- Modify: `src/lib/clubAuth.ts`
- Test: `src/lib/clubAuth.test.ts`

**Interfaces:**
- Consumes: `ClubPermission` (Task 1)
- Produces:
  - `ClubMemberContext`에 `permissions: string[]` (`findMember`의 `select`에 더함)
  - `requireClubPermission(userId: number, clubId: number, permission: ClubPermission): Promise<ClubMemberContext>` — 회원이 없거나, `APPROVED`가 아니거나, 영역이 없으면 `ClubAuthError('권한이 없습니다', 403)`. 관리자 여부는 보지 않는다.
  - `authorizeClubPermission(res: NextApiResponse, userId: number, clubId: number, permission: ClubPermission): Promise<ClubMemberContext | null>` — 막히면 `res.status(e.status).json({ error: e.message, status: e.status })`를 보내고 `null`. 핸들러는 `if (!actor) return;`로 끝낸다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```ts
describe('requireClubPermission', () => {
  const FEE = { id: 10, role: 'MEMBER', status: 'APPROVED', name: '가나다', permissions: ['MEMBERSHIP_FEE'] };
  it('관리자가 아니어도 영역이 있으면 통과한다', async () => {
    findUnique.mockResolvedValue(FEE);
    await expect(requireClubPermission(1, 2, 'MEMBERSHIP_FEE')).resolves.toMatchObject({ id: 10 });
  });
  it('관리자라도 영역이 없으면 403 권한이 없습니다', async () => {
    findUnique.mockResolvedValue({ ...FEE, role: 'ADMIN', permissions: [] });
    await expect(requireClubPermission(1, 2, 'MEMBERSHIP_FEE')).rejects.toMatchObject({ status: 403, message: '권한이 없습니다' });
  });
  it.each(['ON_LEAVE', 'LEFT'])('%s 회원은 영역이 있어도 403', async (status) => {
    findUnique.mockResolvedValue({ ...FEE, status });
    await expect(requireClubPermission(1, 2, 'MEMBERSHIP_FEE')).rejects.toMatchObject({ status: 403 });
  });
  it('회원이 아니면 403', async () => {
    findUnique.mockResolvedValue(null);
    await expect(requireClubPermission(1, 2, 'MEMBERSHIP_FEE')).rejects.toMatchObject({ status: 403 });
  });
});
describe('authorizeClubPermission', () => {
  it('막히면 403 응답을 보내고 null', async () => {
    findUnique.mockResolvedValue(null);
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    await expect(authorizeClubPermission(res as never, 1, 2, 'MEMBERSHIP_FEE')).resolves.toBeNull();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: '권한이 없습니다', status: 403 });
  });
});
```

- [ ] **Step 2: 실패를 확인한다**

Run: `npx jest src/lib/clubAuth.test.ts`
Expected: FAIL — `requireClubPermission`이 없다.

- [ ] **Step 3: 구현한다** (Interfaces 그대로)

- [ ] **Step 4: 통과를 확인한다**

Run: `npx jest src/lib/clubAuth.test.ts`
Expected: PASS (기존 테스트 포함)

- [ ] **Step 5: 커밋**

```bash
git add src/lib/clubAuth.ts src/lib/clubAuth.test.ts
git commit -m "feat(permissions): 승인 상태와 영역을 보는 서버 권한 검사"
```

---

### Task 4: 회비 API 31개를 영역 검사로 바꾼다

**Files:**
- Modify: `git grep -l "Role.ADMIN" -- 'src/pages/api/clubs/[id]/membership-fee'`가 보여 주는 31개 파일
- Modify: `src/__tests__/api/clubs/membership-fee/fakeFeeDb.ts`
- Create: `src/__tests__/guards/feePermission.test.ts`
- Test: `src/__tests__/api/clubs/membership-fee/feePermission.test.ts` (새)

**Interfaces:**
- Consumes: `authorizeClubPermission` (Task 3)
- Produces: `fakeFeeDb`의 관리자(`ADMIN_MEMBER_ID`)가 `permissions: ['MEMBERSHIP_FEE']`를 가진다. `addMember`의 기본값은 `permissions: []`.

- [ ] **Step 1: 지킴이 테스트와 API 테스트를 쓴다**

```ts
// src/__tests__/guards/feePermission.test.ts — noNativeDialogs.test.ts처럼 파일을 읽어 검사한다
const FEE_API_DIR = 'src/pages/api/clubs/[id]/membership-fee';
it('회비 API는 ADMIN을 직접 확인하지 않고 회비 정산 영역을 검사한다', () => {
  const offenders = tsFilesUnder(FEE_API_DIR).filter((file) => {
    const code = fs.readFileSync(file, 'utf8');
    return /Role\.ADMIN|'ADMIN'/.test(code) || !code.includes("'MEMBERSHIP_FEE'");
  });
  expect(offenders).toEqual([]);
});

// src/__tests__/api/clubs/membership-fee/feePermission.test.ts
// mockUserId로 요청자를 바꾼다 (feeHistory.test.ts와 같은 방식). 요청 모양은 dashboard·unpaid·bulkUnconfirm 쪽 기존 테스트를 따른다.
describe.each([['dashboard', dashboardHandler, 'GET'], ['unpaid', unpaidHandler, 'GET'], ['bulk-unconfirm', bulkUnconfirmHandler, 'POST']])(
  '%s — 회비 정산 영역',
  (_, handler, method) => {
    it('영역이 없는 관리자는 403 권한이 없습니다', async () => {
      fakeDb.state.members[0].permissions = [];
      const res = await call(handler, method);
      expect(res.statusCode).toBe(403);
      expect(res.body.error).toBe('권한이 없습니다');
    });
    it('영역이 있는 일반 회원은 쓸 수 있다', async () => {
      fakeDb.addMember({ id: 5, name: '마바사', permissions: ['MEMBERSHIP_FEE'] });
      mockUserId = 1005;
      expect((await call(handler, method)).statusCode).toBe(200);
    });
    it('영역이 있어도 휴가 중이면 403', async () => {
      fakeDb.addMember({ id: 5, name: '마바사', status: 'ON_LEAVE', permissions: ['MEMBERSHIP_FEE'] });
      mockUserId = 1005;
      expect((await call(handler, method)).statusCode).toBe(403);
    });
  }
);
```

- [ ] **Step 2: 실패를 확인한다**

Run: `npx jest src/__tests__/guards/feePermission.test.ts src/__tests__/api/clubs/membership-fee/feePermission.test.ts`
Expected: FAIL — 지킴이가 31개 파일을 내놓고, 일반 회원 요청이 403이다.

- [ ] **Step 3: `fakeFeeDb`의 기본값을 고치고 31개 파일을 바꾼다**

각 파일의 `prisma.clubMember.findFirst({ where: { …, role: Role.ADMIN, status: APPROVED_STATUS } })` + 403 블록을 다음 두 줄로 바꾼다. 자리는 그대로(path param 검증 뒤, try 앞)다.

```ts
const actor = await authorizeClubPermission(res, req.user.id, clubIdNumber, 'MEMBERSHIP_FEE');
if (!actor) return;
```

- `adminMember.id`를 쓰던 곳(`confirm.ts`의 `confirmedById`, `bulk-confirm.ts`, `exemptions/index.ts`의 `createdById`, `upload.ts`의 `uploadedById`)은 `actor.id`를 쓴다.
- 쓰지 않게 된 `Role`·`APPROVED_STATUS` import를 지운다.

- [ ] **Step 4: 통과를 확인한다**

Run: `npx jest src/__tests__/guards src/__tests__/api/clubs/membership-fee`
Expected: PASS (기존 회비 API 테스트 포함)

- [ ] **Step 5: 커밋**

```bash
git add 'src/pages/api/clubs/[id]/membership-fee' src/__tests__/api/clubs/membership-fee src/__tests__/guards/feePermission.test.ts
git commit -m "feat(permissions): 회비 API가 관리자 대신 회비 정산 영역을 확인함"
```

---

### Task 5: 회원 회비 API와 회원 기본 정보 API

**Files:**
- Modify: `src/pages/api/clubs/[id]/members/[userId]/fee-obligation.ts`, `leaves/index.ts`, `leaves/[leaveId].ts`, `manual-payments/index.ts`, `manual-payments/[paymentId].ts`, `manual-payments/suggest.ts`, `fee-history.ts`, `index.ts`
- Modify: `src/lib/clubAuth.ts`, `src/__tests__/guards/feePermission.test.ts`
- Test: `src/lib/clubAuth.test.ts`, `src/__tests__/api/clubs/membership-fee/feeHistory.test.ts`, `memberFeeObligation.test.ts`, `src/__tests__/api/personalDataExposure.test.ts`

**Interfaces:**
- Consumes: `authorizeClubPermission`, `hasClubPermission` (Task 1·3)
- Produces: `requireClubAdminOrPermission(userId: number, clubId: number, permission: ClubPermission): Promise<ClubMemberContext>` — 승인 관리자이거나 영역이 있으면 통과, 아니면 `ClubAuthError('권한이 없습니다', 403)`.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```ts
// feeHistory.test.ts
it('영역이 없는 관리자는 다른 회원의 이력을 못 읽는다', async () => {
  fakeDb.state.members[0].permissions = [];
  expect((await get(1001)).statusCode).toBe(403);
});
it('관리자가 아닌 회비 정산 권한자는 다른 회원의 이력과 직접 쓴 사유를 읽는다', async () => {
  fakeDb.addMember({ id: 5, name: '마바사', permissions: ['MEMBERSHIP_FEE'] });
  fakeDb.addManualPayment({ clubMemberId: 1, year: 2026, month: 3, reason: '재무 표 기준 보정' });
  mockUserId = 1005;
  const res = await get(1001, { year: '2026' });
  expect(res.statusCode).toBe(200);
  // 기존 "임원은 직접 쓴 글을 본다" 테스트와 같은 위치의 값을 확인한다
});
it('본인은 영역 없이도 자기 이력을 읽는다', async () => { /* 기존 테스트 유지 */ });

// memberFeeObligation.test.ts
it('영역이 없는 관리자는 시작월을 못 바꾼다', async () => {
  fakeDb.state.members[0].permissions = [];
  expect((await patch(1, { feeObligationStartAt: '2026-01-01T00:00:00.000Z' })).statusCode).toBe(403);
});

// clubAuth.test.ts
describe('requireClubAdminOrPermission', () => {
  it('승인 관리자 통과, 영역 있는 일반 회원 통과, 둘 다 아니면 403', async () => { /* 세 경우 */ });
});

// personalDataExposure.test.ts — GET /members/[userId] 묶음에 더한다
it('관리자가 아닌 회비 정산 권한자는 다른 회원 정보를 읽는다', async () => {
  // 요청자: { role: 'MEMBER', status: 'APPROVED', permissions: ['MEMBERSHIP_FEE'] } → 200
});
```

- [ ] **Step 2: 실패를 확인한다**

Run: `npx jest src/lib/clubAuth.test.ts src/__tests__/api/clubs/membership-fee/feeHistory.test.ts src/__tests__/api/clubs/membership-fee/memberFeeObligation.test.ts src/__tests__/api/personalDataExposure.test.ts`
Expected: FAIL

- [ ] **Step 3: 구현한다**

- `fee-obligation`·`leaves`·`manual-payments`(6개 파일)는 Task 4와 같은 두 줄로 바꾼다. `manual-payments/index.ts`의 `confirmedById`는 `actor.id`.
- `fee-history.ts`: `isAdmin` 대신 `canManageFee = hasClubPermission(requester, 'MEMBERSHIP_FEE')`. `!canManageFee && !isSelf`면 403. `visibleManualReason`에는 `canManageFee`를 넘긴다(함수 이름·시그니처는 그대로, 두 번째 인자 이름만 `canSeeOfficerNote`로 바꾼다).
- `members/[userId]/index.ts` GET: 본인이 아니면 `requireClubAdminOrPermission(req.user.id, clubId, 'MEMBERSHIP_FEE')`.
- 지킴이 테스트에 회원 회비 API 7개(`fee-obligation`, `leaves` 2, `manual-payments` 3, `fee-history`)를 더한다. 같은 규칙: `ADMIN` 없음, `'MEMBERSHIP_FEE'` 있음.

- [ ] **Step 4: 통과를 확인한다**

Run: Step 2와 같은 명령, 그리고 `npx jest src/__tests__/guards src/__tests__/api`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add 'src/pages/api/clubs/[id]/members' src/lib/clubAuth.ts src/lib/clubAuth.test.ts src/lib/membership-fee/memberFeeHistory.ts src/__tests__
git commit -m "feat(permissions): 회원 상세의 회비 API를 회비 정산 영역으로 막고, 회비 권한자가 회원 정보를 읽게 함"
```

---

### Task 6: 탈퇴·거절 시 권한 해제와 마지막 권한 관리 보호

**Files:**
- Create: `src/lib/permissionChanges.ts`
- Modify: `src/pages/api/clubs/[id]/members/[userId]/status.ts`
- Modify: `src/__tests__/api/clubs/membership-fee/fakeFeeDb.ts`
- Test: `src/lib/permissionChanges.test.ts` (새), `src/__tests__/api/clubs/membership-fee/memberStatus.test.ts`

**Interfaces:**
- Consumes: `normalizePermissions`, `CLUB_PERMISSIONS` (Task 1)
- Produces (`src/lib/permissionChanges.ts`):
  - `type MemberAccess = { role: string; position: string | null; permissions: readonly string[] }`
  - `type PermissionLogField = 'ROLE' | 'POSITION' | 'PERMISSION'`
  - `interface PermissionLogEntry { field: PermissionLogField; before: string | null; after: string | null }`
  - `permissionsToLogValue(list: readonly string[]): string` — `normalizePermissions` 뒤 `','`로 잇는다. 빈 목록은 `''`.
  - `diffAccess(before: MemberAccess, after: MemberAccess): PermissionLogEntry[]` — 바뀐 칸만, `ROLE` → `POSITION` → `PERMISSION` 순서
  - `lockPermissionAdmins(tx: Prisma.TransactionClient, clubId: number): Promise<void>` — `SELECT "id" FROM "ClubMember" WHERE "clubId" = ${clubId} AND 'PERMISSION_ADMIN' = ANY("permissions") ORDER BY "id" FOR UPDATE`
  - `countOtherPermissionAdmins(tx: Prisma.TransactionClient, clubId: number, excludeMemberId: number): Promise<number>` — `tx.clubMember.count`로 센다. 조건: 승인 상태, `permissions: { has: 'PERMISSION_ADMIN' }`, `id: { not: excludeMemberId }`
  - `writePermissionLogs(tx: Prisma.TransactionClient, args: { clubId: number; targetMemberId: number; actorMemberId: number | null; entries: PermissionLogEntry[] }): Promise<void>` — 빈 목록이면 아무것도 쓰지 않는다
  - `LAST_PERMISSION_ADMIN_ERROR = '권한 관리를 가진 사람이 한 명은 있어야 합니다'`
  - `LAST_PERMISSION_ADMIN_STATUS_ERROR = '권한 관리를 가진 마지막 사람입니다. 먼저 다른 사람에게 권한 관리를 주세요'`
- Produces (`fakeFeeDb`): `matchesCondition`이 `has`(배열에 값이 있음)·`isEmpty`(배열이 비었는가)를 따른다. `prisma.clubMember.count({ where })`. `state.permissionLogs`와 `prisma.clubPermissionLog.{ createMany, findMany }`(`where`, `orderBy: { createdAt: 'desc' }`, `take`). `createMany`는 `id`(순번)·`createdAt: new Date()`를 붙인다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```ts
// src/lib/permissionChanges.test.ts
it('바뀐 칸만, 정해진 순서로 기록한다', () => {
  expect(diffAccess(
    { role: 'ADMIN', position: '총무', permissions: ['PERMISSION_ADMIN', 'MEMBERSHIP_FEE'] },
    { role: 'MEMBER', position: '총무', permissions: [] }
  )).toEqual([
    { field: 'ROLE', before: 'ADMIN', after: 'MEMBER' },
    { field: 'PERMISSION', before: 'MEMBERSHIP_FEE,PERMISSION_ADMIN', after: '' },
  ]);
});
it('순서만 다른 영역은 바뀐 것이 아니다', () => {
  expect(diffAccess(
    { role: 'ADMIN', position: null, permissions: ['PERMISSION_ADMIN', 'MEMBERSHIP_FEE'] },
    { role: 'ADMIN', position: null, permissions: ['MEMBERSHIP_FEE', 'PERMISSION_ADMIN'] }
  )).toEqual([]);
});

// memberStatus.test.ts (fakeDb에서 관리자 900이 상태를 바꾼다)
it('관리자·영역이 있는 회원을 탈퇴로 바꾸면 MEMBER·빈 영역이 되고 기록이 남는다', async () => {
  Object.assign(saved(ACTIVE_ID), { role: 'ADMIN', permissions: ['MEMBERSHIP_FEE'] });
  expect((await put(ACTIVE_ID, { status: 'LEFT', leftMonth: '2026-10' })).statusCode).toBe(200);
  expect(saved(ACTIVE_ID)).toMatchObject({ role: 'MEMBER', permissions: [] });
  expect(fakeDb.state.permissionLogs).toEqual([
    expect.objectContaining({ targetMemberId: ACTIVE_ID, actorMemberId: ADMIN_MEMBER_ID, field: 'ROLE', before: 'ADMIN', after: 'MEMBER' }),
    expect.objectContaining({ field: 'PERMISSION', before: 'MEMBERSHIP_FEE', after: '' }),
  ]);
});
it('거절로 바꿔도 권한을 해제한다', async () => { /* status: 'REJECTED' → role MEMBER, permissions [] */ });
it('휴가로 바꾸면 권한을 그대로 둔다', async () => {
  Object.assign(saved(ACTIVE_ID), { role: 'ADMIN', permissions: ['MEMBERSHIP_FEE'] });
  await put(ACTIVE_ID, { status: 'ON_LEAVE' });
  expect(saved(ACTIVE_ID)).toMatchObject({ role: 'ADMIN', permissions: ['MEMBERSHIP_FEE'] });
  expect(fakeDb.state.permissionLogs).toEqual([]);
});
it.each([['LEFT', { leftMonth: '2026-10' }], ['ON_LEAVE', {}]])(
  '권한 관리를 가진 마지막 사람을 %s로 바꾸면 400이고 아무것도 바뀌지 않는다',
  async (status, extra) => {
    saved(ACTIVE_ID).permissions = ['PERMISSION_ADMIN'];
    const res = await put(ACTIVE_ID, { status, ...extra });
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('권한 관리를 가진 마지막 사람입니다. 먼저 다른 사람에게 권한 관리를 주세요');
    expect(saved(ACTIVE_ID).status).toBe('APPROVED');
  }
);
it('권한 관리를 가진 다른 승인 회원이 있으면 탈퇴시킬 수 있다', async () => {
  saved(ACTIVE_ID).permissions = ['PERMISSION_ADMIN'];
  fakeDb.state.members[0].permissions = ['MEMBERSHIP_FEE', 'PERMISSION_ADMIN'];
  expect((await put(ACTIVE_ID, { status: 'LEFT', leftMonth: '2026-10' })).statusCode).toBe(200);
});
```

- [ ] **Step 2: 실패를 확인한다**

Run: `npx jest src/lib/permissionChanges.test.ts src/__tests__/api/clubs/membership-fee/memberStatus.test.ts`
Expected: FAIL

- [ ] **Step 3: `permissionChanges.ts`와 `fakeFeeDb` 확장을 구현한다**

- [ ] **Step 4: `status.ts`를 고친다**

관리자 확인과 대상 조회는 그대로 둔다. 회원 `update`를 `prisma.$transaction(async (tx) => …)` 안으로 옮기고, 그 안에서 차례로:

1. `lockPermissionAdmins(tx, clubId)`
2. 대상이 승인 상태이고 `PERMISSION_ADMIN`을 가졌고 새 상태가 `APPROVED`가 아니면, `countOtherPermissionAdmins(tx, clubId, target.id) === 0`일 때 `LAST_PERMISSION_ADMIN_STATUS_ERROR`로 400 (트랜잭션을 끝내고 응답)
3. 새 상태가 `LEFT`·`REJECTED`면 `data`에 `role: 'MEMBER'`, `permissions: []`를 더하고, `diffAccess`로 나온 기록을 `writePermissionLogs`(`actorMemberId: adminMember.id`)로 쓴다
4. 회원 `update`

- [ ] **Step 5: 통과를 확인한다**

Run: `npx jest src/lib/permissionChanges.test.ts src/__tests__/api/clubs/membership-fee src/__tests__/api/memberStatusCheck.test.ts`
Expected: PASS

- [ ] **Step 6: 커밋**

```bash
git add src/lib/permissionChanges.ts src/lib/permissionChanges.test.ts 'src/pages/api/clubs/[id]/members/[userId]/status.ts' src/__tests__/api/clubs/membership-fee
git commit -m "feat(permissions): 탈퇴·거절하면 관리자·영역을 해제하고, 권한 관리를 가진 마지막 사람은 승인 밖으로 못 바꾸게 함"
```

---

### Task 7: 권한 관리 API

**Files:**
- Create: `src/types/clubPermission.types.ts`
- Create: `src/schemas/clubPermission.schema.ts`
- Create: `src/pages/api/clubs/[id]/permissions/index.ts` (GET 표)
- Create: `src/pages/api/clubs/[id]/permissions/candidates.ts` (GET 사람 추가 검색)
- Create: `src/pages/api/clubs/[id]/permissions/[clubMemberId]/index.ts` (PUT 저장)
- Create: `src/pages/api/clubs/[id]/permissions/[clubMemberId]/logs.ts` (GET 기록)
- Test: `src/__tests__/api/clubs/permissions.test.ts` (`./membership-fee/fakeFeeDb`를 쓴다)

**Interfaces:**
- Consumes: Task 1 상수, `authorizeClubPermission` (Task 3), `permissionChanges.ts` 전부 (Task 6)
- Produces (`src/types/clubPermission.types.ts`):
  - `PermissionMember { clubMemberId: number; userId: number; name: string | null; status: string; role: string; position: string | null; positionOrder: number | null; permissions: ClubPermission[] }`
  - `PermissionLogItem { id: number; field: PermissionLogField; before: string | null; after: string | null; createdAt: string; actorName: string | null }`
  - `UpdateMemberAccessInput { position: string | null; isAdmin: boolean; permissions: ClubPermission[] }`
- Produces (응답의 `data`):
  - `GET /permissions` → `{ members: PermissionMember[] }` — 상태가 `APPROVED`·`ON_LEAVE`이고 (`role === 'ADMIN'` 또는 `position != null` 또는 영역 있음)인 회원. 정렬: 직책 있는 사람을 `positionOrder`(없으면 뒤) → 이름, 그 뒤에 직책 없는 사람을 이름순.
  - `GET /permissions/candidates?q=` → `{ candidates: PermissionMember[] }` — 승인 회원 중 이름에 `q`가 든 사람(공백이면 전체), 이름순 최대 20명. 표에 이미 있는 사람도 나온다(고르면 그 사람 시트가 열린다).
  - `GET /permissions/[clubMemberId]/logs` → `{ logs: PermissionLogItem[] }` — 최근 20건, 새것부터
  - `PUT /permissions/[clubMemberId]` body `UpdateMemberAccessInput` → `{ member: PermissionMember }`, message `'권한을 저장했습니다'`
- 네 API 모두 `authorizeClubPermission(…, 'PERMISSION_ADMIN')`.

PUT 규칙 (설계 6.5):

| 경우 | 응답 |
| --- | --- |
| 대상이 이 클럽의 `APPROVED`·`ON_LEAVE` 회원이 아님 | 404 `'회원을 찾을 수 없습니다'` |
| `position`이 `null`도, 목록 안의 값도, **지금 저장된 값과 같은 값**도 아님 | 400 `'직책을 목록에서 골라주세요'` |
| `permissions`에 목록 밖 값 | 400 `'알 수 없는 권한입니다'` (중복은 `normalizePermissions`로 합친다) |
| 저장 뒤 권한 관리를 가진 승인 회원이 0명 | 400 `LAST_PERMISSION_ADMIN_ERROR`, 아무것도 저장하지 않음 |

저장은 트랜잭션 하나에서: `lockPermissionAdmins` → (`countOtherPermissionAdmins(tx, clubId, target.id)` + 대상이 승인이고 새 영역에 권한 관리가 있으면 1) ≥ 1 확인 → `update`(`role`, `position`, `permissions`) → `writePermissionLogs`(`actorMemberId: actor.id`).

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```ts
// 관리자 900에게 권한 관리를 준 상태에서 시작한다.
beforeEach(() => { fakeDb.reset(); mockUserId = ADMIN_USER_ID; fakeDb.state.members[0].permissions = ['MEMBERSHIP_FEE', 'PERMISSION_ADMIN']; });

it('권한 관리가 없는 관리자는 네 API 모두 403', async () => { /* permissions = ['MEMBERSHIP_FEE'] → 각 API 403 */ });

it('표에는 관리자·직책·영역이 있는 승인·휴가 회원만, 정해진 순서로 나온다', async () => {
  fakeDb.addMember({ id: 1, name: '가나다', position: '재무', positionOrder: 2 });
  fakeDb.addMember({ id: 2, name: '라마바', position: '회장', positionOrder: 1 });
  fakeDb.addMember({ id: 3, name: '사아자', permissions: ['LESSON'], status: 'ON_LEAVE' });
  fakeDb.addMember({ id: 4, name: '차카타' });                        // 아무것도 없음 → 안 나옴
  fakeDb.addMember({ id: 5, name: '파하가', position: '이사', status: 'LEFT' }); // 탈퇴 → 안 나옴
  const names = (await getList()).body.data.members.map((m) => m.name);
  expect(names).toEqual(['라마바', '가나다', '관리자', '사아자']);
});

it('관리자·직책·영역을 저장하고 바뀐 칸마다 기록한다', async () => {
  fakeDb.addMember({ id: 1, name: '가나다' });
  const res = await putAccess(1, { position: '재무', isAdmin: true, permissions: ['MEMBERSHIP_FEE'] });
  expect(res.statusCode).toBe(200);
  expect(saved(1)).toMatchObject({ role: 'ADMIN', position: '재무', permissions: ['MEMBERSHIP_FEE'] });
  expect(fakeDb.state.permissionLogs.map((l) => l.field)).toEqual(['ROLE', 'POSITION', 'PERMISSION']);
  expect(fakeDb.state.permissionLogs[0].actorMemberId).toBe(ADMIN_MEMBER_ID);
});
it('바뀐 것이 없으면 기록하지 않는다', async () => { /* 같은 값으로 두 번째 PUT → 기록 수 그대로 */ });
it('목록 밖 직책은 400 직책을 목록에서 골라주세요', async () => { /* position: '고문' (저장된 값 없음) */ });
it('이미 저장된 옛 직책은 그대로 보내면 영역을 바꿀 수 있다', async () => {
  fakeDb.addMember({ id: 1, name: '가나다', position: '고문' });
  expect((await putAccess(1, { position: '고문', isAdmin: false, permissions: ['LESSON'] })).statusCode).toBe(200);
});
it('모르는 영역은 400 알 수 없는 권한입니다', async () => { /* permissions: ['ROOT'] */ });
it('자기 권한 관리를 빼서 0명이 되면 400이고 아무것도 저장하지 않는다', async () => {
  const res = await putAccess(ADMIN_MEMBER_ID, { position: null, isAdmin: true, permissions: ['MEMBERSHIP_FEE'] });
  expect(res.statusCode).toBe(400);
  expect(res.body.error).toBe('권한 관리를 가진 사람이 한 명은 있어야 합니다');
  expect(fakeDb.state.members[0].permissions).toEqual(['MEMBERSHIP_FEE', 'PERMISSION_ADMIN']);
  expect(fakeDb.state.permissionLogs).toEqual([]);
});
it('잠금 쿼리가 남은 사람 세기보다 먼저 실행된다', async () => {
  const order: string[] = [];
  jest.spyOn(fakeDb.prisma, '$queryRaw').mockImplementation(async () => { order.push('lock'); return []; });
  const count = jest.spyOn(fakeDb.prisma.clubMember, 'count');
  count.mockImplementation(/* order.push('count') 후 원래 동작 */);
  fakeDb.addMember({ id: 1, name: '가나다' });
  await putAccess(1, { position: null, isAdmin: false, permissions: ['LESSON'] });
  expect(order.indexOf('lock')).toBeLessThan(order.indexOf('count'));
});
it('탈퇴 회원은 404', async () => { /* status: 'LEFT' */ });
it('기록은 새것부터, 바꾼 사람 이름과 함께. 처음 설정은 이름이 null', async () => { /* logs GET */ });
it('사람 추가 검색은 승인 회원만 이름으로 최대 20명', async () => { /* 25명 넣고 q='' → 20명, q='가' → 이름에 '가'가 든 승인 회원만 */ });
```

- [ ] **Step 2: 실패를 확인한다**

Run: `npx jest src/__tests__/api/clubs/permissions.test.ts`
Expected: FAIL — 핸들러가 없다.

- [ ] **Step 3: 타입·zod 스키마·핸들러 넷을 구현한다**

zod는 모양만 본다: `z.object({ position: z.string().max(20).nullable(), isAdmin: z.boolean(), permissions: z.array(z.string()) })`. 목록 검사와 문구는 위 표대로 핸들러가 한다. 핸들러 골격은 API 핸들러 규칙(메서드 → path param → 권한 → try)을 따른다.

- [ ] **Step 4: 통과를 확인한다**

Run: `npx jest src/__tests__/api`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add src/types/clubPermission.types.ts src/schemas/clubPermission.schema.ts 'src/pages/api/clubs/[id]/permissions' src/__tests__/api/clubs/permissions.test.ts src/__tests__/api/clubs/membership-fee/fakeFeeDb.ts
git commit -m "feat(permissions): 직책·관리자·영역을 저장하고 기록을 남기는 권한 관리 API"
```

---

### Task 8: 메뉴·화면 막기

**Files:**
- Modify: `src/constants/navItems.ts`, `src/components/templates/Layout.tsx`
- Modify: `src/lib/withAuth.tsx`
- Modify: `src/pages/clubs/[id]/membership-fee/` 아래 9개 화면, `src/pages/clubs/[id]/members/[userId].tsx`
- Modify: `src/pages/clubs/[id]/membership-fee/settings/couples.tsx`, `exemptions.tsx`
- Modify: `src/__tests__/guards/feePermission.test.ts`
- Test: `src/__tests__/constants/navItems.test.ts`, `src/__tests__/lib/withAuth.dom.test.tsx` (새)

**Interfaces:**
- Consumes: `activePermissions`, `checkMembershipFeePermission` (Task 1)
- Produces: `NavContext.permissions?: readonly ClubPermission[]` (기본 `[]`). 새 메뉴 항목 `key: 'permissions'`, `label: '권한 관리'`, `href: /clubs/{id}/permissions`, `icon: KeyRound`, `section: 'admin'`, `tab: false`.

메뉴 규칙 (설계 6.6): 회원·게스트 확인·클럽 설정은 `isAdmin`, 회비 관리는 `MEMBERSHIP_FEE`, 권한 관리는 `PERMISSION_ADMIN`. 관리 구역 순서는 회원 → 게스트 확인 → 회비 관리 → 권한 관리 → 클럽 설정.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```ts
// navItems.test.ts — 기존 "운영진은 관리 메뉴 넷" 테스트를 아래로 바꾼다
const adminKeys = (context: NavContext) =>
  getNavItems(context).filter((item) => item.section === 'admin').map((item) => item.key);
it('영역이 모두 있는 관리자는 관리 메뉴 다섯을 이 순서로 본다', () => {
  expect(adminKeys({ ...member, isAdmin: true, permissions: ['MEMBERSHIP_FEE', 'PERMISSION_ADMIN'] }))
    .toEqual(['members', 'guestCheck', 'membershipFee', 'permissions', 'custom']);
});
it('영역이 없는 관리자에게는 회비 관리·권한 관리가 없다', () => {
  expect(adminKeys({ ...member, isAdmin: true })).toEqual(['members', 'guestCheck', 'custom']);
});
it('관리자가 아닌 회비 정산 권한자는 관리 구역에 회비 관리만 본다', () => {
  expect(adminKeys({ ...member, permissions: ['MEMBERSHIP_FEE'] })).toEqual(['membershipFee']);
});
it('권한 관리는 하위 화면에서도 켜진다', () => {
  const item = find({ ...member, isAdmin: true, permissions: ['PERMISSION_ADMIN'] }, 'permissions');
  expect(item.href).toBe('/clubs/1/permissions');
  expect(item.isActive('/clubs/1/permissions')).toBe(true);
});

// src/__tests__/lib/withAuth.dom.test.tsx — react-redux의 useSelector와 next/router를 jest.mock 한다
it('권한 검사에 걸리면 "권한이 없습니다"를 보이고 홈으로 보내지 않는다', () => { /* clubMember: { role: 'ADMIN', status: 'APPROVED', permissions: [] } */
  expect(screen.getByText('권한이 없습니다')).toBeTruthy();
  expect(push).not.toHaveBeenCalled();
});
it('회원 정보를 불러오기 전에는 화면을 그린다', () => { /* clubMember: null → 감싼 화면이 보이고 "권한이 없습니다"는 없다 */ });
it('권한이 있으면 화면을 그린다', () => { /* permissions: ['MEMBERSHIP_FEE'] */ });

// feePermission.test.ts — 화면 지킴이
it('회비 화면과 회원별 회비 상세는 회비 정산 권한으로 막는다', () => {
  // src/pages/clubs/[id]/membership-fee/**/*.tsx와 src/pages/clubs/[id]/members/[userId].tsx에
  // 'checkMembershipFeePermission'이 있고 'checkClubAdminPermission'이 없다
});
```

- [ ] **Step 2: 실패를 확인한다**

Run: `npx jest src/__tests__/constants/navItems.test.ts src/__tests__/lib/withAuth.dom.test.tsx src/__tests__/guards/feePermission.test.ts`
Expected: FAIL

- [ ] **Step 3: 구현한다**

- `navItems.ts`: 위 규칙대로 관리 항목을 나눈다. `NavContext`의 `isAdmin` 주석은 그대로 둔다.
- `Layout.tsx`: `permissions: activePermissions(clubMember)`를 넘긴다.
- 미리보기 화면(`src/pages/dev/admin-preview.tsx`, `screen-preview.tsx`, `shell-preview.tsx`)이 `getNavItems`에 운영진을 넘기는 곳에는 `permissions: ['MEMBERSHIP_FEE', 'PERMISSION_ADMIN']`도 넘긴다. 안 넘기면 미리보기에서 회비 관리 메뉴가 사라진다.
- `withAuth.tsx`: `isForbidden`이면 `router.push('/')` 대신 `<EmptyState icon={Lock} title="권한이 없습니다" />`를 그린다. 로그인 필요 처리는 그대로.
- 회비 화면 9개와 `members/[userId].tsx`: `checkPermission: checkMembershipFeePermission`.
- `couples.tsx`·`exemptions.tsx`: 회원 목록을 `/api/clubs/${clubId}/membership-fee/matchable-members`에서 받고 `result.data.members`를 `{ id, name }`으로 옮긴다 (설계 6.4. 범위 없이 부르면 승인·탈퇴 회원이 온다).

- [ ] **Step 4: 통과와 화면 규칙을 확인한다**

Run: `npx jest src/__tests__/constants src/__tests__/lib src/__tests__/guards src/__tests__/styles src/__tests__/components`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add src/constants/navItems.ts src/components/templates/Layout.tsx src/lib/withAuth.tsx 'src/pages/clubs/[id]/membership-fee' 'src/pages/clubs/[id]/members/[userId].tsx' src/__tests__
git commit -m "feat(permissions): 영역에 따라 관리 메뉴를 나누고, 막힌 화면에 권한이 없다고 보임"
```

---

### Task 9: 권한 관리 화면

**Files:**
- Create: `src/hooks/usePermissions.ts`
- Create: `src/components/organisms/permissions/permissionLogDisplay.ts`
- Create: `src/components/organisms/permissions/PermissionsView.tsx`
- Create: `src/components/organisms/permissions/PermissionEditSheet.tsx`
- Create: `src/components/organisms/permissions/PermissionAddSheet.tsx`
- Create: `src/pages/clubs/[id]/permissions.tsx`
- Modify: `src/pages/dev/admin-preview.tsx` (`SCREENS`에 `{ value: 'permissions', label: '권한 관리' }`와 `PermissionsPreview`)
- Test: `src/__tests__/components/permissions/permissionLogDisplay.test.ts`, `PermissionEditSheet.dom.test.tsx`, `PermissionsView.dom.test.tsx` (새)

**Interfaces:**
- Consumes: Task 1 상수, Task 7 타입과 API
- Produces:
  - `usePermissionMembers(clubId: string)`, `usePermissionCandidates(clubId: string, query: string)`, `usePermissionLogs(clubId: string, clubMemberId: number | null)`, `useUpdateMemberAccess(clubId: string)` — 변이 인자 `{ clubMemberId: number; input: UpdateMemberAccessInput }`, 성공하면 표·기록 캐시를 비우고, 실패하면 `err.response?.data?.error`를 담은 `Error`를 던진다. 모양은 `src/hooks/membership-fee/useMemberFeeHistory.ts`를 따른다.
  - `formatPermissionLog(log: PermissionLogItem): string` — `"MM/DD 바꾼사람 · 내용"`. 바꾼 사람이 없으면 `"처음 설정"`.
  - `PermissionsView` props: `{ members: PermissionMember[]; isLoading: boolean; onSelect: (member: PermissionMember) => void; onAdd: () => void }`
  - `PermissionEditSheet` props: `{ member: PermissionMember | null; logs: PermissionLogItem[]; saving: boolean; onClose: () => void; onSave: (input: UpdateMemberAccessInput) => void }` — `member`가 `null`이면 닫힘
  - `PermissionAddSheet` props: `{ open: boolean; query: string; onChangeQuery: (q: string) => void; candidates: PermissionMember[]; isLoading: boolean; onClose: () => void; onPick: (member: PermissionMember) => void }`

기록 문구:

| 기록 | 문구 |
| --- | --- |
| `PERMISSION` `'MEMBERSHIP_FEE'` → `''` | `회비 정산 끔` |
| `PERMISSION` `'MEMBERSHIP_FEE'` → `'MEMBERSHIP_FEE,PERMISSION_ADMIN'` | `권한 관리 켬` |
| 켬·끔이 함께 | `회비 정산 끔 · 권한 관리 켬` (영역 순서) |
| `ROLE` `MEMBER` → `ADMIN` / 반대 | `관리자 지정` / `관리자 해제` |
| `POSITION` → `'총무'` / → `null` | `직책 총무` / `직책 없음` |

시트 동작 (설계 6.6):

- 직책 `Select`: 첫 칸 `직책 없음`, 그 뒤 `CLUB_POSITIONS`. 지금 직책이 목록 밖이면 그 값도 칸으로 넣는다.
- 직책을 바꾸면 `POSITION_DEFAULTS`로 관리자·영역 체크를 바꾸고 `직책 기본 권한으로 채웠습니다`를 캡션으로 보인다. `직책 없음`으로 바꾸면 체크는 그대로.
- 저장: 원래 관리자였고, 관리자 체크를 껐고, 영역이 하나라도 남았으면 `useConfirm({ title: '영역 권한도 함께 뺄까요?', confirmLabel: '함께 빼기', cancelLabel: '관리자만 해제' })`. 확인이면 `permissions: []`로, 취소면 그대로 보낸다.
- 표: 열은 이름·직책·관리자·회비 정산·레슨·권한 관리. 있음은 `Check` 아이콘(`aria-label="있음"`), 승인이 아니면 이름 옆에 `StatusChip`(`domain="member"`). 휴대폰 목록은 제목 이름, 부제 `직책 · 영역 이름들`.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```ts
// permissionLogDisplay.test.ts — 위 표의 다섯 줄을 그대로 단언하고, 날짜·바꾼 사람 앞부분을 확인한다
expect(formatPermissionLog({ id: 1, field: 'PERMISSION', before: 'MEMBERSHIP_FEE', after: '', createdAt: '2026-12-01T03:00:00Z', actorName: '김가온' }))
  .toBe('12/01 김가온 · 회비 정산 끔');
expect(formatPermissionLog({ id: 2, field: 'PERMISSION', before: '', after: 'MEMBERSHIP_FEE', createdAt: '2026-12-02T03:00:00Z', actorName: null }))
  .toBe('12/02 처음 설정 · 회비 정산 켬');

// PermissionEditSheet.dom.test.tsx (ConfirmProvider로 감싼다)
it('재무를 고르면 관리자·회비 정산이 채워지고 그대로 저장된다', async () => {
  // member: 가나다, MEMBER, 직책 없음, 영역 없음 → 직책 '재무' 선택 → 저장
  expect(onSave).toHaveBeenCalledWith({ position: '재무', isAdmin: true, permissions: ['MEMBERSHIP_FEE'] });
});
it('관리자를 끄고 저장하면 영역도 뺄지 묻고, "함께 빼기"면 영역을 비운다', async () => {
  // member: ADMIN, ['MEMBERSHIP_FEE'] → 관리자 체크 해제 → 저장 → '함께 빼기'
  expect(onSave).toHaveBeenCalledWith({ position: null, isAdmin: false, permissions: [] });
});
it('"관리자만 해제"면 영역을 남긴다', async () => {
  expect(onSave).toHaveBeenCalledWith({ position: null, isAdmin: false, permissions: ['MEMBERSHIP_FEE'] });
});
it('목록 밖 옛 직책도 선택지에 보인다', () => { /* position '고문' → 선택된 값 '고문' */ });

// PermissionsView.dom.test.tsx
it('사람마다 직책과 영역 체크를 보이고, 휴가 중이면 상태를 붙인다', () => { /* 재무 줄에 '있음' 두 개(관리자·회비 정산), 휴가 회원 줄에 '휴가' */ });
it('줄을 누르면 그 사람으로 onSelect, 사람 추가를 누르면 onAdd', () => {});
```

- [ ] **Step 2: 실패를 확인한다**

Run: `npx jest src/__tests__/components/permissions`
Expected: FAIL

- [ ] **Step 3: 훅·부품·화면·미리보기를 구현한다**

화면(`permissions.tsx`)은 `PageHeader title="권한 관리"` + `PermissionsView` + 두 시트. `withAuth(PermissionsPage, { requireAuth: true, checkPermission: checkPermissionAdminPermission })`. 사람 추가에서 고르면 추가 시트를 닫고 그 사람의 편집 시트를 연다. 저장에 성공하면 `toast.success('권한을 저장했습니다')`, 실패하면 `toast.error(error.message)`.

- [ ] **Step 4: 통과와 규칙을 확인한다**

Run: `npx jest src/__tests__/components/permissions src/__tests__/guards src/__tests__/styles`
Expected: PASS

- [ ] **Step 5: 네 가지 모습으로 본다**

`npm run dev` 뒤 `/dev/admin-preview`에서 "권한 관리"를 골라 휴대폰(390)·PC(1280), 라이트·다크로 본다. 표·시트·확인창이 토큰 색으로 보이고 잘리지 않아야 한다.

- [ ] **Step 6: 커밋**

```bash
git add src/hooks/usePermissions.ts src/components/organisms/permissions 'src/pages/clubs/[id]/permissions.tsx' src/pages/dev/admin-preview.tsx src/__tests__/components/permissions
git commit -m "feat(permissions): 직책·관리자·영역을 사람마다 바꾸는 권한 관리 화면"
```

---

### Task 10: 회원별 회비 상세의 직책은 읽기만

**Files:**
- Modify: `src/components/organisms/membership-fee/MemberFeeDetailView.tsx` (직책 묶음, props)
- Modify: `src/pages/clubs/[id]/members/[userId].tsx` (`onSavePosition` → `onSavePositionOrder`)
- Modify: `src/pages/api/clubs/[id]/members/[userId]/fee-obligation.ts` (직책 처리 삭제)
- Modify: `src/pages/dev/admin-preview.tsx` (`MemberFeePreview` props)
- Test: `src/__tests__/components/membership-fee/MemberFeeDetailView.dom.test.tsx`, `src/__tests__/api/clubs/membership-fee/memberFeeObligation.test.ts`

**Interfaces:**
- `MemberFeeDetailViewProps`에서 `positionInput`·`onChangePosition`·`onSavePosition`을 빼고 `onSavePositionOrder: () => void`를 둔다. `positionOrderInput`·`onChangePositionOrder`는 그대로.
- 직책 묶음: `ListRow title="직책"`의 오른쪽에 직책(없으면 `없음`). 직책이 없으면 캡션 `직책은 권한 관리에서 정합니다`를 보이고 정렬 순서 입력·저장을 숨긴다. 직책이 있으면 정렬 순서 입력과 저장 버튼.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```ts
// MemberFeeDetailView.dom.test.tsx
it('직책은 글자로만 보이고 입력칸이 없다', () => { /* member.position '총무' → '총무' 텍스트, 직책 입력칸 없음, 정렬 순서 입력칸 있음 */ });
it('직책이 없으면 권한 관리에서 정한다고 안내한다', () => {
  expect(screen.getByText('직책은 권한 관리에서 정합니다')).toBeTruthy();
});
// memberFeeObligation.test.ts
it('직책은 이 API로 바꾸지 않는다', async () => {
  fakeDb.addMember({ id: 2, name: '라마바', position: '총무' });
  await patch(2, { position: '회장', positionOrder: 3 });
  expect(saved(2)).toMatchObject({ position: '총무', positionOrder: 3 });
});
```

- [ ] **Step 2: 실패를 확인한다**

Run: `npx jest src/__tests__/components/membership-fee/MemberFeeDetailView.dom.test.tsx src/__tests__/api/clubs/membership-fee/memberFeeObligation.test.ts`
Expected: FAIL

- [ ] **Step 3: 구현한다**

`fee-obligation.ts`에서 `'position' in body` 블록을 지운다. 화면은 `positionOrder`만 보낸다. 기존 테스트 중 직책 저장을 확인하던 것은 정렬 순서만 확인하도록 고친다.

- [ ] **Step 4: 통과를 확인한다**

Run: `npx jest src/__tests__/components/membership-fee src/__tests__/api/clubs/membership-fee`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add src/components/organisms/membership-fee/MemberFeeDetailView.tsx 'src/pages/clubs/[id]/members/[userId].tsx' 'src/pages/api/clubs/[id]/members/[userId]/fee-obligation.ts' src/pages/dev/admin-preview.tsx src/__tests__
git commit -m "feat(permissions): 회원 상세의 직책은 보기만 하고 정렬 순서만 고치게 함"
```

---

### Task 11: 문서와 작업 규칙

**Files:**
- Create: `docs/클럽 운영/권한 관리/README.md`, `권한관리-컨텍스트.md`, `기능/영역-권한-도입.md`
- Modify: `docs/회비 정산/회원별 납부 현황/회원별-납부현황-컨텍스트.md` (직책 칸, 회비 정산 권한)
- Modify: `.claude/rules/api-handler-conventions.md` (2절의 3단계와 예시, 체크리스트)
- Modify: `.claude/rules/bulk-action-pattern.md` (5절 골격의 "ADMIN 권한 검증")

- [ ] **Step 1: 문서를 쓴다**

- 기능 문서는 `docs/회비 정산/입금 내역 처리/`처럼 배경 → 도입한 개선 → 설계 의사결정 → 백엔드/프런트 처리 → UX 디테일 → 검증 → 변경 이력 순서. 설계 문서를 링크한다.
- 컨텍스트 문서는 지금 모습: 영역 표, 메뉴 규칙, API 목록, 화면 흐름, 출시 날 첫 권한.
- 규칙 문서 3단계: "영역이 있는 기능(지금은 회비 정산)은 `authorizeClubPermission(res, req.user.id, clubId, '<영역>')`. 그 밖의 관리 기능은 지금처럼 `Role.ADMIN` + `APPROVED`." 예시 코드도 바꾼다.

- [ ] **Step 2: 이름이 가명인지 확인한다**

Run: `git add 'docs/클럽 운영' 'docs/회비 정산/회원별 납부 현황' .claude/rules && git diff --cached --name-only`
Expected: 위 Files만 담겼다. 담긴 문서를 읽어, 사람 이름이 설계 문서의 가명(김가온·이나래·박다솜 등)뿐이고 실제 회원·입금자 이름이 없는지 확인한다.

- [ ] **Step 3: 커밋**

```bash
git add 'docs/클럽 운영' 'docs/회비 정산/회원별 납부 현황' .claude/rules
git commit -m "docs(permissions): 권한 관리 화면·기능 문서와 API 권한 검사 규칙 갱신"
```

---

### Task 12: 마이그레이션 적용과 마무리 확인

이 태스크는 운영 DB를 바꾼다. 실행자는 Step 2에서 멈추고 사용자 승인을 받는다.

- [ ] **Step 1: 전체 확인**

Run: `npx jest && npx tsc --noEmit && npx eslint --no-eslintrc -c .eslintrc.js --ext .ts,.tsx src`
Expected: 모두 통과

- [ ] **Step 2: 멈추고 사용자에게 확인받는다**

- 적용할 SQL(`prisma/migrations/20261202120000_club_member_permissions/migration.sql`)과 영향 범위를 보여 준다: 칸 하나 추가, 표 하나 추가, 승인 관리자 6명에게 영역, 기록 6줄.
- `npx prisma migrate status`(읽기 전용)로 미적용 마이그레이션이 이것 하나인지 보여 준다.
- 백업 상태를 확인해 달라고 한다.
- **배포 전에 적용해야 한다**고 알린다 (설계 6.3 배포 순서).

- [ ] **Step 3: 사용자가 직접 적용한다**

```bash
! npx prisma db execute --file prisma/migrations/20261202120000_club_member_permissions/migration.sql --schema prisma/schema.prisma
! npx prisma migrate resolve --applied 20261202120000_club_member_permissions
```

- [ ] **Step 4: 적용 결과를 읽기 전용으로 확인한다**

Run: `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script`
Expected: `-- This is an empty migration.`

Run: 읽기 전용 트랜잭션(`SET TRANSACTION READ ONLY`)으로 이름 없이 센다 — `SELECT "clubId", role, "permissions"::text, count(*) FROM "ClubMember" WHERE cardinality("permissions") > 0 GROUP BY 1,2,3`와 `SELECT count(*) FROM "ClubPermissionLog"`.
Expected: 클럽 1에 `{MEMBERSHIP_FEE}` 4명과 `{MEMBERSHIP_FEE,PERMISSION_ADMIN}` 1명, 클럽 3에 `{MEMBERSHIP_FEE,PERMISSION_ADMIN}` 1명, 기록 6줄.

- [ ] **Step 5: 사용자에게 보고한다**

- 바뀐 사용자 문구: "권한이 없습니다" 화면, 권한 관리 화면 전체, 회원 상세 직책 칸의 "직책은 권한 관리에서 정합니다", 상태 변경의 마지막 권한 관리 메시지.
- 지금 동작에서 바뀐 것: 탈퇴·거절하면 관리자에서 내려감, 막힌 화면이 홈으로 가지 않음, 영역 없는 관리자에게 회비 메뉴가 사라짐.
- 출시 뒤 회장이 할 일: 권한 관리 화면에서 총무 등의 회비 정산을 정리.
