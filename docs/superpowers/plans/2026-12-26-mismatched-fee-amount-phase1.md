# 안 맞는 금액 처리 1차 (부족 표시와 부족분 채우기) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 한 달 회비를 나눠 낸 돈(20,000원 + 5,000원)을 그 달 한 칸에 모으고, 덜 낸 달을 회비 현황·내 회비·내보내기에 "부족 N원"으로 보인다.

**Architecture:** 칸마다 "내야 할 금액"을 정하는 함수(`monthExpectation`) 하나를 두고, 칸 판정·내 회비 안내·확정 한도·부족분 채우기 추천이 모두 이 함수를 쓴다. 칸 상태에 `PARTIAL`을 더하고, 확정은 고른 달을 앞에서부터 한도까지 채우는 배분(`fillInOrder`)으로 바꾼다. DB 구조는 바꾸지 않는다.

**Tech Stack:** Next.js Pages Router, Prisma, Jest(`npx jest`), React + 디자인 시스템 토큰, lucide-react.

**Spec:** `docs/superpowers/specs/2026-12-26-mismatched-fee-amount-design.md` (2026-12-26 승인). 이 계획은 1차(5.1~5.5, 6, 7, 8절의 1차 부분)만 다룬다. 2차(5.6~5.8)는 1차가 머지된 뒤 따로 계획한다.

## Global Constraints

- `.env`의 `DATABASE_URL`은 프로덕션 DB다. 1차는 스키마를 바꾸지 않는다. DB 상태를 바꾸는 명령은 실행 전에 사용자 확인을 받는다. `prisma migrate dev`는 쓰지 않는다.
- 색·크기는 토큰만 쓴다. 상태 색은 `src/constants/statusTone.ts`에서만 정한다. 아이콘은 lucide-react, 이모지 금지. 원시 `<input>`·`<select>`, `confirm()`·`alert()` 금지.
- 화면을 바꾸면 `/dev/screen-preview`·`/dev/admin-preview`에 가짜 데이터로 올려 390·1280 × 라이트·다크로 본다.
- 사용자가 보는 새 문구는 모두 마지막 보고에 목록으로 적는다(Task 11).
- 테스트 파일은 `src/pages/` 안에 두지 않는다. 도메인 테스트는 `src/lib/membership-fee/*.test.ts`, API 테스트는 `src/__tests__/api/clubs/membership-fee/*.test.ts`(가짜 DB `fakeFeeDb.ts`).
- 공개 저장소다. 커밋·테스트·문서에 회원 실명과 납부 상태를 쓰지 않는다. 테스트 이름은 가나다·김가온·이나래.
- 커밋 메시지에 `Co-Authored-By` 트레일러를 넣지 않는다. 형식은 `feat(membership-fee): …`·`fix(membership-fee): …`·`docs(membership-fee): …`.
- 워크트리에서 lint는 `npx eslint --no-eslintrc -c .eslintrc.js --fix <파일...>`로 돌린다(`npm run lint`는 워크트리에서 돌지 않는다).
- 타입 검사는 `npx tsc --noEmit -p .`로 한다.
- 금액 비교 규칙(스펙 5.1): 완납 기준은 `due`, 같은 달에 더 받을 수 있는 한도는 `cap`(일반 월 단가). 연납(`period = 'ANNUAL'`) 납부가 있는 달은 비교하지 않는다. 칸 단위 "초과" 상태는 두지 않는다.

## Review Focus

- **같은 회원의 20,000원과 5,000원을 한 번의 일괄 확정에 함께 담은 경우.**
  - 뒤 건이 앞 건이 방금 넣은 금액을 보고 판정해야 한다. 둘 다 빈 달이면 둘 다 "입금 부족"으로 실패하고 아무것도 남지 않아야 한다(Task 9 테스트).
- **연납으로 확정된 달에 모자란 금액을 더 넣으려는 경우.**
  - 연납 달은 채울 자리가 없어 400으로 거절한다(Task 8 테스트).
- **1월에 낸 12월 회비처럼 거래일의 해와 칸의 해가 다른 경우.**
  - 한도와 내야 할 금액은 칸의 해 단가로 정한다(Task 8 테스트).
- **부부 두 명이 함께 덜 낸 입금(40,000원).**
  - 두 사람 칸이 각각 "부족 2,500원"이 된다(Task 3 테스트).
- **확정을 취소한 뒤.**
  - 칸이 다시 계산되어 부족이 미납으로, 완납이 부족으로 돌아온다(Task 3 테스트).

## File Structure

| 파일 | 책임 | 작업 |
| --- | --- | --- |
| `src/lib/membership-fee/feeRates.ts` | 연도 단가 조회(`ratesForYear`) | 새로 (confirmPlanner에서 옮기고 다시 내보냄) |
| `src/lib/membership-fee/expectedAmount.ts` | 칸의 내야 할 금액과 한도 | 새로 |
| `src/lib/membership-fee/feeAllocation.ts` | 고른 달을 앞에서부터 한도까지 채우는 배분 | 새로 |
| `src/lib/membership-fee/shortfallFill.ts` | 회원의 부족한 달 찾기와 채우기 계획 | 새로 |
| `src/lib/membership-fee/memberYearStatus.ts` | 칸 상태 `PARTIAL`, `shortfalls` | 수정 |
| `src/lib/membership-fee/memberYearStatusLoader.ts` | 칸 판정에 쓸 금액·연납·내야 할 금액을 싣기 | 수정 |
| `src/lib/membership-fee/confirmPlanner.ts` | 계획에 부족분 채우기·`amounts`·`notices`, `applyPlan`의 `amounts`·`topUpLimits` | 수정 |
| `src/lib/membership-fee/feeAmountResolver.ts` | 부부 회원 한 명이 부부 몫을 낸 입금 | 수정 |
| `src/lib/membership-fee/memberFeeHistory.ts`, `manualPayment.ts` | 내 회비 요약·직접 추가 | 수정 |
| `src/lib/membership-fee/feeStatusSheet.ts`, `exportWorkbook.ts`, `feeStatusImage.ts` | 내보내기 색·범례·부족 금액 글자 | 수정 |
| `src/pages/api/clubs/[id]/membership-fee/records/[recordId]/confirm.ts`, `records/bulk-confirm.ts` | 확정 | 수정 |
| `src/pages/api/clubs/[id]/membership-fee/unpaid.ts`, `members/[userId]/fee-history.ts`, `manual-payments/index.ts`, `manual-payments/suggest.ts` | 조회·직접 추가 | 수정 |
| `src/components/organisms/membership-fee/PaymentDashboardTable.tsx`, `PaymentRecordSheet.tsx`, `memberFeeHistoryDisplay.ts`, `MemberFeeHistoryView.tsx`, `previewFeeHistory.ts`, `src/pages/dev/admin-preview.tsx`, `src/pages/clubs/[id]/membership-fee/report.tsx` | 화면 | 수정 |
| `src/lib/membership-fee/processView.ts`, `src/components/molecules/membership-fee/PaymentRecordFilters.tsx` | 입금 내역의 "초과 남은 건만" 필터 | 수정 |
| `src/scripts/listShortfallCells.ts` | 출시 전 점검 목록 (읽기 전용) | 새로 |

