# 엑셀 「월별 회비」 시트 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 회비 엑셀 파일에 두 번째 시트 「{연도}년 월별 회비」를 더한다. 이 시트에 결산용 표(통장에 들어온 날 기준)와 걷힘 확인용 표(그 달 몫 기준)를 싣는다.

**Architecture:** 두 표의 숫자는 순수 함수 두 개로 계산한다. 결산용은 `summarizeBankFees`, 걷힘 확인용은 `summarizeCollection`이다. 걷힘 확인용은 「납부현황」 시트가 쓰는 `MemberYearStatus` 행을 그대로 받으므로 대시보드와 판정이 같다. 결산용은 전년·그 해의 입금을 한 번 조회해서 계산한다. `buildFeeStatusWorkbook`은 `monthly`를 받으면 두 번째 시트를 쓰고, 첫 시트는 건드리지 않는다.

**Tech Stack:** Next.js Pages Router API, Prisma, exceljs, Jest(`npx jest`).

**Spec:** `docs/superpowers/specs/2026-12-29-monthly-fee-sheet-design.md` (2026-12-29 승인)

## Global Constraints

- `.env`의 `DATABASE_URL`은 프로덕션 DB다. 이 작업은 DB를 읽기만 한다. 스키마를 바꾸지 않고, DB 상태를 바꾸는 명령을 실행하지 않는다.
- 공개 저장소다. 커밋·테스트·문서에 회원 실명, 납부 상태, 운영 금액을 쓰지 않는다. 테스트 이름은 가나다·김가온·이나래만 쓰고, 운영 확인 결과는 비율이나 건수로만 적는다.
- 「{연도}년 납부현황」 시트의 모양과 내용은 바꾸지 않는다. `exportWorkbook.test.ts`에 있던 테스트는 고치지 않고 통과해야 한다.
- 거래일의 연·월은 반드시 `src/lib/membership-fee/kst.ts`의 `kstYearMonth`로 읽는다. 테스트의 날짜는 `kstDate`로 만든다.
- 새 시트의 문구는 아래와 글자 하나까지 같아야 한다.
  - 시트 이름과 제목: `{연도}년 월별 회비`
  - 반영일: `반영일 : {연}.{월}.{일}` (「납부현황」과 같은 형식)
  - 결산용 구역 제목: `결산용 — 통장에 들어온 날 기준 (회비만)`
  - 결산용 머리글: `달`, `통장에 들어온 회비`, `이번 달 회비`, `밀린 회비`, `미리 낸 회비`
  - 걷힘 확인용 구역 제목: `걷힘 확인용 — 그 달 몫 기준`
  - 걷힘 확인용 머리글: `달`, `내야 하는 회원`, `받아야 할 돈`, `받은 돈`, `덜 받은 돈(남은 회원)`, `덜 받은 돈(탈퇴 회원)`
  - 달 칸: `1월` … `12월`, 합계 줄: `합계`
  - 메모 줄 (금액은 `n.toLocaleString('ko-KR')`):
    - `· {연도-1}년에 미리 받은 {연도}년 몫: {금액}원`
    - `· 통장 밖에서 직접 추가한 회비: {건수}건 {금액}원`
    - `· 아직 확정하지 않은 입금: {건수}건 {금액}원 (회비가 아닌 입금도 섞여 있을 수 있습니다)`
    - `· 달에 넣지 않은 초과 금액: {금액}원`
- 금액 칸의 숫자 형식은 `#,##0`이다. 반영일이 든 달 뒤의 달은 0이 아니라 빈칸으로 둔다(달 이름만 쓴다).
- 테스트 파일은 `src/pages/` 안에 두지 않는다. 도메인 테스트는 `src/lib/membership-fee/*.test.ts`에, API 테스트는 `src/__tests__/api/clubs/membership-fee/*.test.ts`에 둔다.
- 커밋 메시지는 `feat(membership-fee): …` 또는 `docs(membership-fee): …` 형식으로 쓴다. `Co-Authored-By` 트레일러는 넣지 않는다.
- lint는 `npx eslint --no-eslintrc -c .eslintrc.js --fix <파일...>`로 돌린다. 타입 검사는 `npx tsc --noEmit -p .`로 한다.

## Review Focus

