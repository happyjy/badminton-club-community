# 납부월 [+]를 [적용]으로 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 입금 상세 시트의 납부월 고르기에서 연도 옆 [+] 아이콘을 없애고, 월 12칸 바로 아래에 글자 버튼 [적용]을 둔다.

**Architecture:** `PaymentRecordSheet.tsx` 한 파일의 납부월 묶음만 바꾼다. 버튼이 부르는 `handleAddSelection`과 상태(`selections`·`addYear`·`addMonths`)는 그대로 둔다. 문구 세 곳을 [적용]에 맞춘다.

**Tech Stack:** Next.js Pages Router, React, Jest + Testing Library(jsdom), 디자인 시스템 `Button`.

**Spec:** `docs/superpowers/specs/2026-12-30-month-apply-button-design.md`

## Global Constraints

- 버튼: `Button`(`@/components/atoms/buttons/Button`), `type="button"`, `size="sm"`, `variant="secondary"`, 보이는 글자 `적용`, `aria-label="선택한 연도·월 적용"`, `disabled={addMonths.length === 0}`, `onClick={handleAddSelection}`.
- 버튼 자리: `MonthSelector` 바로 뒤. 연도 `Select` 옆에는 버튼을 두지 않는다.
- 안내문: `연도·월을 고른 뒤 [적용]을 누르세요 (여러 연도 가능)`
- 경고: `` `선택한 ${addYear}년 ${addMonths.join(', ')}월을 [적용]한 뒤 확정해주세요.` ``
- [확정] `title`: `선택한 연도·월을 먼저 [적용]해주세요`
- 바꾸지 않는 것: `MonthSelector`, `BulkConfirmSheet`, 「회비가 아닌 금액」의 [적용](이름 `적용`), 같은 연도 월 합치기·여러 연도 담기.
- 색·크기는 토큰만. 원시 `<button>`을 새로 쓰지 않는다. 이모지 아이콘 금지.
- 테스트는 `src/pages/` 밖에 둔다. lint는 `npx eslint --no-eslintrc -c .eslintrc.js <파일>`.
- 커밋 메시지에 `Co-Authored-By` 트레일러를 넣지 않는다.

## Review Focus

1. 월을 여러 개 고르면 경고가 `선택한 2025년 7, 8월을 [적용]한 뒤 확정해주세요.`로 보인다.
2. [적용]을 누르면 경고가 사라지고 [적용]이 다시 잠긴다(고르던 월이 비워진다).
3. 「회비가 아닌 금액」의 [적용]은 이름 `적용` 그대로 하나만 찾힌다. 새 버튼이 같은 이름을 가지면 기존 테스트가 여러 개를 찾아 깨진다.
4. 390 폭에서 [적용]과 안내문이 넘치지 않고 줄을 바꾼다(눈으로 확인).
5. 키보드로 옮겨 다닐 때 [적용]이 월 칸 다음에 온다(DOM 순서 테스트로 확인).

---

### Task 1: 납부월 [적용] 버튼과 문구

**Files:**
- Modify: `src/components/organisms/membership-fee/PaymentRecordSheet.tsx` (연도 줄 :555-575, 안내·경고 :580-587, [확정] `title` :321-325, 쓰지 않게 되는 `Plus` import :3)
- Test: `src/__tests__/components/membership-fee/PaymentRecordsView.dom.test.tsx`
- Create: `docs/회비 정산/입금 내역 처리/기능/납부월-적용-버튼.md`
- Modify: `docs/회비 정산/입금 내역 처리/README.md`, `docs/회비 정산/입금 내역 처리/입금내역-처리-컨텍스트.md`

**Interfaces:**
- Consumes: 없음
- Produces: 없음 (화면 안 변경)

- [ ] **Step 1: 기존 테스트를 새 이름·문구로 바꾸고 새 테스트를 쓴다**

`'선택한 연도·월 추가'`로 찾는 곳(지금 :367, :392, :555, :594)을 모두 `'선택한 연도·월 적용'`으로 바꾼다.

`고른 월을 추가하지 않은 채로는 확정할 수 없다`의 경고 문구와 `title`을 바꾼다:

```tsx
expect(
  sheet.getByText('선택한 2025년 7월을 [적용]한 뒤 확정해주세요.')
).toBeTruthy();
expect(sheet.getByRole('button', { name: '확정' }).getAttribute('title')).toBe(
  '선택한 연도·월을 먼저 [적용]해주세요'
);
```

같은 `describe('PaymentRecordsView — 상세 시트')`에 새 테스트를 더한다. 레코드는 `matched('1', { nextSuggestedYearMonth: { year: 2025, month: 6 } })`.