---

### Task 1: 단가 조회 분리와 내야 할 금액 함수

**Files:**
- Create: `src/lib/membership-fee/feeRates.ts`, `src/lib/membership-fee/expectedAmount.ts`
- Modify: `src/lib/membership-fee/confirmPlanner.ts` (`ratesForYear` 본문을 옮기고 `export { ratesForYear } from './feeRates'`로 다시 내보낸다. 다른 파일의 import는 그대로 둔다)
- Test: `src/lib/membership-fee/expectedAmount.test.ts`

**Interfaces:**
- Produces:
  - `ratesForYear(ctx: { ratesByYear: Map<number, FeeRateSettings> }, year: number): { rates: FeeRateSettings; fallbackYear: number | null } | null` (지금과 같은 동작)
  - `interface ExpectationContext { ratesByYear: Map<number, FeeRateSettings>; coupleHistories: CoupleHistoryRow[]; memberStartAtMap: Map<number, Date | null>; memberLeftAtMap: Map<number, Date | null>; leaveMap: Map<number, LeavePeriod[]>; exemptionsByMember: Map<number, ExemptionPeriod[]> }` (`PlannerContext`가 그대로 들어맞는다)
  - `interface MonthExpectation { due: number; cap: number; isCoupleShare: boolean }`
  - `monthExpectation(ctx: ExpectationContext, memberId: number, ym: { year: number; month: number }): MonthExpectation | null`

- [ ] **Step 1: 실패하는 테스트를 쓴다**

단가 `{ regularMonthly: 25000, coupleMonthly: 45000, regularAnnual: 275000, coupleAnnual: 495000, joiningFeeAmounts: [100000] }`, 회원 1(가나다)·2(김가온), 부부 이력 1↔2(2025-01-01부터), 모두 2025-01부터 의무.

```ts
it('일반 회원은 일반 월 단가를 내야 하고 한도도 같다', () => {
  expect(monthExpectation(ctx({ couple: false }), 1, { year: 2026, month: 6 }))
    .toEqual({ due: 25000, cap: 25000, isCoupleShare: false });
});
it('부부이고 배우자도 그 달 의무면 부부 월 단가의 절반을 내야 하고, 한도는 일반 단가다', () => {
  expect(monthExpectation(ctx(), 1, { year: 2026, month: 6 }))
    .toEqual({ due: 22500, cap: 25000, isCoupleShare: true });
});
it('배우자가 그 달 휴회면 일반 단가다', ...);        // 2의 휴회 2026-06~06 → 6월 25000/false, 7월 22500/true
it('배우자가 그 달 면제면 일반 단가다', ...);        // 2의 면제 2026년 6~12월 → 6월 25000/false
it('배우자가 탈퇴한 뒤의 달은 일반 단가다', ...);    // 2의 leftAt 2026-05-31 → 6월 25000/false
it('부부 이력이 끝난 뒤의 달은 일반 단가다', ...);   // endedAt 2026-05-31 → 6월 25000/false
it('그 해 단가가 없으면 가장 가까운 앞 해 단가를 쓴다', ...); // ratesByYear에 2025만 → 2026-06 due 25000
it('앞 해에도 단가가 없으면 null이다', ...);          // ratesByYear 비어 있음 → null
it('부부 월 단가가 홀수면 내림한 몫을 내야 한다', ...); // coupleMonthly 45001 → due 22500
```

- [ ] **Step 2: 테스트가 실패하는지 본다**

Run: `npx jest src/lib/membership-fee/expectedAmount.test.ts`
Expected: FAIL (`Cannot find module './expectedAmount'`)

- [ ] **Step 3: 구현한다**

- 배우자: `wasCoupleAt(memberId, yearMonthToStartedAt(year, month), ctx.coupleHistories)`.
- 배우자가 그 달 낸다고 보는 조건은 두 가지다.
  - `isMonthObligated(year, month, 배우자 startAt, 배우자 leaves, 배우자 leftAt)`이 참이어야 한다.
  - `!isMonthExempt(배우자 exemptions, year, month)`이어야 한다.
- 금액
  - 몫(`due`)은 `Math.floor(coupleMonthly / 2)`이다.
  - 한도(`cap`)는 늘 `regularMonthly`다.
- 회원 본인의 의무·면제는 보지 않는다. 부르는 쪽이 의무이고 면제가 아닌 달에만 부른다.

- [ ] **Step 4: 통과를 확인한다**

