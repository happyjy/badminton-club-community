# 휴회 신청 · 입금 안내 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 회원이 "내 회비"에서 휴회를 신청·취소하고 회비 계좌 안내를 보며, 임원은 새 "휴회 신청" 화면에서 승인(휴회 기록 생성 + 낸 회비 이월)·거절하고, 신청이 들어오면 임원 모두에게 메일이 간다.

**Architecture:** 신청은 새 표 `LeaveRequest`에 따로 저장하고, 승인하는 트랜잭션 안에서만 `MemberLeave`를 만들고 그 기간 납부를 `planPaymentShifts`로 옮긴다 — 회비 계산이 읽는 곳은 건드리지 않는다. 기간 규칙은 순수 함수 하나(`leaveRequestBlockReason`)를 미리보기·신청 API가 같이 쓴다. 회원 화면은 ①의 `MemberFeeHistorySection`/`MemberFeeHistoryView`에 슬롯을 열어 얹고, 임원 화면은 `Toolbar` + `DataTable` + `Sheet` 틀을 따른다.

**Tech Stack:** Next.js Pages Router, Prisma(PostgreSQL), zod, React Query, nodemailer(Gmail), Jest(+ `fakeFeeDb`), Testing Library

**Spec:** `docs/superpowers/specs/2026-11-28-leave-request-design.md` (①: `docs/superpowers/specs/2026-11-28-my-fee-history-design.md`, 브랜치 `feat/my-fee-history` · PR #119 위에서 작업)

## Global Constraints

- **`.env`의 DB는 운영이다.** `prisma migrate dev` 금지. 마이그레이션은 파일만 만들고, 운영 적용은 Task 11에서 사용자 승인 뒤에만 한다. `prisma generate`·`build:schema`·`migrate diff`(읽기)는 괜찮다.
- **로컬 dev 서버도 운영 DB·실제 Gmail을 쓴다.** 휴회 신청을 로컬에서 실제로 만들지 않는다. 확인은 jest(메모리 DB, 메일 mock)와 `/dev` 미리보기로 한다.
- 문서·미리보기·테스트에 실제 회원 이름을 쓰지 않는다(공개 저장소). 메일 주소도 `@example.com`.
- API 응답: 성공 `{ data, status: 200, message }`(신청 저장도 200), 실패 `{ error, status }`, 한국어. 입력은 zod `safeParse`, 메시지는 `errors[0].message`.
- 회원 API는 `requireClubMember(req.user.id, clubId)`, 임원 API는 `requireClubAdmin(req.user.id, clubId)`(`src/lib/clubAuth.ts`). `ClubAuthError`는 `res.status(e.status).json({ error: e.message, status: e.status })`.
- 회원 행 잠금은 트랜잭션 안에서 ``tx.$queryRaw`SELECT "id" FROM "ClubMember" WHERE "id" = ${id} FOR UPDATE` ``.
- 상태 색은 `statusTone.ts`에서만. 원시 `<input>`·`<textarea>`·`confirm()` 금지 — `Input`·`Textarea`·`FormField`·`useConfirm`·toast.
- 회원 화면은 `PageHeader` + `ListGroup`, 임원 화면은 `Toolbar` + `DataTable` + `Sheet`. 2–4개 선택은 `SegmentedControl`.
- 날짜·연월은 한국 시각(`kstYearMonth`). 테스트 파일은 `src/pages/` 밖. 커밋 메시지 한국어, `Co-Authored-By` 없음.
- 회원에게 보이는 문구(스펙 그대로): "한 번에 최대 N개월까지 신청할 수 있어요", "임원이 승인하면 휴회가 돼요", "이 기간에 낸 회비 N건은 승인되면 다음 달로 넘어가요", "입금자명은 본인 실명으로 해 주세요.", "다른 사람 이름으로 냈다면 재무님께 알려 주세요.", "계좌를 복사했어요".

## Review Focus

- **해를 넘는 기간(2026.12~2027.01)** — 개월 수 2, 최대 2개월이면 통과, 2027년 1월의 기존 휴회와 겹침도 잡혀야 한다. → Task 3 테스트
- **끝이 없는 기존 휴회(`endYear: null`)** — 그 뒤 어느 달을 신청해도 겹침으로 막혀야 한다. → Task 3 테스트
- **승인·취소·거절이 엇갈림** — 회원이 취소한 뒤 임원이 승인하거나, 두 임원이 연달아 승인하면 두 번째는 400 "이미 처리된 신청입니다"이고 휴회 기록은 하나뿐이어야 한다. → Task 6 테스트
- **승인 전 신청이 계산에 섞임** — 대기 신청이 있어도 대시보드 `cells`·납부 이력 칸이 바뀌지 않아야 한다. → Task 6 테스트
- **메일 받는 사람** — 신청한 임원 본인 제외, 빈 메일·중복 제거, 메일 전송이 던져도 신청은 200. → Task 4·Task 5 테스트

---

### Task 1: DB 스키마와 마이그레이션 파일

**Files:**
- Modify: `prisma/schema/memberLeave.prisma` (enum·model 추가, `MemberLeave`에 역관계)
- Modify: `prisma/schema/club.prisma` (`ClubMember` 역관계 두 개)
- Modify: `prisma/schema/clubCustomSetting.prisma` (칸 두 개)
- Create: `prisma/migrations/20261204120000_leave_request_and_fee_account/migration.sql`
- Generated: `prisma/schema.prisma` (`npm run build:schema`가 만든다 — 직접 고치지 않는다)

**Interfaces:**
- Produces: Prisma 모델 `LeaveRequest`(`prisma.leaveRequest`), enum `LeaveRequestStatus { PENDING APPROVED REJECTED CANCELED }`, `ClubCustomSettings.leaveRequestMaxMonths Int @default(2)`, `ClubCustomSettings.feeBankAccount String?`
- `LeaveRequest` 칸은 스펙 5.1 그대로. 관계 이름: `clubMember @relation("LeaveRequestMember")`(onDelete Cascade), `decidedBy @relation("LeaveRequestDecider")`(onDelete SetNull), `memberLeave`(onDelete SetNull). `ClubMember`에 `leaveRequests LeaveRequest[] @relation("LeaveRequestMember")`, `decidedLeaveRequests LeaveRequest[] @relation("LeaveRequestDecider")`. `MemberLeave`에 `leaveRequest LeaveRequest?`.

- [ ] **Step 1: 바꾸기 전 드리프트 확인** — `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script` → Expected: `-- This is an empty migration.` (아니면 멈추고 사용자에게 알린다)
- [ ] **Step 2: 세 도메인 파일 수정 후 `npm run build:schema`** — 새 파일을 만들지 않으므로 `prisma/build-schema.ts` 목록은 그대로.
- [ ] **Step 3: 변경 SQL 확인** — Step 1과 같은 명령 → Expected: `CREATE TYPE "LeaveRequestStatus"`, `ALTER TABLE "ClubCustomSettings" ADD COLUMN "leaveRequestMaxMonths" INTEGER NOT NULL DEFAULT 2`, `ADD COLUMN "feeBankAccount" TEXT`, `CREATE TABLE "LeaveRequest"`, 인덱스(`clubMemberId, status`), `memberLeaveId` 유니크, 외래키 세 개 **만** 있다. 다른 SQL이 섞이면 멈추고 알린다.
- [ ] **Step 4: 출력을 `migration.sql`로 저장** — 첫 줄에 한국어 주석 `-- 휴회 신청(LeaveRequest)과 클럽 설정의 회비 계좌·휴회 최대 개월 수`.
- [ ] **Step 5: 클라이언트 생성·타입 확인** — `npx prisma generate && npx tsc --noEmit -p .` → 오류 0
- [ ] **Step 6: 커밋** — `git commit -m "chore(prisma): 휴회 신청 표와 클럽 설정의 회비 계좌·휴회 최대 개월 수 칸·마이그레이션 추가"` (운영 적용은 Task 11)

---

### Task 2: 이월 계산의 두 구멍 고치기

**Files:**
- Modify: `src/lib/membership-fee/paymentShift.ts`
- Test: `src/lib/membership-fee/paymentShift.test.ts`(기존에 추가), `src/__tests__/api/clubs/membership-fee/paymentShift.test.ts`(기존에 추가)

**Interfaces:**
- Consumes: `ExemptionPeriod`·`isMonthExempt(periods, year, month)`(`exemption.ts`), `PlannerContext.exemptionsByMember`
- Produces: `ShiftContext = Pick<PlannerContext, 'memberStartAtMap' | 'memberLeftAtMap' | 'leaveMap' | 'exemptionsByMember'> & { paidByMember: Map<number, YM[]> }`. `nextShiftTarget`·`planPaymentShifts` 시그니처는 그대로.

규칙:
- `nextShiftTarget`은 면제 달(`isMonthExempt(ctx.exemptionsByMember.get(id) ?? [], …)`)을 건너뛴다.
- `planPaymentShifts`는 같은 회원·같은 연월의 납부를 한 묶음으로 같은 달로 옮긴다(묶음 안의 모든 건이 `moves`에 같은 `to`로 들어간다). 의무가 있는 달이면 묶음 전부가 `failed`.
- `payments/shift.ts`는 이미 `loadPlannerContext` 전체를 넘기므로 코드 변경 없이 면제를 본다 — `tsc`로 확인.

- [ ] **Step 1: 실패 테스트 (lib)**

```ts
it('같은 달 두 건(부족분 충당)은 같은 달로 함께 옮긴다', () => {
  // 회원 1: 4월 휴회, 4월 납부 15,000·10,000 두 건, 5월 미납
  const plan = planPaymentShifts(ctx, [pay('a', 2026, 4), pay('b', 2026, 4)]);
  expect(plan.moves.map((m) => [m.payment.id, m.to])).toEqual([
    ['a', { year: 2026, month: 5 }],
    ['b', { year: 2026, month: 5 }],
  ]);
});
it('면제 달로는 옮기지 않는다', () => {
  // 4월 휴회, 5월 면제(exemptionsByMember 1: [{ year: 2026, startMonth: 5, endMonth: 5 }])
  expect(nextShiftTarget(ctx, 1, { year: 2026, month: 4 })).toEqual({ year: 2026, month: 6 });
});
```

- [ ] **Step 2: 실패 확인** — `npx jest src/lib/membership-fee/paymentShift.test.ts` → FAIL
- [ ] **Step 3: API 실패 테스트** — 기존 `paymentShift.test.ts`(API)에 "이월할 때 면제 달을 건너뛴다"(`fakeDb.state.exemptions.push(…)` 후 4월 납부 → 6월). Run → FAIL
- [ ] **Step 4: 구현** — 묶음 키는 `${clubMemberId}-${year}-${month}`, 정렬은 기존처럼 앞 달부터.
- [ ] **Step 5: 통과·회귀 확인** — `npx jest src/lib/membership-fee src/__tests__/api/clubs/membership-fee && npx tsc --noEmit -p .` → PASS, 타입 오류 0
- [ ] **Step 6: 커밋** — `git commit -m "fix(membership-fee): 이월할 때 같은 달 두 건을 함께 옮기고 면제 달을 건너뜀"`

---

### Task 3: 휴회 신청 규칙 함수

**Files:**
- Create: `src/lib/membership-fee/leaveRequest.ts`
- Test: `src/lib/membership-fee/leaveRequest.test.ts`

**Interfaces:**
- Consumes: `LeavePeriod`·`isMonthInLeave`(`feeObligation.ts`), `kstYearMonth`
- Produces:
  ```ts
  export type YearMonth = { year: number; month: number };
  export const DEFAULT_LEAVE_REQUEST_MAX_MONTHS = 2;
  export function parseYearMonth(value: unknown): YearMonth | null;          // 'YYYY-MM'만, 월 1~12
  export function leaveMonthCount(start: YearMonth, end: YearMonth): number;  // 양끝 포함
  export function formatLeaveRange(start: YearMonth, end: YearMonth | null): string; // "2026.12 ~ 2027.01", end null이면 "~ 미정"
  export interface LeaveRequestRuleInput {
    start: YearMonth; end: YearMonth; maxMonths: number;
    feeStartAt: Date | null; feeExcluded: boolean;
    leaves: LeavePeriod[];                       // 그 회원의 MemberLeave (끝 없는 것 포함)
    pendingRequests: { startYear: number; startMonth: number; endYear: number; endMonth: number }[];
  }
  export function leaveRequestBlockReason(input: LeaveRequestRuleInput): string | null;
  ```
- 검사 순서와 메시지(스펙 5.2): 회비 대상 아님 "회비 대상이 아닌 회원입니다" → 시작 > 끝 "끝나는 달이 시작하는 달보다 빠릅니다" → 개월 수 > 최대 `한 번에 최대 ${maxMonths}개월까지 신청할 수 있습니다` → 시작 < 회비 시작월(한국 연월) "회비를 내기 시작한 달보다 앞선 달은 신청할 수 없습니다" → 겹침 "이미 휴회 중이거나 신청한 달과 겹칩니다".

- [ ] **Step 1: 실패 테스트**

```ts
expect(parseYearMonth('2026-12')).toEqual({ year: 2026, month: 12 });
expect(parseYearMonth('2026-13')).toBeNull(); expect(parseYearMonth('2026-1')).toBeNull(); expect(parseYearMonth(['2026-01'])).toBeNull();
expect(leaveMonthCount({ year: 2026, month: 12 }, { year: 2027, month: 1 })).toBe(2);
expect(formatLeaveRange({ year: 2026, month: 12 }, { year: 2027, month: 1 })).toBe('2026.12 ~ 2027.01');
const base = { start: ym(2026, 12), end: ym(2027, 1), maxMonths: 2, feeStartAt: kstDate(2026, 1, 1), feeExcluded: false, leaves: [], pendingRequests: [] };
expect(leaveRequestBlockReason(base)).toBeNull();                                          // 해를 넘어도 2개월
expect(leaveRequestBlockReason({ ...base, end: ym(2027, 2) })).toBe('한 번에 최대 2개월까지 신청할 수 있습니다');
expect(leaveRequestBlockReason({ ...base, start: ym(2027, 2), end: ym(2027, 1) })).toBe('끝나는 달이 시작하는 달보다 빠릅니다');
expect(leaveRequestBlockReason({ ...base, start: ym(2025, 12), end: ym(2025, 12) })).toBe('회비를 내기 시작한 달보다 앞선 달은 신청할 수 없습니다');
// 회비 시작월이 2026-01-01 00:00 KST(= 2025-12-31 UTC)여도 2026년 1월 신청은 통과
expect(leaveRequestBlockReason({ ...base, start: ym(2026, 1), end: ym(2026, 1) })).toBeNull();
expect(leaveRequestBlockReason({ ...base, feeStartAt: null, start: ym(2020, 1), end: ym(2020, 1) })).toBeNull();
expect(leaveRequestBlockReason({ ...base, leaves: [{ startYear: 2027, startMonth: 1, endYear: 2027, endMonth: 3 }] })).toBe('이미 휴회 중이거나 신청한 달과 겹칩니다');
expect(leaveRequestBlockReason({ ...base, leaves: [{ startYear: 2026, startMonth: 6, endYear: null, endMonth: null }] })).toBe('이미 휴회 중이거나 신청한 달과 겹칩니다');
expect(leaveRequestBlockReason({ ...base, pendingRequests: [{ startYear: 2026, startMonth: 11, endYear: 2026, endMonth: 12 }] })).toBe('이미 휴회 중이거나 신청한 달과 겹칩니다');
expect(leaveRequestBlockReason({ ...base, feeExcluded: true })).toBe('회비 대상이 아닌 회원입니다');
// 지난 달도 고를 수 있다
expect(leaveRequestBlockReason({ ...base, start: ym(2026, 3), end: ym(2026, 4) })).toBeNull();
```

- [ ] **Step 2: 실패 확인** — `npx jest src/lib/membership-fee/leaveRequest.test.ts` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS
- [ ] **Step 5: 커밋** — `git commit -m "feat(membership-fee): 휴회 신청 기간 규칙 함수"`

---

### Task 4: 테스트 메모리 DB 확장과 임원 알림 메일

**Files:**
- Modify: `src/__tests__/api/clubs/membership-fee/fakeFeeDb.ts`
- Create: `src/lib/email/templates/leaveRequest.ts`, Test: `src/lib/email/templates/leaveRequest.test.ts`
- Modify: `src/lib/email.ts` (보내기 함수 추가)
- Create: `src/lib/membership-fee/leaveRequestNotify.ts`, Test: `src/__tests__/api/clubs/membership-fee/leaveRequestNotify.test.ts`

**Interfaces:**
- Produces (fake DB): `leaveRequest`(findMany·findFirst·findUnique·create·update·updateMany·count — `orderBy`는 무시해도 되나 `findMany`는 넣은 순서), `clubCustomSettings`(findUnique·upsert), `club.findUnique`(이름 `'테스트 클럽'`), `memberLeave`에 `count`. `reset()`이 새 상태도 비운다. 헬퍼 `addLeaveRequest(data): number`(기본 `status: 'PENDING'`, `createdAt: new Date(2026, 10, 1)`), `setCustomSettings(data)`. 회원 행에 `user: { email }`를 넣을 수 있다(`select`/`include`를 무시하므로 그대로 돌아온다).
- Produces:
  ```ts
  // templates/leaveRequest.ts
  export interface LeaveRequestEmailParams { clubName: string; memberName: string; range: string; months: number; reason: string; paidCount: number; url: string }
  export const generateLeaveRequestEmailTemplate = (params: LeaveRequestEmailParams) => string; // HTML
  // email.ts
  export async function sendLeaveRequestEmail(params: { recipients: string[]; subject: string; html: string }): Promise<void>;
  // leaveRequestNotify.ts
  export async function notifyLeaveRequested(params: {
    prisma: PrismaClient; host: string | undefined; clubId: number; requesterClubMemberId: number;
    memberName: string; start: YearMonth; end: YearMonth; reason: string; paidCount: number;
  }): Promise<void>; // 절대 던지지 않는다
  ```
- 받는 사람: `clubMember.findMany({ where: { clubId, role: 'ADMIN', status: 'APPROVED' }, select: { id: true, user: { select: { email: true } } } })`에서 신청자 id를 빼고, 메일을 `trim`해 빈 값 제거·중복 제거. 없으면 보내지 않는다.
- 제목 `[${clubName}] ${memberName}님이 휴회를 신청했습니다`. 링크 `${getBaseUrl(host)}/clubs/${clubId}/membership-fee/leave-requests`. 본문에 기간(`formatLeaveRange`)·"N개월"·사유·"이 기간에 이미 낸 회비 N건"·링크.
- 실패(조회·전송 어느 쪽이든)는 `console.error('Error in notifyLeaveRequested:', error)`만 남긴다.

- [ ] **Step 1: 템플릿 실패 테스트** — 결과 HTML에 `'2026.12 ~ 2027.01'`, `'2개월'`, `'개인 사정'`, `'이 기간에 이미 낸 회비 1건'`, 링크 주소가 들어 있다. 사유의 `<b>`는 `&lt;b&gt;`로 이스케이프된다.
- [ ] **Step 2: 알림 실패 테스트** — `jest.mock('@/lib/email', () => ({ sendLeaveRequestEmail: mockSend }))`, prisma는 `fakeDb.prisma`.
  - 임원 두 명(`a@example.com`, `' b@example.com '`)과 같은 메일의 임원 하나, 메일 빈 임원 하나, 일반 회원 하나 → `recipients`가 `['a@example.com', 'b@example.com']`, 제목 `'[테스트 클럽] 가나다님이 휴회를 신청했습니다'`.
  - 신청자가 임원이면 그 사람 메일이 빠진다.
  - 받는 사람이 없으면 `mockSend`를 부르지 않는다.
  - `mockSend`가 reject해도 `notifyLeaveRequested`는 resolve한다.
- [ ] **Step 3: 실패 확인** — `npx jest src/lib/email/templates/leaveRequest.test.ts src/__tests__/api/clubs/membership-fee/leaveRequestNotify.test.ts` → FAIL
- [ ] **Step 4: fake DB 확장, 템플릿, `sendLeaveRequestEmail`(기존 transporter, from은 `process.env.EMAIL_USER`), `notifyLeaveRequested` 구현**
- [ ] **Step 5: 통과·회귀 확인** — `npx jest src/lib/email src/__tests__/api/clubs/membership-fee` → PASS
- [ ] **Step 6: 커밋** — `git commit -m "feat(membership-fee): 휴회 신청 임원 알림 메일과 테스트 메모리 DB 확장"`

---

### Task 5: 회원 API — 내 신청 목록·미리보기·신청·취소

**Files:**
- Create: `src/schemas/leave-request.schema.ts`, `src/types/leave-request.types.ts`
- Create: `src/lib/membership-fee/leaveRequestLoader.ts`
- Create: `src/pages/api/clubs/[id]/leave-requests/index.ts`(이 Task는 POST만, GET은 Task 6), `my.ts`, `preview.ts`, `[requestId]/cancel.ts`
- Test: `src/__tests__/api/clubs/membership-fee/leaveRequests.member.test.ts`

**Interfaces:**
- Consumes: Task 3 전부, Task 4 `notifyLeaveRequested`·fake DB
- Produces:
  ```ts
  // leave-request.schema.ts
  export const leaveRequestCreateSchema = z.object({
    start: z.string({ required_error: '시작 연월을 골라주세요' }),
    end: z.string({ required_error: '끝나는 연월을 골라주세요' }),
    reason: z.string().trim().min(1, '사유를 입력해주세요').max(50, '사유는 50자까지 쓸 수 있습니다'),
  });
  export const leaveRequestRejectSchema = z.object({
    reason: z.string().trim().min(1, '거절 사유를 입력해주세요').max(100, '거절 사유는 100자까지 쓸 수 있습니다'),
  });
  // leave-request.types.ts
  export type LeaveRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELED';
  export interface LeaveRequestItem { id: number; startYear: number; startMonth: number; endYear: number; endMonth: number; months: number; reason: string; status: LeaveRequestStatus; createdAt: string; decidedAt: string | null; rejectReason: string | null }
  export interface MyLeaveRequests { requests: LeaveRequestItem[]; maxMonths: number }
  export interface LeaveRequestPreview { months: number; paidCount: number; error: string | null }
  // leaveRequestLoader.ts — 미리보기·신청·임원 목록이 같이 쓴다 (prisma 또는 tx)
  export async function loadLeaveRuleContext(db: Prisma.TransactionClient | PrismaClient, clubId: number, member: { id: number; feeObligationStartAt: Date | null; feeExcluded: boolean }): Promise<Omit<LeaveRequestRuleInput, 'start' | 'end'>>;
  export async function countPaidInRange(db: Prisma.TransactionClient | PrismaClient, clubMemberId: number, start: YearMonth, end: YearMonth): Promise<number>;
  export function toLeaveRequestItem(row: LeaveRequestRow): LeaveRequestItem; // months는 leaveMonthCount
  ```
- `maxMonths` = `clubCustomSettings.findUnique({ where: { clubId } })?.leaveRequestMaxMonths ?? DEFAULT_LEAVE_REQUEST_MAX_MONTHS`.

엔드포인트(모두 `withAuth`, 회원은 `requireClubMember`):
- `GET my` → `{ requests, maxMonths }`. requests = 내 `PENDING` 전부 + `REJECTED` 전부, 대기 먼저(신청일 순) 그다음 거절(처리일 최근 순).
- `GET preview?start=&end=` → 둘 다 `parseYearMonth` 실패면 400 "연월을 확인해주세요". 성공이면 `{ months, paidCount, error: leaveRequestBlockReason(...) }`(규칙 위반도 200, `error`에 사유). 저장 안 함.
- `POST index` — 이 Task에서 `index.ts`는 POST만 받고 다른 메서드는 405(Task 6이 임원용 GET을 더한다). zod 실패 400. 연월 파싱 실패 400 "연월을 확인해주세요". 트랜잭션: 내 행 잠금 → `loadLeaveRuleContext(tx, …)` → 규칙 위반 400(그 사유) → `leaveRequest.create` → 트랜잭션 밖에서 `try { await notifyLeaveRequested(...) } catch (e) { console.error(...) }` → 200 `{ request: LeaveRequestItem }`, 메시지 "휴회를 신청했습니다".
- `POST [requestId]/cancel` → 내 신청이 아니면 404 "신청을 찾을 수 없습니다". `updateMany({ where: { id, clubMemberId: me.id, status: 'PENDING' }, data: { status: 'CANCELED', decidedAt: new Date() } })`의 count가 0이면 400 "이미 처리된 신청입니다". 200 "휴회 신청을 취소했습니다".

- [ ] **Step 1: 실패 테스트** — `mockUserId` 방식(①의 `feeHistory.test.ts`와 같음), `jest.mock('@/lib/membership-fee/leaveRequestNotify', () => ({ notifyLeaveRequested: mockNotify }))`. 시각 `2026-11-20T03:00:00Z`.
  - 신청: 200, `fakeDb.state.leaveRequests`에 PENDING 1건, `mockNotify`가 `requesterClubMemberId: 1`, `paidCount`(기간 안 납부 수)로 불림.
  - 설정 행이 없으면 최대 2개월(3개월 신청 400 "한 번에 최대 2개월까지 신청할 수 있습니다"), `setCustomSettings({ clubId: 1, leaveRequestMaxMonths: 3 })`면 3개월 통과.
  - 대기 신청과 겹치는 두 번째 신청 400 "이미 휴회 중이거나 신청한 달과 겹칩니다".
  - 사유 빈 값 400 "사유를 입력해주세요", 51자 400, `start: '2026-13'` 400 "연월을 확인해주세요".
  - `mockNotify`가 reject해도 200이고 신청은 저장돼 있다(핸들러가 알림 호출을 `try/catch`로 한 번 더 감싼다 — Task 4의 "던지지 않음"과 이중 안전망).
  - 탈퇴·대기 회원 403, 비로그인 클럽 밖 403.
  - 미리보기: `{ months: 2, paidCount: 1, error: null }`, 위반이면 `error`에 사유·200, 연월 형식 오류 400.
  - 내 목록: 대기 2·거절 1·승인 1·취소 1 → 대기 2·거절 1만, 대기 먼저. `maxMonths` 포함.
  - 취소: 내 대기 → 200·CANCELED, 이미 처리 → 400 "이미 처리된 신청입니다", 남의 신청 id → 404.
- [ ] **Step 2: 실패 확인** — `npx jest src/__tests__/api/clubs/membership-fee/leaveRequests.member.test.ts` → FAIL
- [ ] **Step 3: 스키마·타입·로더·핸들러 구현**
- [ ] **Step 4: 통과·타입 확인** — 같은 명령 + `npx tsc --noEmit -p .` → PASS, 오류 0
- [ ] **Step 5: 커밋** — `git commit -m "feat(membership-fee): 회원의 휴회 신청·미리보기·취소 API"`

---

### Task 6: 임원 API — 목록·승인·거절, 대시보드 대기 건수

**Files:**
- Create: `src/lib/membership-fee/leaveRequestApproval.ts`
- Modify: `src/pages/api/clubs/[id]/leave-requests/index.ts` (GET 추가)
- Create: `src/pages/api/clubs/[id]/leave-requests/[requestId]/approve.ts`, `reject.ts`
- Modify: `src/pages/api/clubs/[id]/membership-fee/dashboard.ts`, `src/types/membership-fee.types.ts`(`PaymentDashboardData.pendingLeaveRequests: number`)
- Modify: `src/types/leave-request.types.ts`
- Test: `src/__tests__/api/clubs/membership-fee/leaveRequests.admin.test.ts`, `dashboard.test.ts`(기존에 추가)

**Interfaces:**
- Consumes: Task 2 `planPaymentShifts`·`ShiftContext`, Task 3, Task 5 로더·타입
- Produces:
  ```ts
  // leave-request.types.ts 추가
  export interface AdminLeaveRequestItem extends LeaveRequestItem { userId: number; memberName: string | null; paidCount: number; decidedByName: string | null }
  export interface LeaveApprovalResult {
    request: LeaveRequestItem;
    moved: { from: YearMonth; to: YearMonth; amount: number }[];
    notMoved: { year: number; month: number; amount: number; reason: string }[];
  }
  // leaveRequestApproval.ts
  export class LeaveRequestError extends Error {
    constructor(message: string, readonly status: 400 | 404 = 400) { super(message); }
  }
  export async function approveLeaveRequest(tx: Prisma.TransactionClient, params: { clubId: number; requestId: number; deciderId: number }): Promise<LeaveApprovalResult>;
  ```
- `GET index?status=pending|decided`(임원): pending = PENDING(신청일 순), decided = APPROVED·REJECTED·CANCELED(처리일 최근 순). 그 외 값 400 "보기 값을 확인해주세요". 응답 `{ requests: AdminLeaveRequestItem[] }`. 신청이 그 클럽 회원 것인지 회원 id로 거른다.
- `approveLeaveRequest` 순서(스펙 5.4): 신청 읽기(그 클럽 회원 것이 아니면 `LeaveRequestError('신청을 찾을 수 없습니다')` → 404로) → 회원 행 잠금 → PENDING 아니면 "이미 처리된 신청입니다" → 기존 휴회와 겹치면 "이미 휴회로 등록된 달과 겹칩니다"(최대 개월 수는 안 봄) → `memberLeave.create` → 그 회원 한 명의 `ShiftContext`를 `tx`로 읽어(시작월, 탈퇴일은 `status === 'LEFT'`일 때만, 새 휴회 포함 휴회 목록, 모든 납부, 모든 면제) **신청 기간 안의 납부만** `planPaymentShifts` → 옮길 건 `membershipPayment.update` → `updateMany({ where: { id, status: 'PENDING' } , data: { status: 'APPROVED', decidedById, decidedAt, memberLeaveId } })` count 0이면 "이미 처리된 신청입니다"(트랜잭션이 되돌린다).
  - 핸들러는 `LeaveRequestError`를 `res.status(e.status).json({ error: e.message, status: e.status })`로 바꾼다.
- `POST approve` → 200 `{ data: LeaveApprovalResult, message: '휴회를 승인했습니다' }`.
- `POST reject` → zod(`leaveRequestRejectSchema`) 400, `updateMany(status PENDING)` count 0이면 400 "이미 처리된 신청입니다", 200 "휴회 신청을 거절했습니다". 신청이 그 클럽 것이 아니면 404.
- 대시보드: `Promise.all`에 `prisma.leaveRequest.count({ where: { status: 'PENDING', clubMember: { clubId } } })`를 더해 `data.pendingLeaveRequests`.

- [ ] **Step 1: 실패 테스트**
  - 승인: 회원 1(2026-01부터), 12월 납부 1건, 신청 2026.12~2027.01 → 200, `state.leaves`에 12~1월 휴회 1건, 12월 납부가 2027년 2월로, `moved` `[{ from: {2026,12}, to: {2027,2}, amount: 25000 }]`, 신청 APPROVED·`memberLeaveId`·`decidedById: 900`.
  - 기간 밖 의무 없는 납부(탈퇴 전 등)는 그대로 — 2026년 3월 휴회(기존)에 걸린 납부가 있어도 안 옮겨진다.
  - 옮길 의무월이 없으면(탈퇴 회원, `leftAt` 2026-12) `notMoved`에 사유 `'옮길 의무월이 없습니다'`.
  - 취소된 신청 승인 → 400 "이미 처리된 신청입니다", `state.leaves` 0건. 같은 신청 두 번 승인 → 두 번째 400, 휴회 1건.
  - 승인 전 기존 휴회와 겹침 → 400 "이미 휴회로 등록된 달과 겹칩니다".
  - 다른 클럽 회원의 신청 → 404. 일반 회원이 승인·거절·목록 → 403.
  - 대기 신청만 있을 때 대시보드 그 회원의 `cells`가 신청 전과 같다(12월 `FUTURE`/`UNPAID` 그대로), `pendingLeaveRequests: 1`.
  - 거절: 사유 없음 400 "거절 사유를 입력해주세요", 성공 200·REJECTED·`rejectReason`, 처리된 것 400.
  - 목록: pending/decided 나눔, `paidCount`·`memberName`·`months`, 잘못된 status 400.
- [ ] **Step 2: 실패 확인** — `npx jest src/__tests__/api/clubs/membership-fee/leaveRequests.admin.test.ts src/__tests__/api/clubs/membership-fee/dashboard.test.ts` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과·회귀·타입** — `npx jest src/__tests__/api/clubs/membership-fee && npx tsc --noEmit -p .` → PASS, 오류 0
- [ ] **Step 5: 커밋** — `git commit -m "feat(membership-fee): 임원의 휴회 신청 목록·승인(휴회 등록과 이월)·거절 API"`

---

### Task 7: 클럽 설정 "회비" 묶음과 납부 이력의 계좌

**Files:**
- Create: `src/pages/api/clubs/[id]/custom/fee.ts`, `src/components/organisms/forms/FeeSettingsForm.tsx`
- Modify: `src/hooks/useCustomSettings.ts`(`useFeeSettings`), `src/types/custom-settings.types.ts`(`FeeSettings`), `src/pages/clubs/[id]/custom/index.tsx`(`customSettings`에 `{ id: 'fee', … }`, `renderForm`에 `case 'fee'`)
- Modify: `src/pages/api/clubs/[id]/members/[userId]/fee-history.ts`, `src/types/membership-fee.types.ts`(`MemberFeeHistory.feeBankAccount: string | null`)
- Test: `src/__tests__/api/clubs/custom/fee.test.ts`, `src/__tests__/components/forms/FeeSettingsForm.dom.test.tsx`, `feeHistory.test.ts`(기존에 추가)

**Interfaces:**
- Produces: `GET/PUT /api/clubs/[id]/custom/fee` → `{ feeBankAccount: string | null, leaveRequestMaxMonths: number }`(행 없으면 `null`·2). GET·PUT 모두 `requireClubAdminRequest`(메뉴 API와 같은 꼴: 응답 본문은 객체 그대로, 오류는 `{ error }`). PUT 검증: 계좌 `trim` 후 빈 값은 `null`, 100자 초과 400 "계좌는 100자까지 쓸 수 있습니다"; 개월 수 정수 1~12 아니면 400 "휴회 최대 개월 수는 1~12 사이로 정해주세요". `upsert`.
- `export interface FeeSettings { feeBankAccount: string | null; leaveRequestMaxMonths: number }`, `useFeeSettings(clubId)` 키 `['feeSettings', clubId]`.
- 설정 목록 항목: `{ id: 'fee', name: '회비', title: '회비 설정', description: '회비 계좌와 휴회 신청 최대 개월 수를 정합니다.' }`. 폼 칸: `FormField label="회비 계좌"`(`Input`, placeholder `카카오뱅크 0000-00-0000000 예금주 OOO`, 도움말 "비우면 회원의 내 회비에 입금 안내가 나오지 않아요."), `FormField label="휴회 신청 — 한 번에 신청할 수 있는 최대 개월 수"`(`Input type="number" min=1 max=12`). 저장 뒤 `['feeSettings', clubId]`·`['memberFeeHistory', clubId]` 무효화, 토스트 "회비 설정을 저장했습니다".
- 납부 이력 API: `clubCustomSettings.findUnique({ where: { clubId }, select: { feeBankAccount: true } })?.feeBankAccount ?? null`을 `feeBankAccount`로 싣는다(회비 대상 아님이어도).

- [ ] **Step 1: 실패 테스트** — API: 행 없을 때 GET 기본값, PUT 저장·빈 계좌 `null`·범위 밖 400·회원 403(`getAuthUser` mock). 폼: 불러온 값 표시, 저장 시 `axios.put('/api/clubs/1/custom/fee', { feeBankAccount: '카카오뱅크 0000', leaveRequestMaxMonths: 3 })`. 납부 이력: `setCustomSettings({ clubId: 1, feeBankAccount: '카카오뱅크 0000' })` → `data.feeBankAccount`, 없으면 `null`.
- [ ] **Step 2: 실패 확인** — `npx jest src/__tests__/api/clubs/custom/fee.test.ts src/__tests__/components/forms/FeeSettingsForm.dom.test.tsx src/__tests__/api/clubs/membership-fee/feeHistory.test.ts` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과·지킴이·타입** — Step 2 명령 + `npx jest src/__tests__/guards src/__tests__/styles && npx tsc --noEmit -p .` → PASS
- [ ] **Step 5: 커밋** — `git commit -m "feat(membership-fee): 클럽 설정에 회비 계좌·휴회 최대 개월 수, 납부 이력에 계좌"`

---

### Task 8: 회원 화면 — 입금 안내와 휴회 신청·취소

**Files:**
- Modify: `src/components/organisms/membership-fee/MemberFeeHistoryView.tsx`(prop `showDepositGuide`, `leavesSlot`)
- Modify: `src/components/organisms/membership-fee/MemberFeeHistorySection.tsx`(prop `showDepositGuide`, `renderLeaves`)
- Create: `src/hooks/membership-fee/useLeaveRequests.ts`(+ index export)
- Create: `src/components/organisms/membership-fee/MyLeaveSection.tsx`(그릇), `MyLeaveView.tsx`(그림), `LeaveRequestSheet.tsx`(신청 시트)
- Modify: `src/pages/clubs/[id]/my-fee.tsx`, `src/pages/dev/screen-preview.tsx`, `src/components/organisms/membership-fee/previewFeeHistory.ts`(`feeBankAccount`)
- Modify: `src/constants/statusTone.ts`(domain `leaveRequest`: PENDING warning, APPROVED positive, REJECTED negative, CANCELED neutral)
- Test: `MemberFeeHistoryView.dom.test.tsx`(추가), `src/__tests__/components/membership-fee/MyLeaveView.dom.test.tsx`, `LeaveRequestSheet.dom.test.tsx`, `src/__tests__/pages/clubs/[id]/my-fee.dom.test.tsx`(추가), `statusTone.test.ts`(추가)

**Interfaces:**
- Consumes: Task 5·6 타입과 API, Task 7 `feeBankAccount`
- Produces:
  ```ts
  // useLeaveRequests.ts — 키 앞부분 LEAVE_REQUESTS_KEY = 'leaveRequests'
  export function useMyLeaveRequests(clubId: string): UseQueryResult<MyLeaveRequests>;                 // [KEY, clubId, 'my']
  export function useLeaveRequestPreview(clubId: string, start: string, end: string): UseQueryResult<LeaveRequestPreview>; // 둘 다 'YYYY-MM'일 때만
  export function useCreateLeaveRequest(clubId: string);   // POST, 성공 시 [KEY, clubId] 무효화
  export function useCancelLeaveRequest(clubId: string);   // POST cancel, 같음
  export function useAdminLeaveRequests(clubId: string, status: 'pending' | 'decided');               // Task 9
  export function useApproveLeaveRequest(clubId: string);  // 성공 시 [KEY, clubId]·['paymentDashboard', clubId]·[MEMBER_FEE_HISTORY_KEY, clubId]
  export function useRejectLeaveRequest(clubId: string);   // 성공 시 [KEY, clubId]·['paymentDashboard', clubId]
  // 실패는 axios 오류의 response.data.error를 Error로 다시 던진다
  // MemberFeeHistoryView 추가 props
  showDepositGuide?: boolean;   // 계좌가 있고 회비 대상이면 요약 바로 아래에 "입금 안내"
  leavesSlot?: ReactNode;       // 주면 기본 휴회 묶음 대신 그린다
  // MemberFeeHistorySection 추가 props
  showDepositGuide?: boolean;
  renderLeaves?: (history: MemberFeeHistory) => ReactNode;
  // MyLeaveView
  export function MyLeaveView(props: { year: number; leaves: FeeHistoryLeave[]; requests: LeaveRequestItem[]; maxMonths: number; canRequest: boolean; onOpenRequest: () => void; onSelectPending: (request: LeaveRequestItem) => void }): JSX.Element;
  // LeaveRequestSheet
  export function LeaveRequestSheet(props: { open: boolean; onClose: () => void; maxMonths: number; preview: LeaveRequestPreview | undefined; value: { start: string; end: string; reason: string }; onChange: (value: { start: string; end: string; reason: string }) => void; onSubmit: () => void; submitting: boolean }): JSX.Element;
  ```
- 입금 안내(스펙 5.8): `ListGroup label="입금 안내"`, 줄 title = 계좌, trailing `Button size="sm" variant="secondary"` "복사" → `navigator.clipboard.writeText(계좌)` 뒤 `toast.success('계좌를 복사했어요')`, 묶음 footer 두 줄 "입금자명은 본인 실명으로 해 주세요." / "다른 사람 이름으로 냈다면 재무님께 알려 주세요.".
- `MyLeaveView`(스펙 5.6): `ListGroup label="휴회"`, 머리에 `canRequest`면 [휴회 신청] 버튼. 줄 순서 대기(늘) → 승인 휴회(받은 `leaves`) → 거절(고른 해와 겹치는 것). 줄 title `formatLeaveRange(...) · 사유`, trailing `StatusChip domain="leaveRequest"`: 대기 "신청 중"(누르면 `onSelectPending`), 승인 휴회는 `StatusChip domain="feeMonth" status="LEAVE"` "휴회", 거절 "거절됨"이고 subtitle에 거절 사유. 줄이 없고 신청도 못 하면 묶음을 숨긴다.
- `LeaveRequestSheet`: 제목 "휴회 신청", 칸 "시작 연월"·"끝나는 연월"(`Input type="month"`), "사유"(`Input`, maxLength 50, placeholder "예: 병가, 출산, 부상, 개인 사정"). 안내 두 줄(Global Constraints 문구). `preview.error`가 있으면 칸 아래 빨간 글(토큰 `text-negative`), `paidCount > 0`이면 이월 안내. [신청]은 세 칸이 차고 `preview`가 있고 `error`가 없을 때만 눌린다.
- `MyLeaveSection`: 대기 줄을 누르면 `Sheet title="휴회 신청"`에 기간·사유·신청일과 [신청 취소] → `useConfirm({ title: '휴회 신청을 취소할까요?', confirmLabel: '신청 취소', destructive: true })` → 취소 → 토스트 "휴회 신청을 취소했습니다". 신청 성공 → 토스트 "휴회를 신청했습니다", 시트 닫고 칸 비움. 실패 → 서버 사유 토스트, 시트 유지.
- `my-fee.tsx`: `MemberFeeHistorySection … showDepositGuide renderLeaves={(history) => <MyLeaveSection clubId={clubId} year={history.year} leaves={history.leaves} canRequest={!history.member.feeExcluded} />}`.

- [ ] **Step 1: 실패 테스트**
  - View: `showDepositGuide`+계좌 → "입금 안내"·계좌·두 줄, [복사] 누르면 `writeText` 호출·토스트. 계좌 `null`이거나 `showDepositGuide` 없으면 묶음 없음. `leavesSlot`을 주면 기본 "휴회" 묶음 대신 그것이 보인다.
  - MyLeaveView: 줄 순서(대기 → 휴회 → 거절), 다른 해의 거절은 숨김, 대기는 다른 해여도 보임, `canRequest={false}`면 [휴회 신청] 없음, 대기 줄 클릭 → `onSelectPending`.
  - Sheet: 안내 문구 "한 번에 최대 2개월까지 신청할 수 있어요", `preview.error` 표시 + [신청] 잠김, `paidCount: 1` → "이 기간에 낸 회비 1건은 승인되면 다음 달로 넘어가요", 다 차면 [신청] → `onSubmit`.
  - 페이지(axios mock): 신청 흐름 — [휴회 신청] → 칸 입력 → preview GET → [신청] → `axios.post('/api/clubs/1/leave-requests', { start: '2026-12', end: '2027-01', reason: '개인 사정' })` → 토스트; 대기 줄 → [신청 취소] → `axios.post('/api/clubs/1/leave-requests/5/cancel')`.
  - statusTone `leaveRequest`.
- [ ] **Step 2: 실패 확인** — `npx jest src/__tests__/components/membership-fee "src/__tests__/pages/clubs/\[id\]/my-fee.dom.test.tsx" src/__tests__/constants/statusTone.test.ts` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과·지킴이·타입** — Step 2 명령 + `npx jest src/__tests__/guards src/__tests__/styles && npx tsc --noEmit -p .` → PASS
- [ ] **Step 5: 미리보기** — `screen-preview`의 "내 회비"에 계좌(지어낸 것)·대기 1·거절 1이 보이게 하고, [휴회 신청]이 시트를 연다(가짜, 서버에 안 보냄). `http://localhost:3000/dev/screen-preview?screen=my-fee`를 390·1280 × 라이트·다크로 본다.
- [ ] **Step 6: 커밋** — `git commit -m "feat(membership-fee): 내 회비에 입금 안내와 휴회 신청·취소"`

---

### Task 9: 임원 화면 — 휴회 신청 목록·승인·거절, 대시보드

**Files:**
- Create: `src/pages/clubs/[id]/membership-fee/leave-requests.tsx`, `src/components/organisms/membership-fee/LeaveRequestsView.tsx`
- Modify: `src/components/organisms/membership-fee/FeeDashboardView.tsx`(SHORTCUTS, 대기 줄)
- Modify: `src/pages/dev/admin-preview.tsx`(`SCREENS`에 `{ value: 'fee-leave-requests', label: '휴회 신청' }`)
- Test: `src/__tests__/components/membership-fee/LeaveRequestsView.dom.test.tsx`, `FeeDashboardView.dom.test.tsx`(추가), `src/__tests__/pages/clubs/[id]/membership-fee/leaveRequests.dom.test.tsx`

**Interfaces:**
- Consumes: Task 8 훅(`useAdminLeaveRequests`·`useApproveLeaveRequest`·`useRejectLeaveRequest`), Task 6 타입
- Produces:
  ```ts
  export function LeaveRequestsView(props: {
    status: 'pending' | 'decided'; onChangeStatus: (s: 'pending' | 'decided') => void;
    requests: AdminLeaveRequestItem[] | undefined; isLoading: boolean;
    onApprove: (id: number) => Promise<boolean>; onReject: (id: number, reason: string) => Promise<boolean>;
    busy: boolean;
  }): JSX.Element;
  ```
- 화면: `PageHeader title="휴회 신청" backHref="/clubs/{id}/membership-fee"`, `Toolbar` 안 `SegmentedControl` "대기"/"처리됨"(aria-label "보기"). `DataTable` 열: 회원(`memberName`), 기간(`formatLeaveRange · N개월`), 사유, 신청일(`M월 D일`), 상태(`StatusChip domain="leaveRequest"`: 신청 중/승인/거절됨/취소됨). 휴대폰 `list`: title 회원, subtitle 기간·사유, trailing 상태. 빈 목록 "대기 중인 휴회 신청이 없어요"/"처리한 휴회 신청이 없어요".
- 상세 `Sheet title="휴회 신청"`: 회원·기간·사유·신청일, `paidCount > 0`이면 "이 기간에 낸 회비 N건 (승인하면 다음 의무월로 넘김)". 대기면 footer [거절] [승인]. [거절] → `Textarea`(maxLength 100, label "거절 사유") 나오고 [거절 확정]은 사유가 있어야 눌림. 처리됨이면 처리한 임원·처리일·거절 사유.
- 승인 결과(스펙 5.4): `moved`만 → 토스트 `승인했어요 · 낸 회비 N건을 2027년 2월·3월로 넘겼어요`(옮긴 게 없으면 "휴회를 승인했어요"); `notMoved` 있으면 `void confirm({ title: '넘기지 못한 납부 N건 — 회원 상세에서 확인해 주세요', message: 각 줄 "• 2026년 12월 25,000원: 사유", hideCancel: true })`. 성공하면 시트 닫음.
- 페이지는 `withAuth(Page, { requireAuth: true, checkPermission: checkClubAdminPermission })`.
- 대시보드: `SHORTCUTS`에 `{ path: 'leave-requests', label: '휴회 신청', icon: CalendarMinus }`(lucide). `dashboard.pendingLeaveRequests > 0`이면 `LatestUploadCard` 아래 `ListGroup`에 `ListRow href=".../leave-requests" title="대기 중인 휴회 신청 {N}건"`.

- [ ] **Step 1: 실패 테스트** — View: 열·상태 글, 행 클릭 → 시트, [승인] → `onApprove(5)`, [거절] → 사유 입력 전 잠김 → 입력 후 `onReject(5, '증빙이 필요해요')`, 처리됨 보기에서 처리 정보, 빈 문구. 대시보드: `pendingLeaveRequests: 2` → 줄과 링크, 0이면 없음, 바로가기 "휴회 신청". 페이지(axios mock): 승인 응답 `moved` 2건 → 토스트 글, `notMoved` 1건 → 확인창 제목.
- [ ] **Step 2: 실패 확인** — `npx jest src/__tests__/components/membership-fee "src/__tests__/pages/clubs/\[id\]/membership-fee/leaveRequests.dom.test.tsx"` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과·지킴이·타입** — Step 2 명령 + `npx jest src/__tests__/guards src/__tests__/styles && npx tsc --noEmit -p .` → PASS
- [ ] **Step 5: 미리보기** — `admin-preview?screen=fee-leave-requests`(대기 2·처리됨 2, 지어낸 이름)를 390·1280 × 라이트·다크로 본다. `fee-dashboard` 미리보기에 `pendingLeaveRequests: 2`.
- [ ] **Step 6: 커밋** — `git commit -m "feat(membership-fee): 임원의 휴회 신청 화면과 대시보드 대기 알림"`

---

### Task 10: 문서

**Files:**
- Create: `docs/회비 정산/회원별 납부 현황/기능/휴회-신청.md`, `docs/회비 정산/회원별 납부 현황/기능/입금-안내.md`
- Modify: `docs/회비 정산/회원별 납부 현황/회원별-납부현황-컨텍스트.md`, `README.md`, `기능/납부월-이월.md`(변경 이력에 "같은 달 두 건 함께, 면제 달 건너뜀" 한 줄)

- [ ] **Step 1: 기능 문서 두 개** — 문서화 정책 순서(배경 → 도입한 개선 → 설계 의사결정 → 백엔드/프런트 처리 → UX 디테일 → 검증 → 변경 이력). 실명 없이. 마이그레이션 이름과 "운영 적용은 사용자 확인 뒤"를 적는다.
- [ ] **Step 2: 컨텍스트·README 링크** — 컨텍스트 7-3절 아래 "휴회 신청"·"입금 안내" 한 줄씩과 8절 링크.
- [ ] **Step 3: 전체 확인** — `npx jest && npx tsc --noEmit -p . && npm run lint` → 모두 통과(린트 오류 0)
- [ ] **Step 4: 커밋** — `git commit -m "docs(membership-fee): 휴회 신청·입금 안내 기능 문서와 화면 컨텍스트 갱신"`

---

### Task 11: 운영 DB에 마이그레이션 적용 (사용자 승인 필요 — 여기서 멈춤)

- [ ] **Step 1: 멈추고 사용자에게 확인받는다** — 적용할 SQL(`prisma/migrations/20261204120000_leave_request_and_fee_account/migration.sql`), 영향(새 표 하나, `ClubCustomSettings`에 기본값 있는 칸 둘 — 기존 행 영향 없음), 백업 상태 확인을 안내한다. 승인 없이는 다음 단계로 가지 않는다.
- [ ] **Step 2: 적용 전 diff 재확인** — `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script`가 Task 1의 SQL과 같다.
- [ ] **Step 3: 적용(승인 뒤)** — `npx prisma db execute --file prisma/migrations/20261204120000_leave_request_and_fee_account/migration.sql --schema prisma/schema.prisma` → `npx prisma migrate resolve --applied 20261204120000_leave_request_and_fee_account`
- [ ] **Step 4: 확인** — 같은 diff 명령 → `-- This is an empty migration.`
- [ ] **Step 5: 클럽 설정에 회비 계좌 넣기 안내** — 계좌 값은 사용자가 화면에서 넣는다(코드·문서에 실제 계좌를 쓰지 않는다).
