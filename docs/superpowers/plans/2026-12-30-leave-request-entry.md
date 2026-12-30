# 휴회 신청 찾기 쉽게 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 메뉴·제목을 「회비·휴회」로 바꾸고, 화면 머리 오른쪽에 아래 휴회 묶음과 같은 시트를 여는 [휴회 신청]을 둔다.

**Architecture:** 이름은 메뉴 정의(`navItems.ts`)와 화면 제목(`PageHeader title`)에서 바꾼다. 신청 시트를 여닫는 상태를 `MyLeaveSection`에서 화면(`my-fee.tsx`)으로 올려 머리 버튼과 아래 버튼이 같은 시트를 연다. 머리 버튼은 화면이 납부 이력을 같은 쿼리 키로 읽어(`useMemberFeeHistory(clubId, user.id, undefined)`, 요청이 더 생기지 않는다) 회비 대상일 때만 그린다.

**Tech Stack:** Next.js Pages Router, React, TanStack Query, Jest + Testing Library (jsdom)

**Spec:** `docs/superpowers/specs/2026-12-30-leave-request-entry-design.md`

## Global Constraints

- 메뉴 이름과 화면 제목: `회비·휴회` (가운뎃점은 U+00B7, 저장소의 `2026년 미납 1달 · 22,500원`과 같은 글자)
- 클럽 설정 계좌 도움말: `비우면 회원의 회비·휴회 화면에 입금 안내가 나오지 않아요.`
- 머리 버튼: 글자 `휴회 신청`, `<Button type="button" size="sm" variant="secondary">` (아래 휴회 묶음의 버튼과 같은 모양)
- 머리 버튼은 납부 이력을 읽었고 `!history.member.feeExcluded`일 때만 그린다. 읽는 중·오류·회비 대상 아님이면 그리지 않는다.
- 신청 시트는 화면에 하나다. 머리 버튼과 아래 버튼이 같은 상태를 연다.
- 바꾸지 않는 것: 주소 `/clubs/[id]/my-fee`, 메뉴 키 `myFee`, 하단 탭 구성, 휴회 신청 규칙·시트 내용·승인 흐름, 아래 휴회 묶음(버튼·목록)
- UI 규칙: 토큰만 쓴다, 이모지 아이콘 없음, 부품(`Button`, `PageHeader`)을 쓴다 (`CLAUDE.md` UI 작업 규칙)
- 테스트 파일은 `src/pages/` 안에 두지 않는다.
- lint: `npx eslint --no-eslintrc -c .eslintrc.js <파일>` (워크트리에서 `npm run lint`는 돌지 않는다)
- 커밋 메시지에 `Co-Authored-By` 트레일러를 넣지 않는다.

## Review Focus

1. 연도를 바꿔 이력을 다시 읽는 동안 아래 휴회 묶음이 잠시 사라진다. 그 뒤에도 머리 [휴회 신청]이 시트를 열어야 한다 → Task 2 `연도를 바꿔도 머리 [휴회 신청]으로 시트를 연다`
2. 회비 대상이 아닌 회원에게는 머리 버튼도 없어야 한다 → 기존 `회비 대상이 아니어도 대기 신청은 보이고…`가 이름으로 두 버튼을 모두 찾으므로 그대로 지킨다 (Task 2에서 통과 확인)
3. 납부 이력을 읽지 못하면 머리 버튼이 없어야 한다 → Task 2 `납부 이력을 읽지 못하면 머리 [휴회 신청]이 없다`
4. 머리에서 연 시트로 신청에 성공하면 시트가 닫히고 다음에 열 때 칸이 비어야 한다(올린 상태가 닫힘을 받는다) → Task 2 `머리에서 연 시트로 신청하면 POST 후 닫고, 다시 열면 칸이 비어 있다`
5. 두 버튼은 같은 시트·같은 입력을 열어야 한다 → Task 2 `머리와 아래 [휴회 신청]은 같은 시트를 연다`

---

### Task 1: 이름을 「회비·휴회」로