Run: `npx jest src/lib/membership-fee/expectedAmount.test.ts src/lib/membership-fee/confirmPlanner.test.ts`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add src/lib/membership-fee/feeRates.ts src/lib/membership-fee/expectedAmount.ts src/lib/membership-fee/expectedAmount.test.ts src/lib/membership-fee/confirmPlanner.ts
git commit -m "feat(membership-fee): 칸마다 내야 할 금액과 한도를 정하는 함수"
```

### Task 2: 칸 상태에 부족(PARTIAL) 더하기

**Files:**
- Modify: `src/lib/membership-fee/memberYearStatus.ts`, `src/types/membership-fee.types.ts` (`MemberPaymentStatus`), `src/constants/statusTone.ts`, `src/components/organisms/membership-fee/memberFeeHistoryDisplay.ts`, `src/lib/membership-fee/feeStatusSheet.ts`
- Test: `src/lib/membership-fee/memberYearStatus.test.ts`

**Interfaces:**
- Produces:
  - `CellStatus`에 `'PARTIAL'`
  - `MemberYearInput`에 선택 필드 `monthlyPaidAmounts?: Map<number, number>`(달 → 월납 금액 합, 직접 추가 포함), `annualPaidMonths?: Set<number>`, `dueByMonth?: Map<number, number>`. 없으면 지금처럼 판정한다.
  - `MemberYearStatus.shortfalls: Record<number, number>`(부족한 달 → 남은 금액). `MemberPaymentStatus.shortfalls?: Record<number, number>`.
  - `statusTone.feeMonth.PARTIAL = 'warning'`, `MONTH_STATUS_LABEL.PARTIAL = '부족'`, `CELL_FILL.PARTIAL = 'FFF4B183'`, `FEE_STATUS_LEGEND`의 '미납' 다음에 `{ label: '부족', status: 'PARTIAL' }`.

- [ ] **Step 1: 실패하는 테스트를 쓴다** (기존 `input()` 도우미 사용, 3월부터 의무, 3·4·5월 납부, `dueByMonth`는 3~12월 25000)

```ts
it('내야 할 금액보다 적게 낸 달은 부족이고, 남은 금액을 싣는다', () => {
  const result = status({ monthlyPaidAmounts: amounts({ 3: 25000, 4: 25000, 5: 20000 }), dueByMonth: due25k });
  expect(result.cells[5]).toBe('PARTIAL');
  expect(result.shortfalls).toEqual({ 5: 5000 });
});
it('내야 할 금액 이상이면 완납이다 (더 낸 달도 완납)', ...);   // 5월 39286 → PAID, shortfalls {}
it('연납한 달은 금액과 상관없이 완납이다', ...);              // annualPaidMonths {5}, 5월 월납 0 → PAID
it('부족한 달은 낸 달로 세지 않는다', ...);                   // paidCount 2, payments[5] false
it('내야 할 금액을 모르면 지금처럼 완납이다', ...);            // dueByMonth 없음, 5월 20000 → PAID
```

- [ ] **Step 2: 실패를 확인한다** — Run: `npx jest src/lib/membership-fee/memberYearStatus.test.ts` / Expected: 새 테스트 5개 FAIL

- [ ] **Step 3: 구현한다**

- 납부가 있는 달의 판정 순서
  - `annualPaidMonths`에 있으면 `PAID`다.
  - 아니고 `due != null && (monthlyPaidAmounts.get(month) ?? 0) < due`이면 `PARTIAL`이다. `shortfalls[month] = due − 합`을 싣는다.
  - 그 밖에는 `PAID`다.
- 낸 달 세기
  - `payments[month]`와 `paidCount`는 `PARTIAL`인 달을 낸 달로 세지 않는다.
- 타입 오류 처리
  - `Record<CellStatus, …>` 때문에 깨지는 곳은 `npx tsc --noEmit -p .`로 찾아 위 값으로 채운다.

- [ ] **Step 4: 통과를 확인한다** — Run: `npx jest src/lib/membership-fee && npx tsc --noEmit -p .` / Expected: PASS, 타입 오류 0

- [ ] **Step 5: 커밋** — `git commit -m "feat(membership-fee): 덜 낸 달을 부족 칸으로 판정"`

### Task 3: 회비 현황·월별 리포트에 부족 반영

**Files:**
- Modify: `src/lib/membership-fee/memberYearStatusLoader.ts`, `src/components/organisms/membership-fee/PaymentDashboardTable.tsx`, `src/pages/api/clubs/[id]/membership-fee/unpaid.ts`, `src/hooks/membership-fee/usePaymentDashboard.ts`(응답 타입), `src/pages/clubs/[id]/membership-fee/report.tsx`
- Test: `src/__tests__/api/clubs/membership-fee/dashboard.test.ts`, `src/__tests__/api/clubs/membership-fee/unpaid.test.ts`

**Interfaces:**
- Consumes: `monthExpectation`, `loadPlannerContext`
- Produces:
  - 대시보드 응답의 회원마다 `cells`·`shortfalls`가 실린다.
  - 미납 API의 회원마다 `shortfall: number | null`이 실린다. `null`은 그 달에 낸 돈이 없다는 뜻이다.

- [ ] **Step 1: 실패하는 테스트를 쓴다** (dashboard.test.ts, 회원 1 가나다)

```ts
it('덜 낸 달은 부족 칸이고 남은 금액이 실리며, 월별 납부 인원에서 빠진다', async () => {
  fakeDb.addPayment({ clubMemberId: 1, year: 2026, month: 5, amount: 20000 });
  const member = (await getDashboard()).members.find((m) => m.id === 1)!;
  expect(member.cells[5]).toBe('PARTIAL');
  expect(member.shortfalls).toEqual({ 5: 5000 });
  expect(member.payments[5]).toBe(false);
});
it('부부가 함께 덜 낸 입금은 두 사람 칸이 각각 부족이다', ...);    // 부부 1↔2, 5월 각 20000 → 둘 다 shortfalls {5: 2500}
it('배우자가 휴회인 달은 일반 단가와 비교한다', ...);               // 2가 5월 휴회, 1의 5월 22500 → shortfalls {5: 2500}
it('확정을 취소하면 칸이 다시 계산된다', ...);                       // 5월 20000+5000 → PAID, 5000건 확정 취소 → PARTIAL
```

unpaid.test.ts: `it('덜 낸 회원은 남은 금액과 함께 미납 목록에 나온다')` → 5월 20000인 회원 1의 `shortfall`은 5000이다. 안 낸 회원은 `shortfall: null`이다.

- [ ] **Step 2: 실패를 확인한다** — Run: `npx jest src/__tests__/api/clubs/membership-fee/dashboard.test.ts src/__tests__/api/clubs/membership-fee/unpaid.test.ts` / Expected: 새 테스트 FAIL

- [ ] **Step 3: 로더와 미납 API를 고친다**

- 로더
  - 납부를 읽을 때 `period`를 함께 고르고, `monthlyPaidAmounts`·`annualPaidMonths`를 채운다.
  - `loadPlannerContext(prisma, clubId)`로 `ExpectationContext`를 얻는다.
  - 회원마다 1~12월의 `monthExpectation(...)?.due`를 `dueByMonth`에 넣는다.
- 미납 API
  - 그 달 월납 합이 `due`보다 적은 회원도 목록에 넣는다. 연납 달은 넣지 않는다.

- [ ] **Step 4: 화면을 고친다**

- 회비 현황 표(`PaymentDashboardTable`)
  - 칸에 `member.shortfalls?.[month]`가 있으면 미납 X를 그리기 전에 lucide `CircleAlert`(`text-warning`)를 그린다.
  - 그 아이콘의 `title`과 `aria-label`은 `부족 ${금액}원`이다.
  - 표 위 범례에 같은 아이콘과 "부족"을 더한다.
- 월별 리포트(`report.tsx`)
  - 미납 회원 이름 옆에 `부족 N원`을 `text-warning`으로 붙인다.

- [ ] **Step 5: 통과를 확인한다** — Run: `npx jest src/__tests__/api/clubs/membership-fee` / Expected: PASS

- [ ] **Step 6: 커밋** — `git commit -m "feat(membership-fee): 회비 현황과 월별 리포트에 부족 칸 표시"`

### Task 3b: 넘친 돈 표시

**Files:**
- Modify: `src/lib/membership-fee/memberYearStatus.ts`, `src/lib/membership-fee/memberYearStatusLoader.ts`, `src/components/organisms/membership-fee/PaymentDashboardTable.tsx`, `src/lib/membership-fee/processView.ts`, `src/components/molecules/membership-fee/PaymentRecordFilters.tsx`
- Test: `src/lib/membership-fee/memberYearStatus.test.ts`, `src/__tests__/api/clubs/membership-fee/dashboard.test.ts`, `src/__tests__/pages/clubs/[id]/membership-fee/processView.dom.test.tsx`

**Interfaces:**
- Produces:
  - `MemberYearInput.overpayByMonth?: Map<number, number>`, `MemberYearStatus.overpays: Record<number, number>`(달 → 처리하지 않은 초과 금액), `MemberPaymentStatus.overpays?: Record<number, number>`
  - `PaymentRecordFilterValues.overpayOnly: boolean`(기본 `false`). 참이면 `status === 'CONFIRMED' && nonFeeKind === 'OVERPAY' && nonFeeAmount > 0`인 건만 남긴다. 걸러진 조건 문구는 `'초과 남은 건만'`이다.

**규칙**

- 확정된 입금 가운데 `nonFeeKind = 'OVERPAY'`이고 `nonFeeAmount > 0`인 건을 고른다. 그 금액을 이 입금으로 만든 납부 중 가장 늦은 달에 싣는다.
- 여러 명이 매칭된 입금이면 `splitEvenly(nonFeeAmount, 회원 수)`로 나눠 회원마다 싣는다.
- 회비 현황 칸에 `overpays[month]`가 있으면 완납 아이콘 옆에 lucide `CirclePlus`(`text-warning`)를 그린다. 그 아이콘의 `title`과 `aria-label`은 `초과 ${금액}원`이다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```ts
// memberYearStatus.test.ts
it('처리하지 않은 초과 금액을 그 달에 싣는다', ...);              // overpayByMonth {5: 5000} → overpays {5: 5000}, cells[5] 'PAID'
// dashboard.test.ts
it('처리하지 않은 초과는 그 입금이 들어간 마지막 달에 실린다', ...); // 50000 입금을 5·6월로 확정(초과 0) / 30000 입금을 5월로 확정 → overpays {5: 5000}
// processView.dom.test.tsx — applyFilters
it('초과가 남은 확정 건만 거른다', ...);                           // overpayOnly true → OVERPAY 5000 확정 건만 남음, 가입비를 뗀 건은 빠짐
```

- [ ] **Step 2: 실패를 확인한다** — Run: `npx jest src/lib/membership-fee/memberYearStatus.test.ts src/__tests__/api/clubs/membership-fee/dashboard.test.ts "src/__tests__/pages/clubs/\[id\]/membership-fee/processView.dom.test.tsx"` / Expected: 새 테스트 FAIL

- [ ] **Step 3: 구현한다** — 로더에서 `paymentRecord`를 `{ clubId, status: 'CONFIRMED', nonFeeKind: 'OVERPAY', nonFeeAmount: { gt: 0 } }`로 읽고, 납부의 `paymentRecordId`로 짝짓는다. 필터 화면에는 "검토 필요만" 옆에 같은 `Checkbox` 부품으로 "초과 남은 건만"을 더한다.

- [ ] **Step 4: 통과를 확인한다** — 같은 명령 / Expected: PASS

- [ ] **Step 5: 커밋** — `git commit -m "feat(membership-fee): 처리하지 않은 초과 입금을 표와 입금 내역 필터에 표시"`

### Task 4: 내 회비 안내와 직접 추가

**Files:**
- Modify: `src/lib/membership-fee/memberFeeHistory.ts`, `src/lib/membership-fee/manualPayment.ts`, `src/pages/api/clubs/[id]/members/[userId]/fee-history.ts`, `src/pages/api/clubs/[id]/members/[userId]/manual-payments/index.ts`, `src/pages/api/clubs/[id]/members/[userId]/manual-payments/suggest.ts`, `src/types/membership-fee.types.ts` (`FeeHistoryMonth`), `src/components/organisms/membership-fee/memberFeeHistoryDisplay.ts`, `MemberFeeHistoryView.tsx`
- Test: `src/lib/membership-fee/memberFeeHistory.test.ts`, `src/lib/membership-fee/manualPayment.test.ts`, `src/__tests__/api/clubs/membership-fee/feeHistory.test.ts`, `src/__tests__/api/clubs/membership-fee/manualPayments.test.ts`

**Interfaces:**
- Consumes: `monthExpectation`, `MemberYearStatus.shortfalls`
- Produces:
  - `buildFeeSummary(status: Pick<MemberYearStatus, 'cells' | 'obligationMonths' | 'exemptMonths' | 'shortfalls'>, expectationOf: (month: number) => MonthExpectation | null): FeeHistorySummary`
    - `unpaidCount`는 `UNPAID`와 `PARTIAL` 달을 함께 센다.
    - `unpaidAmount`는 미납 달의 `due`와 부족한 달의 남은 금액을 더한 값이다. 단가가 없으면 `null`이다.
    - `monthlyFee`는 `due`와 `isCoupleShare`로 묶는다.
  - `FeeHistoryMonth.shortfall: number | null`. `FeeHistoryMonth.isCouple`은 그 달 `isCoupleShare`다.
  - `manualPaymentBlockReason(target, year, month, fill?: { amount: number; cap: number | null })`
    - 납부가 있는 달이라도 `fill`이 있고 `합 + amount ≤ cap`이면 막지 않는다.
    - 넘으면 `` `이 달에 더 넣을 수 있는 금액은 ${won(cap − 합)}입니다` ``로 막는다.
    - `fill`이 없거나 `cap`이 `null`이면 지금 문구 `'이미 납부가 있는 달입니다'`로 막는다.
    - `ManualPaymentTarget.paidMonths`의 원소는 `{ year, month, amount }`다.
  - 직접 추가 추천(`suggest.ts`)의 `amount`
    - 부족한 달이면 남은 금액이다.
    - 아니면 `due`다. 단가가 없으면 `null`이다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```ts