```tsx
it('[적용]은 글자를 보이고, 월 칸 아래에 있고, 월을 고르기 전에는 잠겨 있다', async () => {
  const sheet = await openRow('입금자1');
  const apply = sheet.getByRole('button', { name: '선택한 연도·월 적용' });
  expect(apply.textContent).toBe('적용');
  expect(isDisabled(apply)).toBe(true);
  const december = sheet.getByRole('button', { name: '12월' });
  expect(
    december.compareDocumentPosition(apply) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(sheet.getByText('연도·월을 고른 뒤 [적용]을 누르세요 (여러 연도 가능)')).toBeTruthy();
});

it('여러 달을 고르면 경고에 모두 적히고, [적용]하면 경고가 사라지고 다시 잠긴다', async () => {
  const sheet = await openRow('입금자1');
  await click(sheet.getByRole('button', { name: '7월' }));
  await act(async () => {
    fireEvent.click(sheet.getByRole('button', { name: '8월' }), { ctrlKey: true });
  });
  expect(sheet.getByText('선택한 2025년 7, 8월을 [적용]한 뒤 확정해주세요.')).toBeTruthy();
  const apply = sheet.getByRole('button', { name: '선택한 연도·월 적용' });
  await click(apply);
  expect(sheet.queryByRole('status')).toBeNull();
  expect(isDisabled(apply)).toBe(true);
  expect(sheet.getByText('2025년 6, 7, 8월')).toBeTruthy();
});
```

이 시트의 `role="status"`는 이 경고 하나뿐이다(`PaymentRecordSheet.tsx:584`).

「회비가 아닌 금액」의 `getByRole('button', { name: '적용' })` 테스트 둘(지금 :935, :967)은 고치지 않는다. 새 버튼과 이름이 겹치지 않는다는 지킴이다.

- [ ] **Step 2: 테스트가 실패하는지 본다**

Run: `npx jest src/__tests__/components/membership-fee/PaymentRecordsView.dom.test.tsx`
Expected: FAIL — `Unable to find role="button" and name "선택한 연도·월 적용"`, 새 경고 문구를 찾지 못함. 「회비가 아닌 금액」 테스트 둘은 통과.

- [ ] **Step 3: `PaymentRecordSheet.tsx`를 고친다**

- 연도 줄의 `IconButton`(+)을 지우고, 연도 `Select`만 남긴다.
- `MonthSelector` 바로 뒤에 Global Constraints의 버튼과 안내문을 한 줄(`flex flex-wrap items-center gap-2`)로 둔다. 안내문은 지금처럼 `text-caption text-secondary`.
- 경고와 [확정] `title`을 Global Constraints 문구로 바꾼다.
- `Plus` import를 지운다. `IconButton`은 :410에서 계속 쓰므로 남긴다.

- [ ] **Step 4: 테스트가 통과하는지 본다**

Run: `npx jest src/__tests__/components/membership-fee/PaymentRecordsView.dom.test.tsx`
Expected: PASS (전부)

- [ ] **Step 5: 타입·lint·지킴이**

Run: `npx tsc --noEmit -p . && npx eslint --no-eslintrc -c .eslintrc.js src/components/organisms/membership-fee/PaymentRecordSheet.tsx src/__tests__/components/membership-fee/PaymentRecordsView.dom.test.tsx && npx jest src/__tests__/guards src/__tests__/styles`
Expected: 오류 0, 지킴이 통과

- [ ] **Step 6: 커밋**

```bash
git add src/components/organisms/membership-fee/PaymentRecordSheet.tsx src/__tests__/components/membership-fee/PaymentRecordsView.dom.test.tsx
git commit -m "feat(membership-fee): 납부월 [+]를 월 칸 아래 [적용] 버튼으로 바꿈"
```

- [ ] **Step 7: 눈으로 확인**

`npx next dev -p 3100`을 띄우고 `/dev/admin-preview?screen=fee-process`에서 매칭된 건을 열어 휴대폰(390)·PC(1280) × 라이트·다크로 찍는다. 월을 하나 고른 상태(경고가 보이는 상태)도 찍는다.
Expected: [적용]이 월 칸 바로 아래에 있고, 390에서 버튼과 안내문이 넘치지 않는다.

- [ ] **Step 8: 문서**

- `기능/납부월-적용-버튼.md`를 쓴다: 배경 → 도입한 개선 → 설계 의사결정 → 프런트 처리 → UX 디테일(문구 표: 지금 / 바뀐 뒤) → 검증 → 변경 이력. 설계 문서로 링크한다.
- `README.md`의 기능 단위 문서 표에 한 줄을 더한다.
- 컨텍스트 문서 `확정 시 연도 선택(전년/당년/내년) + 다중 연도·월 선택 지원` 줄 아래에 "연도·월을 고른 뒤 월 칸 아래 [적용]으로 「확정할 연도·월」에 담는다"와 기능 문서 링크를 더한다.

```bash
git add "docs/회비 정산/입금 내역 처리"
git commit -m "docs(membership-fee): 납부월 적용 버튼 기능 문서 추가"
```

- [ ] **Step 9: 전체 테스트**

Run: `npx jest`
Expected: 전부 통과