**Files:**
- Modify: `src/constants/navItems.ts:138` (`label: '내 회비'`)
- Modify: `src/pages/clubs/[id]/my-fee.tsx:22` (`<PageHeader title="내 회비" />`)
- Modify: `src/components/organisms/forms/FeeSettingsForm.tsx:92` (도움말)
- Modify: `src/pages/dev/screen-preview.tsx:454` (선택지 `label: '내 회비'`), `:541` (`<PageHeader title="내 회비" />`)
- Test: `src/__tests__/constants/navItems.test.ts:50`, `src/__tests__/pages/clubs/[id]/my-fee.dom.test.tsx:117`, `src/__tests__/components/forms/FeeSettingsForm.dom.test.tsx:72`

**Interfaces:**
- Consumes: 없음
- Produces: 화면 제목 `회비·휴회` (Task 2의 테스트가 `banner` 안에서 이 제목 옆 버튼을 찾는다)

- [ ] **Step 1: 테스트의 기대 문구를 바꾼다**

```ts
// navItems.test.ts:50
expect(myFee.label).toBe('회비·휴회');
// my-fee.dom.test.tsx:117
expect(screen.getByRole('heading', { name: '회비·휴회' })).toBeTruthy();
// FeeSettingsForm.dom.test.tsx:72
screen.getByText('비우면 회원의 회비·휴회 화면에 입금 안내가 나오지 않아요.')
```

- [ ] **Step 2: 실패를 본다**

Run: `npx jest navItems.test FeeSettingsForm.dom my-fee.dom`
Expected: 3 failed — 각각 `'내 회비'`를 받았다는 실패, heading을 못 찾음, 문구를 못 찾음

- [ ] **Step 3: 네 파일의 글자를 Global Constraints의 값으로 바꾼다**

`screen-preview.tsx`의 선택지 이름과 제목도 `회비·휴회`로 바꾼다(개발용, 테스트 없음).

- [ ] **Step 4: 통과를 본다**

Run: `npx jest navItems.test FeeSettingsForm.dom my-fee.dom`
Expected: PASS (모두)

- [ ] **Step 5: 커밋**

```bash
git add src/constants/navItems.ts "src/pages/clubs/[id]/my-fee.tsx" src/components/organisms/forms/FeeSettingsForm.tsx src/pages/dev/screen-preview.tsx src/__tests__/constants/navItems.test.ts "src/__tests__/pages/clubs/[id]/my-fee.dom.test.tsx" src/__tests__/components/forms/FeeSettingsForm.dom.test.tsx
git commit -m "feat(membership-fee): 내 회비 메뉴·제목을 회비·휴회로 바꿈"
```

### Task 2: 화면 머리의 [휴회 신청]

**Files:**
- Modify: `src/components/organisms/membership-fee/MyLeaveSection.tsx` (시트 여닫기를 밖에서 받음)
- Modify: `src/pages/clubs/[id]/my-fee.tsx` (상태, 이력 조회, `PageHeader action`)
- Modify: `src/pages/dev/screen-preview.tsx` (`PreviewMyLeave`가 여닫기를 밖에서 받고, 미리보기 머리에 같은 버튼)
- Test: `src/__tests__/pages/clubs/[id]/my-fee.dom.test.tsx`
- Create: `docs/회비 정산/회원별 납부 현황/기능/휴회-신청-찾기.md`
- Modify: `docs/회비 정산/회원별 납부 현황/README.md` (기능 표 한 줄), `docs/회비 정산/회원별 납부 현황/회원별-납부현황-컨텍스트.md` (7-3 제목과 133줄의 메뉴 이름, 새 기능 문서 링크)

**Interfaces:**
- Consumes: Task 1의 제목 `회비·휴회`
- Produces:
  - `MyLeaveSectionProps`에 필수 prop 두 개: `requestOpen: boolean`, `onRequestOpenChange: (open: boolean) => void`. 안의 `isRequestOpen` 상태는 없앤다. 열기(`onOpenRequest`)·닫기(`onClose`)·신청 성공은 `onRequestOpenChange(true|false)`를 부른다. 입력값(`value`)과 성공 뒤 비우기는 지금처럼 `MyLeaveSection`이 맡는다.
  - `PreviewMyLeave({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void })`