- **미리 낸 회원의 앞으로 올 달이 `PAID`로 보이는 경우.**
  - 반영일 뒤의 달은 걷힘 확인용 표에서 빈칸이어야 한다. 미리 낸 회원만 들어간 받아야 할 돈이 나오면 안 된다(Task 1 테스트).
- **한국 시각 1월 1일 0시 앞뒤의 입금.**
  - 12월 31일 23:59(한국 시각)의 입금은 전년 입금이다. 그 해 몫이면 "전년에 미리 받은" 메모로 가야 하고, 1월 줄에 들어가면 안 된다(Task 2 테스트).
- **한 회원이 더 낸 돈이 다른 회원의 덜 낸 돈을 가리는 경우.**
  - 덜 받은 돈은 회원마다 따로 구한다. 받은 돈은 받아야 할 돈을 넘지 않는다(Task 1 테스트).
- **면제 달에 낸 기록이 있는 임원.**
  - 칸 상태가 `EXEMPT`이므로 내야 하는 회원과 받아야 할 돈에 들어가지 않는다(Task 1 테스트).
- **입금 한 건에 회비가 아닌 몫(초과·행사비)이 섞인 경우.**
  - 결산용 금액은 걸린 납부의 합이다. 초과 몫만 메모 줄로 간다(Task 2 테스트).

## File Structure

| 파일 | 책임 | 작업 |
| --- | --- | --- |
| `src/lib/membership-fee/memberYearStatus.ts` | `MemberYearStatus`에 달마다 내야 할 금액 `dues`를 싣기 | 수정 |
| `src/lib/membership-fee/monthlyFeeSummary.ts` | 두 표의 숫자 계산 (순수 함수, 타입) | 새로 |
| `src/lib/membership-fee/monthlyFeeSummary.test.ts` | 위 계산의 테스트 | 새로 |
| `src/lib/membership-fee/monthlyFeeSummaryLoader.ts` | 입금 조회 후 두 계산을 묶기 | 새로 |
| `src/lib/membership-fee/feeStatusExport.ts` | `manualPayments`도 돌려주기 | 수정 |
| `src/lib/membership-fee/exportWorkbook.ts` | 두 번째 시트 쓰기 | 수정 |
| `src/lib/membership-fee/exportWorkbook.test.ts` | 두 번째 시트 테스트 (기존 테스트는 그대로) | 수정 (추가만) |
| `src/pages/api/clubs/[id]/membership-fee/export.ts` | 요약을 불러 넘기기 | 수정 |
| `src/__tests__/api/clubs/membership-fee/export.test.ts` | API가 두 시트를 보내는지 | 수정 (추가만) |
| `docs/회비 정산/회원별 납부 현황/…` | 기능 문서와 링크 | 새로·수정 |

---

### Task 1: 걷힘 확인용 계산

**Files:**
- Modify: `src/lib/membership-fee/memberYearStatus.ts` (`MemberYearStatus` 인터페이스, `buildMemberYearStatus`의 반환)
- Create: `src/lib/membership-fee/monthlyFeeSummary.ts`
- Test: `src/lib/membership-fee/monthlyFeeSummary.test.ts`, `src/lib/membership-fee/memberYearStatus.test.ts` (추가만)