// memberFeeHistory.test.ts
it('부족한 달은 미납 요약에 들어가고 남은 금액만 더한다', ...);        // 5월 PARTIAL 5000, 6월 UNPAID due 25000 → unpaidCount 2, unpaidAmount 30000
it('배우자가 휴회인 달의 월 회비는 일반 단가다', ...);                 // expectationOf: 6월 {25000,25000,false}, 그 밖 {22500,25000,true} → monthlyFee 구간 셋
// feeHistory.test.ts (내 회비 API)
it('배우자가 휴회인 달은 월 회비 25,000원으로 안내한다', ...);         // summary.monthlyFee에 { fromMonth: 6, toMonth: 6, amount: 25000, isCouple: false }
// manualPayment.test.ts
it('부족한 달에는 한도까지 직접 추가할 수 있다', ...);                  // 5월 20000, fill {amount: 5000, cap: 25000} → null
it('한도를 넘으면 더 넣을 수 있는 금액을 알린다', ...);                 // fill {amount: 10000, cap: 25000} → '이 달에 더 넣을 수 있는 금액은 5,000원입니다'
// manualPayments.test.ts
it('부족한 달에 남은 금액을 직접 추가하면 완납이 된다', ...);           // POST 5000 → 201, 5월 납부 [20000, 5000]
it('직접 추가 추천 금액은 부족한 달의 남은 금액이다', ...);             // GET suggest 5월 → amount 5000
```

- [ ] **Step 2: 실패를 확인한다**

Run: `npx jest src/lib/membership-fee/memberFeeHistory.test.ts src/lib/membership-fee/manualPayment.test.ts src/__tests__/api/clubs/membership-fee/feeHistory.test.ts src/__tests__/api/clubs/membership-fee/manualPayments.test.ts`
Expected: 새 테스트 FAIL

- [ ] **Step 3: 구현한다**

- `fee-history.ts`와 `suggest.ts`
  - `loadPlannerContext`로 `monthExpectation`을 부른다. `isCoupleAt`·`suggestedManualAmount`를 부르던 곳을 바꾼다.
  - `suggestedManualAmount`는 부르는 곳이 없어지면 지운다.
- `manual-payments/index.ts`
  - 트랜잭션 안에서 `monthExpectation`의 `cap`을 넣어 `manualPaymentBlockReason`을 부른다.
- 내 회비 화면(`MemberFeeHistoryView`)
  - 부족한 달에 `부족 N원`을 `StatusChip domain="feeMonth" status="PARTIAL"` 옆에 적는다.

- [ ] **Step 4: 통과를 확인한다** — 같은 명령 / Expected: PASS

- [ ] **Step 5: 커밋** — `git commit -m "fix(membership-fee): 내 회비가 배우자 휴회 달을 일반 단가로 안내하고 부족분 직접 추가 허용"`

### Task 5: 엑셀·이미지 내보내기에 부족 표시

**Files:**
- Modify: `src/lib/membership-fee/feeStatusSheet.ts` (`FeeStatusSheetRow`), `src/lib/membership-fee/exportWorkbook.ts`, `src/lib/membership-fee/feeStatusImage.ts`
- Test: `src/lib/membership-fee/feeStatusSheet.test.ts`, `src/lib/membership-fee/exportWorkbook.test.ts`, `src/lib/membership-fee/feeStatusImage.test.ts`

**Interfaces:**
- Produces: `FeeStatusSheetRow.shortfalls: (number | null)[]` (`cells`와 같은 길이 12, 부족한 달만 숫자)

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```ts
it('부족한 달은 부족 색으로 칠하고 남은 금액을 적는다', ...);   // exportWorkbook: 5월 칸 fill FFF4B183, 값 '-5,000'
it('범례에 부족이 미납 다음에 있다', ...);                      // FEE_STATUS_LEGEND 라벨 순서 ['완납','미납','부족','면제','병가','해당없음']
it('이미지에도 부족 칸에 남은 금액을 적는다', ...);             // feeStatusImage: 5월 칸 fillText('-5,000')
```

- [ ] **Step 2: 실패를 확인한다** — Run: `npx jest src/lib/membership-fee/feeStatus src/lib/membership-fee/exportWorkbook` / Expected: FAIL

- [ ] **Step 3: 구현한다**

- 부족한 칸에는 `-${남은 금액.toLocaleString('ko-KR')}`를 글자로 넣는다. 글자는 `INK` 색으로 쓴다.

- [ ] **Step 4: 통과를 확인한다** — 같은 명령 + `npx jest src/__tests__/api/clubs/membership-fee/export` / Expected: PASS

- [ ] **Step 5: 커밋** — `git commit -m "feat(membership-fee): 납부현황 내보내기에 부족 칸과 범례"`

### Task 6: 부부 회원 한 명이 부부 몫을 낸 입금

**Files:**
- Modify: `src/lib/membership-fee/feeAmountResolver.ts`
- Test: `src/lib/membership-fee/feeAmountResolver.test.ts`

**Interfaces:**
- Produces: `resolveFeeAmount`
  - 한 명만 매칭됐고 그 회원이 거래일에 부부이며, 배우자가 거래일에 의무인 경우를 다룬다.
  - 이때 `feeAmount === Math.floor(coupleMonthly / 2)`이면 `{ perMemberPerMonth: [그 몫], totalPerMonth: 그 몫, monthCount: 1, shortfall: false, overpay: 0, isCoupleRate: false }`다.
  - 한 달 몫만 인정한다. 45,000원은 부부가 함께 낸 금액과 같아서 지금 규칙(일반 단가로 1개월 + 초과)을 그대로 둔다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```ts