- [ ] **Step 1: 기존 테스트의 버튼 찾기를 아래 버튼으로 좁힌다 (아직 통과해야 한다)**

`my-fee.dom.test.tsx`에 도우미 두 개를 더하고, 기존 테스트의 `screen.findByRole('button', { name: '휴회 신청' })`·`screen.getByRole('button', { name: '휴회 신청' })`를 모두 `await bottomRequestButton()`으로 바꾼다(`신청:`, `신청 실패:`, `미리보기에 막히는` 세 테스트).

```ts
/**
 * 화면 머리(제목 줄)의 [휴회 신청]. 시트에도 <header>가 있으므로 시트가 닫혀 있을 때 부른다
 * (열린 시트 뒤의 화면은 접근성 트리에서 숨는다).
 */
const headerRequestButton = async () =>
  within(await screen.findByRole('banner')).findByRole('button', {
    name: '휴회 신청',
  });

/** 아래 휴회 묶음의 [휴회 신청]. 머리 버튼보다 뒤에 있다 */
const bottomRequestButton = async () => {
  const buttons = await screen.findAllByRole('button', { name: '휴회 신청' });
  return buttons[buttons.length - 1];
};
```

Run: `npx jest my-fee.dom`
Expected: PASS (모두)

- [ ] **Step 2: 새 테스트를 쓴다**

```ts
it('머리 [휴회 신청]을 누르면 신청 시트가 열린다', async () => {
  serve(PREVIEW_FEE_HISTORY);
  renderPage();
  fireEvent.click(await headerRequestButton());
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByLabelText(/^시작 연월/)).toBeTruthy();
});

it('머리에서 연 시트로 신청하면 POST 후 닫고, 다시 열면 칸이 비어 있다', async () => {
  // 기존 `신청:` 테스트와 같은 입력(2026-12, 2027-01, 개인 사정)과 같은 POST·토스트 기대.
  // 열기와 다시 열기를 모두 headerRequestButton()으로 한다.
  // 끝에 다시 연 시트의 사유·시작 연월 값이 ''이다.
});

it('머리와 아래 [휴회 신청]은 같은 시트를 연다', async () => {
  serve(PREVIEW_FEE_HISTORY);
  renderPage();
  fireEvent.click(await headerRequestButton());
  const first = within(await screen.findByRole('dialog'));
  fireEvent.change(first.getByLabelText(/^사유/), { target: { value: '개인 사정' } });
  fireEvent.click(first.getByRole('button', { name: '닫기' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  fireEvent.click(await bottomRequestButton());
  const second = within(await screen.findByRole('dialog'));
  expect((second.getByLabelText(/^사유/) as HTMLInputElement).value).toBe('개인 사정');
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
});

it('납부 이력을 읽지 못하면 머리 [휴회 신청]이 없다', async () => {
  // `서버가 거절하면 그 사유를 보인다`와 같은 403 거절을 준다.
  expect(await screen.findByText('권한이 없습니다')).toBeTruthy();
  expect(
    within(screen.getByRole('banner')).queryByRole('button', { name: '휴회 신청' })
  ).toBeNull();
});

it('연도를 바꿔도 머리 [휴회 신청]으로 시트를 연다', async () => {
  serve(PREVIEW_FEE_HISTORY);
  renderPage();
  expect(await screen.findByText('2026년 미납 1달 · 22,500원')).toBeTruthy();
  await pickOption('연도', '2025년'); // '@/__tests__/helpers/optionPicker'
  // jsdom에서는 OptionPicker가 시트(dialog)로 열린다. 닫힐 때까지 기다린다
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() =>
    expect(mockedGet).toHaveBeenCalledWith('/api/clubs/1/members/1001/fee-history', {
      params: { year: 2025 },
    })
  );
  fireEvent.click(await headerRequestButton());
  expect(await screen.findByRole('dialog')).toBeTruthy();
});
```

- [ ] **Step 3: 실패를 본다**