**Interfaces:**
- Produces:
  - `MemberYearStatus.dues: Record<number, number>` — 달 → 내야 할 금액. `member.dueByMonth`를 그대로 옮긴다. 없는 달은 키가 없다.
  - `lastFilledMonth(year: number, today: Date): number` — 표를 채우는 마지막 달. 지난해면 12, 다음 해 이후면 0, 그 해면 `kstYearMonth(today).month`.
  - `interface CollectionMonth { month: number; members: number; due: number; received: number; shortStaying: number; shortLeft: number }`
  - `summarizeCollection(rows: MemberYearStatus[], lastMonth: number): (CollectionMonth | null)[]` — 길이 12. 인덱스 `month - 1`. `month > lastMonth`면 `null`.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

  - 픽스처는 `exportWorkbook.test.ts`의 `member()`처럼 `buildMemberYearStatus(2026, input, kstDate(2026, 4, 20))`로 만든다.
  - 모든 회원의 `dueByMonth`는 1~12월 25,000원이다. 다른 값이 필요한 테스트만 바꾼다.
  - `memberYearStatus.test.ts`에 테스트 `'dues에 달마다 내야 할 금액을 싣는다'`를 더한다. `dueByMonth: new Map([[1, 25000], [2, 20000]])` → `expect(status.dues).toEqual({ 1: 25000, 2: 20000 })`. `dueByMonth`가 없으면 `{}`다.
  - `monthlyFeeSummary.test.ts`의 `describe('lastFilledMonth')`:
    - `lastFilledMonth(2026, kstDate(2026, 4, 20))` → `4`
    - `lastFilledMonth(2025, kstDate(2026, 4, 20))` → `12`
    - `lastFilledMonth(2027, kstDate(2026, 4, 20))` → `0`
    - `lastFilledMonth(2026, kstDate(2026, 5, 1, 0, 30))` → `5` (UTC로는 4월 30일이다)
  - `describe('summarizeCollection')`, 모두 `lastMonth = 4`:
    - `'덜 낸 칸은 모자란 금액만, 안 낸 칸은 내야 할 금액 전부를 덜 받은 돈에 넣는다'` — 가나다는 1월에 20,000원(`monthlyPaidAmounts {1: 20000}`, `paidMonths {1}`), 김가온은 1월에 안 냄. → `result[0]`이 `{ month: 1, members: 2, due: 50000, received: 20000, shortStaying: 30000, shortLeft: 0 }`이다.
    - `'더 낸 회원의 몫이 다른 회원의 덜 낸 몫을 가리지 않는다'` — 가나다는 1월에 50,000원(월납), 김가온은 1월에 안 냄. → `received: 25000`, `shortStaying: 25000`.
    - `'탈퇴한 회원의 덜 받은 돈은 탈퇴 회원 칸으로 간다'` — 이나래는 `status: 'LEFT'`, `leftAt: kstDate(2026, 2, 20)`, 1·2월에 안 냄. → 1·2월은 `shortLeft: 25000`, 3월은 `members: 0`.
    - `'면제 달과 휴회 달은 받아야 할 돈에 넣지 않는다'` — 가나다는 `exemptMonths: [2]`이고 2월에 낸 기록이 있다(`paidMonths {2}`). 김가온은 3월 휴회(`leavePeriods` 2026-3~2026-3)다. → 2월은 `members: 1`, `due: 25000`(김가온만). 3월은 `members: 1`, `due: 25000`(가나다만).
    - `'반영일 뒤의 달은 미리 낸 회원이 있어도 비운다'` — 가나다는 1~12월 연납(`paidMonths`·`annualPaidMonths` 1~12)이다. → `result[3]`은 `members: 1`, `result[4]`부터 `result[11]`까지는 모두 `null`이다.
    - `'내야 할 금액이 없는 달은 회원 수에만 센다'` — 가나다는 `dueByMonth`가 비어 있고 1월에 안 냄. → `result[0]`이 `{ month: 1, members: 1, due: 0, received: 0, shortStaying: 0, shortLeft: 0 }`이다.

- [ ] **Step 2: 테스트가 실패하는지 본다**

  Run: `npx jest src/lib/membership-fee/monthlyFeeSummary.test.ts src/lib/membership-fee/memberYearStatus.test.ts`
  Expected: `monthlyFeeSummary`를 찾을 수 없어서, 그리고 `dues`가 `undefined`라서 FAIL.

- [ ] **Step 3: `dues`, `lastFilledMonth`, `summarizeCollection`을 구현한다**

  - 대상 칸은 `month <= lastMonth`이면서 `cells[month]`가 `PAID`·`PARTIAL`·`UNPAID` 중 하나인 칸이다. 스펙 §5.3에 따라 면제·휴회·의무 없음은 칸 상태가 이미 걸러 준다.
  - 칸의 내야 할 금액은 `dues[month] ?? 0`이다.
  - 모자란 금액은 `UNPAID`면 내야 할 금액, `PARTIAL`이면 `shortfalls[month]`, `PAID`면 0이다.
  - 탈퇴 여부는 `row.isLeft`로 가른다.
  - `received = due − shortStaying − shortLeft`.

- [ ] **Step 4: 테스트가 통과하는지 본다**

  Run: `npx jest src/lib/membership-fee`
  Expected: PASS (기존 테스트 포함)