it('부부 회원 한 명이 부부 몫(22,500원)을 내면 한 달 완납으로 본다', ...);   // monthCount 1, shortfall false, perMemberPerMonth [22500]
it('배우자가 거래일에 휴회면 부부 몫은 부족이다', ...);                     // shortfall true, totalPerMonth 25000
it('부부 회원 한 명의 45,000원은 지금처럼 1개월과 초과 20,000원이다', ...);
```

- [ ] **Step 2: 실패를 확인한다** — Run: `npx jest src/lib/membership-fee/feeAmountResolver.test.ts` / Expected: 첫 테스트 FAIL

- [ ] **Step 3: 구현한다** — 배우자 의무 판정은 이 파일의 `isObligated`와 같은 방식(`isMonthObligated`, 거래월)으로 한다.

- [ ] **Step 4: 통과를 확인한다** — Run: `npx jest src/lib/membership-fee` / Expected: PASS

- [ ] **Step 5: 커밋** — `git commit -m "fix(membership-fee): 부부 회원 한 명이 낸 부부 몫을 부족으로 보지 않음"`

### Task 7: 부족분 채우기 계획

**Files:**
- Create: `src/lib/membership-fee/shortfallFill.ts`
- Modify: `src/lib/membership-fee/confirmPlanner.ts` (`PaidMonth.period`, `loadPlannerContext`가 `period`를 고름, `RecordPlan`, `planRecord`, `findPartialPaidMonth` 삭제), `src/lib/membership-fee/recordAnnotator.ts`, `src/types/membership-fee.types.ts` (`PaymentRecord.notices`)
- Test: `src/lib/membership-fee/shortfallFill.test.ts`, `src/lib/membership-fee/confirmPlanner.test.ts`

**Interfaces:**
- Consumes: `monthExpectation`, `ExpectationContext`
- Produces:
  - `PaidMonth.period?: FeePeriod`
  - `shortfallMonths(ctx: ExpectationContext & { paidByMember: Map<number, PaidMonth[]> }, memberId: number): { ym: YM; remaining: number; cap: number }[]`
    - 월납 합이 `due`보다 적은 달을 이른 달부터 돌려준다.
    - 연납이 있는 달, 의무가 없는 달, 면제인 달은 뺀다.
  - `RecordPlan.amounts: number[] | null`. 회원·달 순서(회원 우선, 달은 이른 순)의 칸별 금액이다. `null`이면 지금 규칙대로 정한다.
  - `RecordPlan.notices: string[]`. 검토로 만들지 않는 안내다.
  - `RecordPlan.partialPaidMonth`는 채우는 부족한 달이다. 이름과 응답 필드는 그대로 둔다.
  - `RecordPlan.partialRemaining: number | null`. 채우는 부족한 달의 남은 금액(`S.remaining`)이고, 채우지 않으면 `null`이다.
  - `RecordAnnotation`과 조회 응답 `PaymentRecord`에 `notices?: string[]`, `partialRemaining?: number | null`을 싣는다.

**판정 규칙** (회원 1명이고 월 힌트가 없을 때만; `fee` = 회비 금액, 가장 이른 부족한 달 `S`, 거래일 해의 일반 월 단가 `rate`)

| 조건 | selections | amounts | 검토 사유 | 안내 |
| --- | --- | --- | --- | --- |
| `fee === S.remaining` | `[S]` | `[fee]` | 없음 | 없음 |
| `fee < S.remaining` | `[S]` | `[fee]` | `` `${S}월 부족분 일부 채움 (남은 ${won(S.remaining − fee)})` `` | 없음 |
| `fee === S.remaining + rate × k`, `k ≥ 1` | `[S, 그다음 빈 의무월 k개]` | `[S.remaining, rate × k개]` | 없음 | 없음 |
| 그 밖 | 지금 규칙(`assignMonths`) | `null` | 지금 규칙 | `` `${S.year}년 ${S.month}월 부족 ${won(S.remaining)}이 남아 있음` `` |

- 첫 세 줄의 경우에는 지금 붙는 "입금 부족 (…)"·"초과 입금 …" 사유를 붙이지 않는다.
- "그다음 빈 의무월"은 `S` 다음 달부터 의무이고 납부가 없는 달이다. 모자라면 지금처럼 `배정할 의무월이 N개월 모자람`을 단다.

- [ ] **Step 1: 실패하는 테스트를 쓴다** (confirmPlanner.test.ts, 회원 1 2026-05에 월납 20000)

```ts
it('덜 낸 달의 남은 금액과 같은 입금은 그 달을 채우고 검토가 필요 없다', () => {
  const plan = planRecord(ctx, deposit({ amount: 5000 }));
  expect(plan.selections).toEqual([{ year: 2026, month: 5 }]);
  expect(plan.amounts).toEqual([5000]);
  expect(plan.needsReview).toBe(false);
  expect(plan.partialPaidMonth).toEqual({ year: 2026, month: 5 });
});
it('남은 금액보다 적으면 그 달에 넣고 검토 사유를 단다', ...);          // 3000 → amounts [3000], reasons ['2026년 5월 부족분 일부 채움 (남은 2,000원)']
it('남은 금액 + 단가 × k와 같으면 부족한 달과 다음 k개월로 정한다', ...); // 30000 → [5월, 6월], amounts [5000, 25000], needsReview false
it('맞지 않으면 평소대로 정하고 부족 안내만 단다', ...);                // 25000 → selections [6월], amounts null, notices ['2026년 5월 부족 5,000원이 남아 있음'], needsReview false
it('월 힌트가 있으면 부족분 채우기보다 힌트가 먼저다', ...);            // 힌트 2026-07, 5000 → selections [7월], amounts null
it('부족한 달이 여럿이면 가장 이른 달을 채운다', ...);                  // 3월 20000, 5월 20000 → 5000 → [3월]
it('연납 달은 부족한 달로 보지 않는다', ...);                           // 5월 ANNUAL 22916 → 5000 → 지금 규칙(입금 부족)
```

shortfallFill.test.ts에는 `shortfallMonths`의 정렬, 연납 제외, 면제 제외, 의무 아닌 달 제외를 하나씩 테스트한다.

- [ ] **Step 2: 실패를 확인한다** — Run: `npx jest src/lib/membership-fee/shortfallFill.test.ts src/lib/membership-fee/confirmPlanner.test.ts` / Expected: FAIL

- [ ] **Step 3: 구현한다**

- 계획
  - `planRecord`에서 `resolve`와 `assignMonths` 다음에 위 표를 적용한다.
  - 표의 "그 밖" 줄은 지금 결과에 `notices`만 더한다.
- 조회 응답(`recordAnnotator`)
  - `notices`를 싣는다.
  - 같은 회원의 다음 건이 방금 넣은 금액을 보도록 `planning.paidByMember`에 더하는 원소에 금액을 넣는다. 금액은 `amounts`의 그 칸 금액이고, 없으면 `resolve.perMemberPerMonth`다.

- [ ] **Step 4: 통과를 확인한다** — Run: `npx jest src/lib/membership-fee src/__tests__/api/clubs/membership-fee/upload.test.ts` / Expected: PASS

- [ ] **Step 5: 커밋** — `git commit -m "feat(membership-fee): 덜 낸 달을 채우는 입금을 그 달로 추천"`

### Task 8: 채우기 배분과 단건 확정

**Files:**
- Create: `src/lib/membership-fee/feeAllocation.ts`
- Modify: `src/lib/membership-fee/confirmPlanner.ts` (`applyPlan`), `src/pages/api/clubs/[id]/membership-fee/records/[recordId]/confirm.ts`
- Test: `src/lib/membership-fee/feeAllocation.test.ts`, `src/__tests__/api/clubs/membership-fee/confirm.test.ts`

**Interfaces:**
- Consumes: `monthExpectation`, `ratesForYear`
- Produces:
  - `fillInOrder(shares: number[], slots: { memberIndex: number; room: number }[]): { amounts: number[]; leftover: number }`
    - 회원마다 자기 몫을 자기 칸에 앞에서부터 `room`까지 넣는다.
    - `amounts`는 `slots`와 같은 순서다. `leftover`는 남은 몫의 합이다.
  - `applyPlan` params에 선택 필드 둘을 더한다. 기존 `distributeAmount`·`allowTopUp`은 그대로 둔다.
    - `amounts?: number[]`: 있으면 칸마다 이 금액을 쓴다.
    - `topUpLimits?: number[]`: 회원별 같은 달 한도다. 없으면 `resolve.perMemberPerMonth`다.
    - 칸 금액이 0이면 그 칸은 만들지 않는다.

**단건 확정 규칙** (`confirm.ts`, 연납이 아닌 월납일 때. 연납 12개월·연납을 다른 달 수로 나누는 지금 규칙은 그대로)

- 칸(회원 i, 고른 달 m)의 `room = 한도 − 그 달 월납 합`이다.
  - 부부 입금(`isCoupleRate`)이면 한도는 `resolve.perMemberPerMonth[i]`다.
  - 그 밖이면 칸의 해의 `regularMonthly`다(`ratesForYear(ctx, m.year)`).
- 그 달에 연납 납부가 있거나 `room ≤ 0`인 칸이 있으면 400 `이미 납부된 월이 있습니다: …`다. 지금 문구와 같다.
  - 지금의 "한 달만 골랐을 때만 채우기" 제한은 없앤다.
- 금액은 `fillInOrder(splitEvenly(feeAmount, n), slots)`로 나눈다.
  - 금액이 0인 칸이 있으면 400 `` `고른 달이 많습니다: ${year}년 ${month}월에 넣을 금액이 없습니다` ``다.
  - `leftover > 0`이고 `record.nonFeeAmount === 0`이면 지금처럼 `nonFeeAmount: leftover, nonFeeKind: 'OVERPAY'`로 남긴다.
- `applyPlan`에는 `amounts`, `allowTopUp: true`, `topUpLimits`(회원별 한도)를 넘긴다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```ts
// feeAllocation.test.ts
it('앞 칸을 자리만큼 채우고 남은 몫을 다음 칸에 넣는다', () => {
  expect(fillInOrder([20000], [{ memberIndex: 0, room: 5000 }, { memberIndex: 0, room: 25000 }]))
    .toEqual({ amounts: [5000, 15000], leftover: 0 });
});
it('칸을 다 채우고 남은 몫은 leftover다', ...);           // [20000], room [5000] → { amounts: [5000], leftover: 15000 }
it('회원마다 자기 몫으로 자기 칸을 채운다', ...);          // [22500, 22500], rooms 22500 둘 → amounts [22500, 22500]
// confirm.test.ts — '부족분 충당' describe에 더한다 (5월 20000이 있는 상태)
it('덜 낸 달과 다음 달을 함께 고르면 앞 달을 채우고 나머지를 다음 달에 넣는다', ...); // 30000, [5, 6] → 5월 [20000, 5000], 6월 25000
it('남은 금액보다 많으면 채우고 남는 금액을 초과로 남긴다', ...);   // 10000, [5] → 200, 5월 [20000, 5000], nonFeeAmount 5000 OVERPAY
it('고른 달에 넣을 금액이 없으면 거절한다', ...);                    // 5000, [5, 6] → 400 '고른 달이 많습니다: 2026년 6월에 넣을 금액이 없습니다'
it('연납 달에는 채워 넣지 않는다', ...);                             // 회원 2 5월 ANNUAL 22916, 5000, [5] → 400 '이미 납부된 월이 있습니다: 2026년 5월'
it('해가 바뀐 뒤 낸 지난해 달은 그 해 단가로 채운다', ...);          // 2025 단가 일반 20000(가짜), 2025-12 15000, 2026-01 거래 5000, [2025-12] → 200, 합 20000
it('부부 회원 한 명이 나눠 낸 돈도 한 달에 모은다', ...);           // 부부 1↔2, 1의 5월 20000, 5000 → 200 (한도 25000)
```

- 기존 테스트도 바꾼다.
  - `'단가를 넘게 되면 이미 납부된 달로 보고 거부한다'`는 위의 `'남은 금액보다 많으면 …'`으로 바꾼다. 스펙 5.3에서 동작이 바뀌었다.

- [ ] **Step 2: 실패를 확인한다** — Run: `npx jest src/lib/membership-fee/feeAllocation.test.ts src/__tests__/api/clubs/membership-fee/confirm.test.ts` / Expected: 새 테스트 FAIL

- [ ] **Step 3: 구현한다** — 위 규칙대로 구현한다. `applyPlan`의 잠금·재확인은 그대로 둔다. 트랜잭션 안에서 다시 읽은 합에 칸 금액을 더해 `topUpLimits[i]`를 넘으면 지금 문구로 던진다.

- [ ] **Step 4: 통과를 확인한다** — Run: `npx jest src/lib/membership-fee src/__tests__/api/clubs/membership-fee` / Expected: PASS

- [ ] **Step 5: 커밋** — `git commit -m "feat(membership-fee): 단건 확정이 고른 달을 앞에서부터 채우도록"`

### Task 9: 일괄 확정이 부족분 채우기를 받기

**Files:**
- Modify: `src/pages/api/clubs/[id]/membership-fee/records/bulk-confirm.ts`
- Test: `src/__tests__/api/clubs/membership-fee/confirm.test.ts`

**Interfaces:**
- Consumes: `RecordPlan.amounts`, `RecordPlan.notices`, `applyPlan`의 `amounts`·`allowTopUp`·`topUpLimits`

**규칙**

- 자동 배정 경로
  - `plan.needsReview`가 거짓이고 `plan.amounts`가 있으면 `applyPlan`에 `amounts`, `allowTopUp: true`, `topUpLimits: [그 회원 한도]`를 넘긴다.
  - `plan.notices`는 실패 사유가 아니다.
- 확정한 뒤 `ctx.paidByMember`에 더하는 원소에 칸별 금액과 `period`를 넣는다.
- 달을 지정한 경로(`userSelected`)는 바꾸지 않는다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```ts
it('덜 낸 달의 남은 금액과 같은 입금을 그 달에 확정한다', ...);               // 5월 20000, 5000 → success, 5월 [20000, 5000]
it('남은 금액 + 단가 × k인 입금을 부족한 달과 다음 달에 확정한다', ...);       // 30000 → 5월 +5000, 6월 25000
it('부족 안내만 붙은 평소 입금은 확정한다', ...);                              // 5월 20000, 25000 → success, 6월 25000
it('같은 요청의 앞 건이 만든 부족을 뒤 건이 채운다', ...);                      // 20000(단건 확정) 뒤 bulk [5000건] → success
it('빈 달에 덜 낸 두 건을 함께 일괄 확정하면 둘 다 실패하고 아무것도 남지 않는다', ...); // 20000·5000 → failed 2건, 5월 납부 없음
```

- [ ] **Step 2: 실패를 확인한다** — Run: `npx jest src/__tests__/api/clubs/membership-fee/confirm.test.ts` / Expected: 새 테스트 FAIL

- [ ] **Step 3: 구현한다**

- [ ] **Step 4: 통과를 확인한다** — 같은 명령 / Expected: PASS

- [ ] **Step 5: 커밋** — `git commit -m "feat(membership-fee): 일괄 확정이 정확한 부족분 채우기를 받도록"`

### Task 10: 확정 화면

**Files:**
- Modify: `src/components/organisms/membership-fee/PaymentRecordSheet.tsx`, `src/pages/dev/admin-preview.tsx`, `src/components/organisms/membership-fee/previewFeeHistory.ts`
- Test: `src/__tests__/components/membership-fee/PaymentRecordSheet.dom.test.tsx` (새로. 이 시트의 dom 테스트는 아직 없다)

**Interfaces:**
- Consumes: `PaymentRecord.suggestedSelections`, `partialPaidMonth`, `partialRemaining`, `notices` (Task 7)

**문구** (그대로 쓴다)

- 기본 선택이 부족분 채우기일 때 납부월 위에 이렇게 적는다.
  - `` `${year}년 ${month}월 부족 ${won(partialRemaining)}을 채웁니다` ``
- `notices`가 있으면 납부월 아래에 `text-caption text-secondary`로 한 줄씩 적는다.
- 고른 달의 한도 합보다 회비 금액이 크면 확정 버튼 위에 이렇게 적는다.
  - `` `초과 ${won(초과)}은 입금 건에 남습니다` ``
  - 초과는 화면에서 셈한다. `회비 금액 − 고른 달 수 × 단가`이고, 부족분 채우기 달은 남은 금액으로 센다.
- 기존 `[YYYY년 M월 부족분 채우기]` 버튼은 기본 선택과 같으면 숨긴다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```ts
it('부족분 채우기 건을 열면 그 달이 골라져 있고 채울 금액을 알린다', ...); // partialPaidMonth 2026-12, partialRemaining 5000 → '2026년 12월 부족 5,000원을 채웁니다', 선택 [2026-12]
it('부족 안내를 납부월 아래에 보인다', ...);                              // notices ['2026년 5월 부족 5,000원이 남아 있음']
it('초과가 생기는 선택이면 확정 전에 알린다', ...);                       // 30000, 선택 [5월] → '초과 5,000원은 입금 건에 남습니다'
```

- [ ] **Step 2: 실패를 확인한다** — Run: `npx jest <위 dom 테스트 파일>` / Expected: FAIL

- [ ] **Step 3: 구현하고 미리보기를 더한다**

- 확정 시트
  - 위 문구대로 고친다.
- 관리 미리보기(`admin-preview`)
  - 부족분 채우기 건, 안내가 붙은 건, 초과 건을 가짜 데이터로 더한다.
  - 회비 현황 표에 부족 칸이 있는 회원 한 명을 더한다.
- 내 회비 미리보기(`previewFeeHistory`)
  - 부족한 달을 하나 더한다.

- [ ] **Step 4: 통과와 화면을 확인한다**

- Run: `npx jest src/__tests__ src/lib/membership-fee && npx jest src/__tests__/guards src/__tests__/styles`
  - Expected: PASS
- `npm run dev`를 띄우고 `/dev/admin-preview`·`/dev/screen-preview`를 390·1280 × 라이트·다크로 본다.
  - 부족 아이콘과 문구가 토큰 색으로 보여야 한다.
  - 미리보기 페이지는 운영 DB를 읽지 않는다. 그래도 다른 페이지로 가지 않는다.

- [ ] **Step 5: 커밋** — `git commit -m "feat(membership-fee): 확정 시트에 부족분 채우기와 초과 안내"`

### Task 11: 기존 기록 점검, 문서, 마지막 확인

**Files:**
- Create: `src/scripts/listShortfallCells.ts`, `docs/회비 정산/회원별 납부 현황/기능/부족-칸-표시.md`, `docs/회비 정산/입금 내역 처리/기능/부족분-채우기.md`
- Modify: `docs/회비 정산/회원별 납부 현황/회원별-납부현황-컨텍스트.md`, `docs/회비 정산/입금 내역 처리/입금내역-처리-컨텍스트.md`, `docs/superpowers/specs/2026-10-10-membership-fee-pipeline-and-export-design.md`(비목표 줄 옆에 "2026-12-26 설계가 맡음" 링크)

**Interfaces:**
- Consumes: `loadMemberYearData`, `buildMemberYearStatus`

- [ ] **Step 1: 점검 스크립트를 쓴다**

- 하는 일
  - 연도를 인자로 받는다.
  - `PARTIAL` 칸을 `회원 id · 이름 · 연-월 · 낸 금액 · 남은 금액`으로 표준 출력에 찍는다.
  - DB를 쓰지 않는다. `new PrismaClient()` 뒤 `$disconnect`한다(스크립트 예외).
  - 파일 첫 주석에 "출력에 실명이 있으니 저장소·대화에 붙이지 않는다"를 적는다.
- 실행: `NODE_PATH=$PWD/node_modules npx tsx -r dotenv/config src/scripts/listShortfallCells.ts 2026`
- 결과 처리
  - 출력은 사용자에게만 보이도록 사용자가 직접 보게 한다.
  - 건수와 금액대만 보고한다.
  - 연납을 월납으로 저장한 22,916·22,917원 칸이 나오면 `period`를 `ANNUAL`로 고치는 SQL을 만들어 **사용자 승인을 받을 때까지 실행하지 않는다**.

- [ ] **Step 2: 문서를 쓴다**

- CLAUDE.md 문서화 정책을 따른다(배경 → 도입한 개선 → 설계 의사결정 → 백엔드/프런트 → UX → 검증 → 변경 이력).
- 화면 컨텍스트 문서에 새 기능 문서로 가는 링크를 단다.

- [ ] **Step 3: 전체를 확인한다**

```bash
npx jest
npx tsc --noEmit -p .
npx eslint --no-eslintrc -c .eslintrc.js --ext .ts,.tsx src
```

Expected: 모든 테스트 PASS, 타입 오류 0, lint 오류 0

- 실명 검사는 컨트롤러가 한다. 푸시 전에 `git log -p origin/main..HEAD`를 DB의 회원명·입금자명 목록(저장소 밖 임시 폴더)으로 훑어 0건인지 본다. 목록과 결과를 저장소에 남기지 않는다.

- [ ] **Step 4: 사용자에게 보고한다**

- 새 문구 목록
  - `부족`, `부족 N원`, `초과 N원`, `초과 남은 건만`, `2026년 5월 부족분 일부 채움 (남은 N원)`, `…부족 N원이 남아 있음`, `…부족 N원을 채웁니다`, `초과 N원은 입금 건에 남습니다`, `고른 달이 많습니다: …`, `이 달에 더 넣을 수 있는 금액은 N원입니다`
- 바뀐 동작
  - 단가를 넘는 채우기가 거절에서 초과로 바뀌었다.
  - 여러 달을 고른 부족 입금은 고르게 나누던 것이 앞 달부터 채우는 것으로 바뀌었다.
- 점검 결과의 건수

- [ ] **Step 5: 커밋**

```bash
git add src/scripts/listShortfallCells.ts "docs/회비 정산" docs/superpowers/specs/2026-10-10-membership-fee-pipeline-and-export-design.md
git commit -m "docs(membership-fee): 부족 칸 표시와 부족분 채우기 기능 문서, 점검 스크립트"
```