Run: `npx jest my-fee.dom`
Expected: 4 failed — `납부 이력을 읽지 못하면…`을 뺀 새 테스트가 `banner` 안에서 버튼을 못 찾아 실패한다. `납부 이력을 읽지 못하면…`은 지금도 버튼이 없어 통과한다(동작을 지키는 테스트라 처음부터 통과한다는 점을 기록에 남긴다).

- [ ] **Step 4: 구현한다**

- `MyLeaveSection`: Interfaces대로 prop 두 개를 받고 안의 열림 상태를 없앤다.
- `my-fee.tsx`:
  - early return보다 앞에서 `const [isLeaveRequestOpen, setIsLeaveRequestOpen] = useState(false)`와 `useMemberFeeHistory(typeof clubId === 'string' ? clubId : '', user?.id, undefined)`를 부른다.
  - `PageHeader`의 `action`에, 읽은 이력이 있고 `!feeExcluded`일 때만 Global Constraints의 버튼을 넣는다. 누르면 `setIsLeaveRequestOpen(true)`.
  - `MyLeaveSection`에 `requestOpen={isLeaveRequestOpen}`, `onRequestOpenChange={setIsLeaveRequestOpen}`을 넘긴다.
  - 맨 위 주석의 「내 회비」를 「회비·휴회」로 고친다.
- `screen-preview.tsx`: `PreviewMyLeave`가 Interfaces대로 받게 하고, `ScreenPreviewPage`에 `useState(false)`를 두어 미리보기 `PageHeader`의 같은 버튼과 연결한다.

- [ ] **Step 5: 통과를 본다**

Run: `npx jest my-fee.dom MyLeaveView`
Expected: PASS (모두. 기존 `회비 대상이 아니어도…`도 통과해 Review Focus 2를 지킨다)

- [ ] **Step 6: 화면을 눈으로 본다**

- 워크트리에서 `npx next dev -p 3100`을 백그라운드로 띄운다.
- `/dev/screen-preview?screen=my-fee`를 휴대폰(390)·PC(1280) × 라이트·다크로 캡처한다. scratchpad의 `cdp-shots.mjs`(헤드리스 Chrome)가 있으면 쓴다.
- 390 폭 라이트에서 `휴회 신청`을 눌러 시트가 열린 모습도 캡처한다.
- Expected: 제목과 버튼이 한 줄에 들어가고 글자가 잘리지 않는다. 다크에서도 버튼 대비가 아래 버튼과 같다.
- 끝나면 개발 서버를 끈다.

- [ ] **Step 7: 문서를 쓴다**

- 기능 문서 `휴회-신청-찾기.md`: 배경 → 도입한 개선 → 설계 의사결정(설계 문서 §3·§4의 표와 내 판단 두 가지) → 프런트 처리(상태를 화면으로 올림, 같은 쿼리 키) → UX 디테일(바뀐 문구 세 가지: 메뉴, 제목, 설정 도움말) → 검증 → 변경 이력
- README 기능 표에 한 줄, 화면 컨텍스트 문서 7-3의 메뉴 이름을 `회비·휴회`로 고치고 새 문서 링크를 단다.
- 지난 기능 문서(`휴회-신청.md`, `내-회비-납부-이력.md`)는 고치지 않는다.

- [ ] **Step 8: 전체 확인과 커밋**

Run: `npx jest` → Expected: 모두 통과
Run: `npx tsc --noEmit -p .` → Expected: exit 0
Run: `npx eslint --no-eslintrc -c .eslintrc.js` (바꾼 ts/tsx 파일) → Expected: 오류 0

```bash
git add src/components/organisms/membership-fee/MyLeaveSection.tsx "src/pages/clubs/[id]/my-fee.tsx" src/pages/dev/screen-preview.tsx "src/__tests__/pages/clubs/[id]/my-fee.dom.test.tsx"
git commit -m "feat(membership-fee): 회비·휴회 화면 머리에 휴회 신청 버튼 추가"
git add "docs/회비 정산/회원별 납부 현황"
git commit -m "docs(membership-fee): 휴회 신청 찾기 쉽게 기능 문서 추가"
```