- [ ] **Step 5: 커밋**

  ```bash
  git add src/lib/membership-fee/memberYearStatus.ts src/lib/membership-fee/memberYearStatus.test.ts src/lib/membership-fee/monthlyFeeSummary.ts src/lib/membership-fee/monthlyFeeSummary.test.ts
  git commit -m "feat(membership-fee): 월별 회비 걷힘 확인용 계산 추가"
  ```

### Task 2: 결산용 계산

**Files:**
- Modify: `src/lib/membership-fee/monthlyFeeSummary.ts`
- Test: `src/lib/membership-fee/monthlyFeeSummary.test.ts`

**Interfaces:**
- Consumes: Task 1의 `lastFilledMonth`
- Produces:
  - `interface BankRecordInput { transactionDate: Date; amount: number; status: PaymentRecordStatus; kind: PaymentRecordKind; nonFeeAmount: number; nonFeeKind: NonFeeKind | null; payments: { year: number; month: number; amount: number }[] }` (enum 타입은 `import type … from '@prisma/client'`)
  - `interface BankFeeMonth { month: number; total: number; current: number; arrears: number; advance: number }`
  - `interface BankFeeNotes { prepaidFromLastYear: number; manual: { count: number; amount: number }; unconfirmed: { count: number; amount: number }; unassignedOverpay: number }`
  - `summarizeBankFees(params: { year: number; lastMonth: number; records: BankRecordInput[]; manual: { count: number; amount: number } }): { months: (BankFeeMonth | null)[]; notes: BankFeeNotes }` — `months`는 길이 12, `month > lastMonth`면 `null`.
  - `interface MonthlyFeeSummary { bank: (BankFeeMonth | null)[]; bankNotes: BankFeeNotes; collection: (CollectionMonth | null)[] }`

- [ ] **Step 1: 실패하는 테스트를 쓴다**

  - `describe('summarizeBankFees')`. 모두 `year: 2026`, `lastMonth: 4`, `manual: { count: 0, amount: 0 }`이다. 따로 적지 않으면 입금은 `status: 'CONFIRMED'`, `kind: 'FEE'`, `nonFeeAmount: 0`, `nonFeeKind: null`이다.
    - `'1월에 들어온 연납은 이번 달 회비와 미리 낸 회비로 나뉜다'` — `kstDate(2026, 1, 5)`, 2026년 1~12월 각 25,000원 → `months[0]`이 `{ month: 1, total: 300000, current: 25000, arrears: 0, advance: 275000 }`이다.
    - `'앞선 달 몫은 밀린 회비, 뒤 달과 다음 해 몫은 미리 낸 회비다'` — `kstDate(2026, 2, 3)`. 2025-12, 2026-1, 2026-2, 2027-1 각 25,000원 → `months[1]`이 `{ month: 2, total: 100000, current: 25000, arrears: 50000, advance: 25000 }`이다.
    - `'회비가 아닌 종류, 확정하지 않은 입금, 건너뛴 입금은 표에 넣지 않는다'` — 1월에 `kind: 'EVENT'` 확정, `status: 'PENDING'` 30,000원, `status: 'SKIPPED'` 40,000원(각각 2026-1 납부 25,000원) → `months[0].total`은 `0`이다. `notes.unconfirmed`는 `{ count: 1, amount: 30000 }`이다(`MATCHED`·`ERROR`도 같은 칸에 센다).
    - `'회비가 아닌 몫은 빼고, 초과 몫만 메모로 보낸다'` — 1월 입금 `amount: 30000`, `nonFeeAmount: 5000`, `nonFeeKind: 'OVERPAY'`, 납부 25,000원. 또 다른 1월 입금 `amount: 31000`, `nonFeeAmount: 6000`, `nonFeeKind: 'EVENT'`, 납부 25,000원 → `months[0].total`은 `50000`, `notes.unassignedOverpay`는 `5000`이다.
    - `'한국 시각 1월 1일 0시 앞의 입금은 전년이다'` — `kstDate(2025, 12, 31, 23, 59)`에 2026-1 납부 25,000원과 2025-12 납부 25,000원. `kstDate(2026, 1, 1, 0, 0)`에 2026-1 납부 25,000원 → `notes.prepaidFromLastYear`는 `25000`, `months[0].total`은 `25000`이다.
    - `'전년 입금은 확정한 회비만 미리 받은 몫으로 센다'` — 2025년 12월에 `status: 'PENDING'`이고 2026-1 납부가 있는 입금 → `prepaidFromLastYear`는 `0`이다. 그 해 안의 미확정 건이 아니므로 `unconfirmed.count`도 `0`이다.
    - `'반영일 뒤의 달은 비운다'` → `months[4]`부터 `months[11]`까지 `null`이다.
    - `'직접 추가한 회비는 메모로 그대로 넘긴다'` — `manual: { count: 2, amount: 50000 }` → `notes.manual`도 같다.

- [ ] **Step 2: 테스트가 실패하는지 본다**

  Run: `npx jest src/lib/membership-fee/monthlyFeeSummary.test.ts`
  Expected: `summarizeBankFees is not a function`으로 FAIL

- [ ] **Step 3: `summarizeBankFees`를 구현한다**

  - 입금마다 `kstYearMonth(transactionDate)`로 연·월을 읽는다.
  - 그 해 입금이면:
    - `CONFIRMED`·`FEE`는 그 달 줄에 넣는다. 금액은 `payments`의 합이다. 칸은 `payment.year * 12 + payment.month`를 입금 달과 비교해 고른다.
    - `CONFIRMED`·`FEE`이면서 `nonFeeKind === 'OVERPAY'`인 입금은 `nonFeeAmount`를 초과 메모에 더한다.
    - `PENDING`·`MATCHED`·`ERROR`는 확정하지 않은 입금 메모에 `amount`를 센다.
  - 전년 입금이면 `CONFIRMED`·`FEE`만 보고, `payment.year === year`인 납부의 금액을 미리 받은 몫 메모에 더한다.
  - 그 밖의 입금은 무시한다.

- [ ] **Step 4: 테스트가 통과하는지 본다**

  Run: `npx jest src/lib/membership-fee/monthlyFeeSummary.test.ts`
  Expected: PASS

- [ ] **Step 5: 커밋**

  ```bash
  git add src/lib/membership-fee/monthlyFeeSummary.ts src/lib/membership-fee/monthlyFeeSummary.test.ts
  git commit -m "feat(membership-fee): 월별 회비 결산용 계산 추가"
  ```

### Task 3: 「월별 회비」 시트

**Files:**
- Modify: `src/lib/membership-fee/exportWorkbook.ts`
- Test: `src/lib/membership-fee/exportWorkbook.test.ts` (새 `describe`만 더한다)

**Interfaces:**
- Consumes: Task 2의 `MonthlyFeeSummary`
- Produces: `buildFeeStatusWorkbook(params: { year: number; asOf: Date; rows: MemberYearStatus[]; monthly?: MonthlyFeeSummary }): Promise<Buffer>` — `monthly`가 있으면 두 번째 시트를 더한다. 없으면 지금처럼 시트가 하나다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

  - 새 `describe('buildFeeStatusWorkbook — 월별 회비 시트')`을 만든다. `workbook.worksheets[1]`을 읽고, 구역 제목은 A열 값으로 찾는 도우미 `rowWith(sheet, text)`로 줄을 찾는다.
  - 테스트용 `monthly`는 직접 만든다. `bank[0]`은 `{ month: 1, total: 300000, current: 25000, arrears: 0, advance: 275000 }`, `bank[1..3]`은 0으로 채운 줄, `bank[4..11]`은 `null`이다. `collection`도 같은 모양으로 만든다.
    - `'두 번째 시트 이름과 제목·반영일'` — `worksheets.length`가 `2`이고, `worksheets[1].name`과 A1이 모두 `'2026년 월별 회비'`다. 제목은 A1:F1을 병합하고, F2는 `'반영일 : 2026.4.20'`이다.
    - `'결산용 머리글과 1월 줄, 합계 줄'` — 구역 제목 다음 줄이 Global Constraints의 결산용 머리글 다섯 개다. 그다음 줄은 `['1월', 300000, 25000, 0, 275000]`이고, 금액 칸의 `numFmt`는 `'#,##0'`이다. `'12월'` 다음 줄은 `합계`다.
    - `'반영일 뒤의 달은 달 이름만 쓴다'` — `'5월'` 줄의 B~E열은 `null`이다.
    - `'메모 줄은 0이 아닌 것만 쓴다'` — `prepaidFromLastYear: 150000`, `manual: { count: 2, amount: 50000 }`, `unconfirmed: { count: 0, amount: 0 }`, `unassignedOverpay: 5000` → `'· 2025년에 미리 받은 2026년 몫: 150,000원'`, `'· 통장 밖에서 직접 추가한 회비: 2건 50,000원'`, `'· 달에 넣지 않은 초과 금액: 5,000원'`이 있다. `'· 아직 확정하지 않은 입금'`으로 시작하는 줄은 없다.
    - `'걷힘 확인용 머리글과 합계 줄의 회원 칸은 비운다'` — 머리글 여섯 개를 확인한다. 합계 줄의 B열은 `null`이고, C~F열은 1~4월의 합이다.
    - `'회원 이름을 싣지 않는다'` — `rows`에 `'가나다'`가 있어도 두 번째 시트의 어느 칸에도 `'가나다'`가 없다.
    - `'monthly가 없으면 시트는 하나다'`

- [ ] **Step 2: 테스트가 실패하는지 본다**

  Run: `npx jest src/lib/membership-fee/exportWorkbook.test.ts`
  Expected: 새 테스트는 `worksheets[1]`이 없어서 FAIL. 기존 테스트는 PASS.

- [ ] **Step 3: 두 번째 시트를 구현한다**

  - `exportWorkbook.ts` 안에 `writeMonthlyFeeSheet(workbook, { year, asOf, summary })`를 둔다. 기존 `solid`·`box`·`center`·`HEADER_FILL`·`PAPER`를 그대로 쓴다.
  - 쓰는 순서: 1행 제목(6열 병합) → 2행 반영일 → 빈 줄 → 결산용 구역(제목, 머리글, 1~12월, 합계, 메모 줄) → 빈 줄 → 걷힘 확인용 구역(제목, 머리글, 1~12월, 합계).
  - 인쇄 설정은 「납부현황」과 같다(A4 세로, 가로 한 쪽 맞춤). 열 너비와 메모 글자 크기는 구현자가 정한다.

- [ ] **Step 4: 테스트가 통과하는지 본다**

  Run: `npx jest src/lib/membership-fee/exportWorkbook.test.ts`
  Expected: PASS (기존 테스트 포함)

- [ ] **Step 5: 커밋**

  ```bash
  git add src/lib/membership-fee/exportWorkbook.ts src/lib/membership-fee/exportWorkbook.test.ts
  git commit -m "feat(membership-fee): 회비 엑셀에 월별 회비 시트 추가"
  ```

### Task 4: 조회와 내보내기 API

**Files:**
- Create: `src/lib/membership-fee/monthlyFeeSummaryLoader.ts`
- Modify: `src/lib/membership-fee/feeStatusExport.ts`, `src/pages/api/clubs/[id]/membership-fee/export.ts`
- Test: `src/__tests__/api/clubs/membership-fee/export.test.ts` (추가만)

**Interfaces:**
- Consumes: Task 1의 `lastFilledMonth`·`summarizeCollection`, Task 2의 `summarizeBankFees`·`MonthlyFeeSummary`, Task 3의 `buildFeeStatusWorkbook({ …, monthly })`
- Produces:
  - `FeeStatusExport.manualPayments: { count: number; amount: number }` — `loadMemberYearData`가 이미 내는 값을 그대로 넘긴다.
  - `loadMonthlyFeeSummary(prisma: PrismaClient, params: { clubId: number; year: number; now: Date; rows: MemberYearStatus[]; manualPayments: { count: number; amount: number } }): Promise<MonthlyFeeSummary>`

- [ ] **Step 1: 실패하는 테스트를 쓴다**

  - `export.test.ts`에 `'두 번째 시트에 그 해 월별 회비를 싣는다'`를 더한다.
    - `fakeDb.addRecord({ status: 'CONFIRMED', kind: 'FEE', transactionDate: kstDate(2026, 1, 10), amount: 50000 })`로 입금을 넣는다. 그 id로 회원 1의 2026-1·2026-2 납부(각 25,000원, `paymentRecordId`)를 `addPayment`로 넣는다.
    - `exportYear('2026')`의 `worksheets[1].name`은 `'2026년 월별 회비'`다. 결산용 `'1월'` 줄은 `['1월', 50000, 25000, 0, 25000]`이다.

- [ ] **Step 2: 테스트가 실패하는지 본다**

  Run: `npx jest src/__tests__/api/clubs/membership-fee/export.test.ts`
  Expected: 새 테스트만 FAIL (`worksheets[1]`이 없음)

- [ ] **Step 3: 로더와 API를 구현한다**

  - `loadMonthlyFeeSummary`는 `paymentRecord.findMany`를 한 번 부른다.
    - 조건: `clubId`, `transactionDate`가 `kstDate(year - 1, 1, 1)` 이상이고 `kstDate(year + 1, 1, 1)` 미만.
    - 가져올 것: `BankRecordInput`의 필드와 `payments: { select: { year, month, amount } }`.
  - `lastMonth = lastFilledMonth(year, now)`로 두 계산을 부른다.
  - `export.ts`는 `loadFeeStatusExport` 다음에 `loadMonthlyFeeSummary`를 부르고, 결과를 `buildFeeStatusWorkbook`의 `monthly`로 넘긴다. 권한 검사·응답 형식·파일 이름은 그대로 둔다.
  - 이미지 내보내기(`export-sheet.ts`)는 바꾸지 않는다.

- [ ] **Step 4: 테스트가 통과하는지 본다**

  Run: `npx jest src/__tests__/api/clubs/membership-fee src/lib/membership-fee`
  Expected: PASS

- [ ] **Step 5: 커밋**

  ```bash
  git add src/lib/membership-fee/monthlyFeeSummaryLoader.ts src/lib/membership-fee/feeStatusExport.ts "src/pages/api/clubs/[id]/membership-fee/export.ts" src/__tests__/api/clubs/membership-fee/export.test.ts
  git commit -m "feat(membership-fee): 회비 엑셀 내보내기에 월별 회비 요약 연결"
  ```

### Task 5: 문서와 운영 데이터 확인

**Files:**
- Create: `docs/회비 정산/회원별 납부 현황/기능/월별-회비-시트.md`
- Modify: `docs/회비 정산/회원별 납부 현황/회원별-납부현황-컨텍스트.md`, `docs/회비 정산/회원별 납부 현황/README.md`, `docs/회비 정산/회원별 납부 현황/기능/납부현황-내보내기.md` (변경 이력 한 줄)

- [ ] **Step 1: 운영 데이터로 숫자를 맞춰 본다 (읽기 전용, 컨트롤러가 한다)**

  - 이 단계의 스크립트는 저장소 밖의 세션 임시 폴더(scratchpad)에 둔다. `loadFeeStatusExport`와 `loadMonthlyFeeSummary`로 2026년 클럽 1의 요약을 만들어 출력한다.
  - Run: `TZ=UTC NODE_PATH=$PWD/node_modules DOTENV_CONFIG_PATH=<.env가 있는 경로> npx tsx -r dotenv/config <스크립트> 2026`
  - Expected: 결산용 1월·9월의 네 칸, 그리고 걷힘 확인용 1월·9월의 받아야 할 돈이 분석 스크립트 `monthlyDeposits.ts`의 같은 달 값과 같다. 숫자는 사용자에게만 보이고 저장소에는 남기지 않는다.
  - 같은 스크립트로 엑셀 파일을 만들어 scratchpad에 저장한다. 두 시트를 열어 모양을 확인한다.

- [ ] **Step 2: 기능 문서를 쓰고 링크를 더한다**

  - 문서는 배경 → 도입한 개선 → 설계 의사결정 → 백엔드 처리 → 검증 → 변경 이력 순서로 쓴다. 설계 문서로 가는 링크를 단다.
  - 검증 절에는 Step 1의 결과를 금액 없이 적는다. 예: "1월·9월 결산용 네 칸과 받아야 할 돈이 분석 스크립트와 같았다".
  - 컨텍스트 문서와 README에 새 문서로 가는 링크를 더한다. `납부현황-내보내기.md` §7 변경 이력에 "2026-12-29 두 번째 시트 「월별 회비」 추가 → [월별 회비 시트](./월별-회비-시트.md)"를 더한다.

- [ ] **Step 3: 전체 확인**

  Run: `npx jest` → 모든 테스트 PASS
  Run: `npx tsc --noEmit -p .` → 오류 없음
  Run: `npx eslint --no-eslintrc -c .eslintrc.js <바꾼 ts 파일>` → 오류 없음

- [ ] **Step 4: 커밋**

  ```bash
  git add "docs/회비 정산/회원별 납부 현황"
  git commit -m "docs(membership-fee): 월별 회비 시트 기능 문서 추가"
  ```
