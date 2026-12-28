import { useEffect, useState } from 'react';

import { useRouter } from 'next/router';

import axios from 'axios';
import { toast } from 'react-hot-toast';

import { Button } from '@/components/atoms/buttons/Button';
import { StatusChip } from '@/components/atoms/StatusChip';
import { OptionPicker } from '@/components/molecules/OptionPicker';
import { StatusFilter } from '@/components/molecules/StatusFilter';
import { MemberStatusMonthSheet } from '@/components/organisms/club/MemberStatusMonthSheet';
import { MembersView } from '@/components/organisms/club/MembersView';
import { GuestCheckView } from '@/components/organisms/guest/GuestCheckView';
import { BulkKindSheet } from '@/components/organisms/membership-fee/BulkKindSheet';
import { ExemptionRegisterSheet } from '@/components/organisms/membership-fee/ExemptionRegisterSheet';
import {
  DashboardMemberFilter,
  FeeDashboardView,
} from '@/components/organisms/membership-fee/FeeDashboardView';
import { LeaveRequestsView } from '@/components/organisms/membership-fee/LeaveRequestsView';
import { ManualPaymentSection } from '@/components/organisms/membership-fee/ManualPaymentSection';
import {
  MemberFeeDetailView,
  MemberLeaveItem,
} from '@/components/organisms/membership-fee/MemberFeeDetailView';
import { MemberFeeHistoryView } from '@/components/organisms/membership-fee/MemberFeeHistoryView';
import { PaymentRecordsView } from '@/components/organisms/membership-fee/PaymentRecordsView';
import { PREVIEW_FEE_HISTORY } from '@/components/organisms/membership-fee/previewFeeHistory';
import { PageHeader } from '@/components/organisms/PageHeader';
import { PermissionAddSheet } from '@/components/organisms/permissions/PermissionAddSheet';
import { PermissionEditSheet } from '@/components/organisms/permissions/PermissionEditSheet';
import { PermissionsView } from '@/components/organisms/permissions/PermissionsView';
import { BulkActionBar } from '@/components/organisms/table/BulkActionBar';
import { DataTable, RowKey } from '@/components/organisms/table/DataTable';
import { Toolbar } from '@/components/organisms/table/Toolbar';
import { AppShell } from '@/components/templates/AppShell';

import { getNavItems } from '@/constants/navItems';
import {
  StatusFilterProvider,
  useStatusFilter,
} from '@/contexts/StatusFilterContext';
import { renderFeeStatusImages } from '@/lib/membership-fee/feeStatusImage';
import type {
  FeeStatusSheetResponse,
  FeeStatusSheetRow,
} from '@/lib/membership-fee/feeStatusSheet';
import type { CellStatus } from '@/lib/membership-fee/memberYearStatus';
import type { ClubMemberWithUser } from '@/pages/clubs/[id]/members';
import type {
  PermissionLogItem,
  PermissionMember,
} from '@/types/clubPermission.types';
import { Status } from '@/types/enums';
import { GuestPostForList } from '@/types/guest.types';
import type { AdminLeaveRequestItem } from '@/types/leave-request.types';
import type {
  FeeExemption,
  MemberPaymentStatus,
  PaymentRecord,
} from '@/types/membership-fee.types';
import { SortOption } from '@/types/participantSort';

import type { GetServerSideProps } from 'next';

// 개발 서버에서만 연다. 운영에서는 404.
export const getServerSideProps: GetServerSideProps = async () => {
  if (process.env.NODE_ENV === 'production') {
    return { notFound: true };
  }
  return { props: {} };
};

const SCREENS = [
  { value: 'members', label: '회원 관리' },
  { value: 'guest-check', label: '게스트 확인' },
  { value: 'table', label: '표 부품' },
  { value: 'fee-process', label: '입금 내역 처리' },
  { value: 'fee-dashboard', label: '회비 대시보드' },
  { value: 'fee-leave-requests', label: '휴회 신청' },
  { value: 'fee-member', label: '회원 상세 (회비)' },
  { value: 'fee-exemption', label: '회비 면제 시트' },
  { value: 'member-status-month', label: '탈퇴·재가입 달' },
  { value: 'fee-status-image', label: '납부현황 이미지' },
  { value: 'permissions', label: '권한 관리' },
] as const;

/** 탈퇴·다시 가입 시트의 가짜 기본값 */
const PREVIEW_STATUS_DEFAULTS = {
  lastPaidMonth: '2026-07',
  rejoinStartMonth: '2026-12',
  previousStartMonth: '2024-03',
};

type Screen = (typeof SCREENS)[number]['value'];

const NAMES = [
  '김가온',
  '이나래',
  '박다람',
  '최라온',
  '정마루',
  '강바다',
  '조사랑',
  '윤아름',
  '장자람',
  '임차오',
  '한카이',
  '오타래',
];
const STATUSES = [
  Status.APPROVED,
  Status.PENDING,
  Status.APPROVED,
  Status.ON_LEAVE,
  Status.APPROVED,
  Status.LEFT,
];
const LEVELS = ['A', 'B', 'C', 'D', 'E'];

const INITIAL_MEMBERS = NAMES.map(
  (name, index) =>
    ({
      id: index + 1,
      nickname: name,
      email: `member${index + 1}@example.com`,
      thumbnailImageUrl: null,
      clubMember: {
        id: (index + 1) * 10,
        name,
        status: STATUSES[index % STATUSES.length],
        role: 'MEMBER',
        clubId: 1,
        birthDate: `19${88 + (index % 10)}-0${(index % 9) + 1}-15`,
        gender: index % 2 ? '여성' : '남성',
        localTournamentLevel: LEVELS[index % LEVELS.length],
        nationalTournamentLevel:
          index % 4 ? LEVELS[(index + 1) % 5] : undefined,
        playingPeriod: (index % 6) + 1,
        lessonPeriod: index % 3,
        phoneNumber: index % 5 ? `010-1234-56${10 + index}` : undefined,
        createdAt: `2025-0${(index % 9) + 1}-1${index % 9}T00:00:00.000Z`,
        helperStatuses: [],
      },
    }) as unknown as ClubMemberWithUser
);

const GUESTS = Array.from(
  { length: 10 },
  (_, index) =>
    ({
      id: `g${index}`,
      name: NAMES[index],
      postType: index % 3 ? 'GUEST_REQUEST' : 'JOIN_INQUIRY_REQUEST',
      status: (['PENDING', 'APPROVED', 'REJECTED'] as const)[index % 3],
      visitDate: index % 4 ? `2026-10-${10 + index}` : null,
      birthDate: `199${index}-03-01`,
      intendToJoin: index % 2 === 0,
      nationalTournamentLevel: index % 3 ? LEVELS[index % 5] : null,
      localTournamentLevel: LEVELS[(index + 2) % 5],
      clubMember: index % 2 ? { name: NAMES[11 - index] } : null,
    }) as unknown as GuestPostForList
);

function MembersPreview() {
  const { statusFilters } = useStatusFilter();
  const [members, setMembers] = useState(INITIAL_MEMBERS);
  const [search, setSearch] = useState('');
  const [sortOption, setSortOption] = useState<SortOption>('name');

  const setStatus = (userId: number, status: Status) =>
    setMembers((prev) =>
      prev.map((user) =>
        user.id === userId
          ? { ...user, clubMember: { ...user.clubMember, status } }
          : user
      )
    );

  const shown = members
    .filter((user) => {
      const status = user.clubMember.status as Status;
      if (
        statusFilters.included.length > 0 &&
        !statusFilters.included.includes(status)
      ) {
        return false;
      }
      if (statusFilters.excluded.includes(status)) return false;
      return user.clubMember.name.includes(search.trim());
    })
    .sort((a, b) =>
      sortOption === 'createdAt'
        ? a.clubMember.createdAt.localeCompare(b.clubMember.createdAt)
        : a.clubMember.name.localeCompare(b.clubMember.name, 'ko')
    );

  return (
    <>
      <PageHeader title="클럽 멤버 관리" />
      <MembersView
        members={shown}
        totalCount={members.length}
        isFiltered={
          search.trim().length > 0 ||
          statusFilters.included.length > 0 ||
          statusFilters.excluded.length > 0
        }
        search={search}
        onChangeSearch={setSearch}
        sortOption={sortOption}
        onChangeSort={setSortOption}
        filter={<StatusFilter />}
        onApprove={(userId) => setStatus(userId, Status.APPROVED)}
        onStatusChange={(userId, _clubId, status, months) => {
          setStatus(userId, status);
          if (months) toast.success(JSON.stringify(months));
        }}
        onLoadStatusDefaults={async () => PREVIEW_STATUS_DEFAULTS}
        approvingUserId={null}
      />
    </>
  );
}

function GuestCheckPreview() {
  const [page, setPage] = useState(3);
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  return (
    <>
      <PageHeader title="게스트 신청 목록" />
      <GuestCheckView
        items={GUESTS.filter(
          (guest) =>
            (typeFilter === 'ALL' || guest.postType === typeFilter) &&
            (statusFilter === 'ALL' || guest.status === statusFilter)
        )}
        page={page}
        totalPages={12}
        typeFilter={typeFilter}
        statusFilter={statusFilter}
        onChangeType={setTypeFilter}
        onChangeStatus={setStatusFilter}
        onChangePage={setPage}
        onOpen={() => {}}
      />
    </>
  );
}

/** 회비 관리가 쓸 모양: 정렬 + 행 선택 + 일괄 동작 */
function TablePreview() {
  const [selected, setSelected] = useState<Set<RowKey>>(new Set());
  const [search, setSearch] = useState('');
  const rows = INITIAL_MEMBERS.filter((user) =>
    user.clubMember.name.includes(search.trim())
  );

  return (
    <>
      <PageHeader title="표 부품" subtitle="정렬 · 행 선택 · 일괄 동작" />
      <Toolbar
        search={{
          value: search,
          onChange: setSearch,
          placeholder: '이름 검색',
        }}
        summary={`${rows.length}명`}
        actions={<Button size="sm">내보내기</Button>}
      />
      <DataTable
        aria-label="회비"
        rows={rows}
        rowKey={(user) => user.id}
        selection={{ selected, onChange: setSelected }}
        columns={[
          {
            key: 'name',
            header: '이름',
            cell: (user) => user.clubMember.name,
            sortValue: (user) => user.clubMember.name,
          },
          {
            key: 'period',
            header: '구력',
            cell: (user) => `${user.clubMember.playingPeriod}년`,
            sortValue: (user) => user.clubMember.playingPeriod,
            align: 'right',
          },
          {
            key: 'paid',
            header: '납부',
            cell: (user) =>
              user.id % 3 ? (
                <StatusChip tone="positive">완납</StatusChip>
              ) : (
                <StatusChip tone="warning">미납</StatusChip>
              ),
          },
        ]}
        list={{
          title: (user) => user.clubMember.name,
          subtitle: (user) => `구력 ${user.clubMember.playingPeriod}년`,
        }}
        empty="찾는 회원이 없어요"
      />
      <BulkActionBar
        count={selected.size}
        onClear={() => setSelected(new Set())}
      >
        <Button size="sm">납부 확인</Button>
      </BulkActionBar>
    </>
  );
}

const FEE_STATUSES = [
  'PENDING',
  'MATCHED',
  'CONFIRMED',
  'ERROR',
  'SKIPPED',
] as const;

const FEE_MEMBERS = NAMES.map((name, index) => ({
  id: (index + 1) * 10,
  name,
}));

const FEE_RECORDS = NAMES.map((name, index) => {
  const status = FEE_STATUSES[index % FEE_STATUSES.length];
  const hasMember = status !== 'PENDING' && status !== 'ERROR';
  return {
    id: `rec${index}`,
    batchId: 'b1',
    clubId: 1,
    transactionDate: new Date(2026, 8, 1 + index),
    depositorName: name,
    amount: index % 4 ? 30000 : 50000,
    memo: null,
    matchedMemberId: null,
    status,
    errorReason: status === 'ERROR' ? '금액 불일치' : null,
    kind: 'FEE',
    kindReason: '회비 단가의 배수',
    nonFeeAmount: 0,
    nonFeeKind: null,
    monthHints: null,
    needsReview: false,
    note: null,
    createdAt: new Date(2026, 8, 1),
    updatedAt: new Date(2026, 8, 1),
    matchedMembers: hasMember
      ? [
          {
            id: `mm${index}`,
            clubMemberId: (index + 1) * 10,
            clubMember: { id: (index + 1) * 10, name },
          },
        ]
      : [],
    lastPaidYearMonth: hasMember ? { year: 2026, month: 8 } : null,
    nextSuggestedYearMonth: hasMember
      ? { year: 2026, month: index % 3 ? 9 : 10 }
      : undefined,
    nextSuggestedReasons:
      hasMember && index % 3 === 0 ? ['2026년 9월 휴회'] : [],
    payments:
      status === 'CONFIRMED' ? [{ id: `p${index}`, year: 2026, month: 9 }] : [],
  } as unknown as PaymentRecord;
});

/** 분류·검토·금액 나누기의 모습을 보려고 덧붙이는 건 */
const FEE_RECORD_CASES = [
  {
    ...FEE_RECORDS[1],
    id: 'case-event',
    depositorName: '김가온단체티',
    amount: 20000,
    status: 'SKIPPED',
    kind: 'EVENT',
    kindReason: "'단체티' 표기",
    matchedMembers: [],
  },
  {
    ...FEE_RECORDS[1],
    id: 'case-review',
    depositorName: '박나래6,7월',
    amount: 25000,
    status: 'MATCHED',
    needsReview: true,
    reviewReasons: [
      '월 힌트(2026년 6월, 2026년 7월)가 입금 개월 수 1개월과 다름',
    ],
    monthHints: {
      source: 'depositorName',
      months: [
        { year: 2026, month: 6 },
        { year: 2026, month: 7 },
      ],
    },
    suggestedSelections: [{ year: 2026, month: 9 }],
    partialPaidMonth: { year: 2026, month: 8 },
    suggestedStartMonth: { year: 2026, month: 6 },
  },
  {
    // 앞서 덜 낸 달을 채우는 건: 그 달이 골라져 있고 채울 금액을 알린다
    ...FEE_RECORDS[1],
    id: 'case-fill',
    depositorName: '가나다',
    amount: 5000,
    status: 'MATCHED',
    suggestedSelections: [{ year: 2026, month: 8 }],
    partialPaidMonth: { year: 2026, month: 8 },
    partialRemaining: 5000,
    monthlyCap: 25000,
  },
  {
    // 남은 금액보다 적게 들어온 건: 남은 금액 중 채우는 금액만 알린다
    ...FEE_RECORDS[1],
    id: 'case-underfill',
    depositorName: '가나다',
    amount: 3000,
    status: 'MATCHED',
    needsReview: true,
    reviewReasons: ['2026년 8월 부족분 일부 채움 (남은 2,000원)'],
    suggestedSelections: [{ year: 2026, month: 8 }],
    partialPaidMonth: { year: 2026, month: 8 },
    partialRemaining: 5000,
    monthlyCap: 25000,
  },
  {
    // 부부 회원이 부부 몫보다 덜 낸 달을 한도까지 채우는 건: 초과 안내가 없다
    ...FEE_RECORDS[1],
    id: 'case-couple-room',
    depositorName: '김가온',
    amount: 5000,
    status: 'MATCHED',
    suggestedSelections: [{ year: 2026, month: 8 }],
    partialPaidMonth: { year: 2026, month: 8 },
    partialRemaining: 2500,
    partialRoom: 5000,
    monthlyCap: 25000,
  },
  {
    // 부족 안내가 붙은 건: 확정을 막지 않고 납부월 아래에 보인다
    ...FEE_RECORDS[1],
    id: 'case-notice',
    depositorName: '이나래',
    amount: 25000,
    status: 'MATCHED',
    suggestedSelections: [{ year: 2026, month: 9 }],
    notices: ['2026년 5월 부족 5,000원이 남아 있음'],
    monthlyCap: 25000,
  },
  {
    // 한 달 한도보다 많이 들어온 건: 확정 버튼 위에 입금 건에 남는 금액을 알린다
    ...FEE_RECORDS[1],
    id: 'case-overpay',
    depositorName: '김가온',
    amount: 30000,
    status: 'MATCHED',
    suggestedSelections: [{ year: 2026, month: 9 }],
    monthlyCap: 25000,
  },
  {
    ...FEE_RECORDS[1],
    id: 'case-split',
    depositorName: '이다온',
    amount: 125000,
    status: 'MATCHED',
    kindReason: '가입비 100,000원 + 회비 25,000원',
    nonFeeAmount: 100000,
    nonFeeKind: 'JOINING_FEE',
    suggestedSelections: [{ year: 2026, month: 9 }],
    note: '9월 가입',
  },
] as unknown as PaymentRecord[];

/** 입금 내역 처리: 표 + 상세 시트 + 일괄 동작. 다섯 상태가 모두 들어 있다. */
function FeeProcessPreview() {
  const [records, setRecords] = useState([...FEE_RECORD_CASES, ...FEE_RECORDS]);
  const [selected, setSelected] = useState<string[]>([]);
  const [isKindOpen, setIsKindOpen] = useState(false);

  const patch = (id: string, next: Partial<PaymentRecord>) =>
    setRecords((prev) =>
      prev.map((record) => (record.id === id ? { ...record, ...next } : record))
    );

  return (
    <>
      <PageHeader title="입금 내역 처리" />
      <PaymentRecordsView
        records={records}
        members={FEE_MEMBERS}
        year={2026}
        onUpdateMember={(id, memberIds) =>
          patch(id, {
            matchedMembers: memberIds.map((memberId) => ({
              id: `mm-${id}-${memberId}`,
              clubMemberId: memberId,
              clubMember: FEE_MEMBERS.find((m) => m.id === memberId),
            })),
            status: memberIds.length > 0 ? 'MATCHED' : 'PENDING',
          })
        }
        onUpdateRecord={(id, data) =>
          patch(id, {
            ...data,
            ...(data.kind && data.kind !== 'FEE'
              ? { status: 'SKIPPED' as const }
              : {}),
          } as Partial<PaymentRecord>)
        }
        onAdvanceStartMonth={(record) =>
          patch(record.id, { suggestedStartMonth: null })
        }
        onConfirm={(id, selections) =>
          patch(id, {
            status: 'CONFIRMED',
            payments: selections.flatMap((selection) =>
              selection.months.map((month) => ({
                id: `p-${id}-${selection.year}-${month}`,
                year: selection.year,
                month,
              }))
            ),
          })
        }
        onUnconfirm={(id) => patch(id, { status: 'MATCHED', payments: [] })}
        onSkip={(id) => patch(id, { status: 'SKIPPED' })}
        onUnskip={(id) => patch(id, { status: 'PENDING' })}
        selection={{ selected, onChange: setSelected }}
      />
      <BulkActionBar
        count={selected.length}
        unit="건"
        onClear={() => setSelected([])}
      >
        <Button size="sm">선택 항목 확정</Button>
        <Button size="sm" variant="secondary">
          선택 항목 건너뛰기
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => setIsKindOpen(true)}
        >
          선택 항목 분류 변경
        </Button>
      </BulkActionBar>
      <BulkKindSheet
        open={isKindOpen}
        onClose={() => setIsKindOpen(false)}
        count={selected.length}
        onPick={(kind) => {
          setIsKindOpen(false);
          selected.forEach((id) =>
            patch(id, {
              kind,
              status: kind === 'FEE' ? 'PENDING' : 'SKIPPED',
            })
          );
          setSelected([]);
        }}
      />
    </>
  );
}

const PREVIEW_YEAR = new Date().getFullYear() - 1;

const FROM_APRIL = [4, 5, 6, 7, 8, 9, 10, 11, 12];

/**
 * 칸 종류 여섯 가지(납부·미납·면제·휴회·의무 없음·탈퇴)가 모두 나오게 만든다.
 * 면제 회원은 4월부터 면제(연중에 임원이 됨)와 1년 전체 면제를 번갈아 둔다.
 */
const DASHBOARD_MEMBERS = NAMES.map((name, index) => {
  const paidThrough = [12, 9, 12, 4, 12, 0][index % 6];
  const kind = index % 6;
  const exemptMonths =
    kind !== 2 ? [] : index % 12 === 2 ? FROM_APRIL : [1, 2, 3, ...FROM_APRIL];
  const payableCount = 12 - exemptMonths.length;
  return {
    id: index + 1,
    userId: index + 1,
    name,
    type: kind === 2 ? 'exempt' : kind === 4 ? 'couple' : 'regular',
    couplePartnerName: kind === 4 ? NAMES[(index + 1) % NAMES.length] : null,
    payments: Object.fromEntries(
      Array.from({ length: 12 }, (_, month) => [month + 1, month < paidThrough])
    ),
    paidCount: kind === 2 ? payableCount : paidThrough,
    totalMonths:
      kind === 3 ? 10 : kind === 2 ? payableCount : kind === 5 ? 6 : 12,
    exemptMonths,
    firstObligationMonth: kind === 1 ? 3 : 1,
    feeObligationStartMonth: kind === 1 ? `${PREVIEW_YEAR}.03` : null,
    obligationMonths:
      kind === 3
        ? [1, 2, 3, 4, 7, 8, 9, 10, 11, 12]
        : kind === 5
          ? [1, 2, 3, 4, 5, 6]
          : undefined,
    leaveMonths: kind === 3 ? [5, 6] : [],
    isLeft: kind === 5,
    leftMonth: kind === 5 ? 6 : undefined,
    leftAtFormatted: kind === 5 ? `${PREVIEW_YEAR}.06` : null,
    // 첫 회원: 9월은 덜 냄(부족), 12월은 초과가 남은 입금이 있음
    shortfalls: index === 0 ? { 9: 2500 } : undefined,
    overpays: index === 0 ? { 12: 5000 } : undefined,
  } as unknown as MemberPaymentStatus;
});

function FeeDashboardPreview() {
  const [year, setYear] = useState(PREVIEW_YEAR);
  const [memberFilter, setMemberFilter] =
    useState<DashboardMemberFilter>('all');
  const [throughMonth, setThroughMonth] = useState(12);

  return (
    <>
      <PageHeader title="회비 관리" />
      <FeeDashboardView
        clubId="1"
        year={year}
        onYearChange={setYear}
        memberFilter={memberFilter}
        onMemberFilterChange={setMemberFilter}
        throughMonth={throughMonth}
        onThroughMonthChange={setThroughMonth}
        onExport={() => toast.success('회비납부현황_2026_20261010.xlsx 저장')}
        isExporting={false}
        onExportImage={() => toast.success('이미지 2장을 내려받았습니다.')}
        isExportingImage={false}
        dashboard={{
          year,
          members: DASHBOARD_MEMBERS,
          feeSettings:
            year === PREVIEW_YEAR
              ? { year, regularAmount: 30000, coupleAmount: 50000 }
              : null,
          latestUpload: {
            lastBatch: {
              id: 'b1',
              uploadedAt: '2026-09-20T09:00:00.000Z',
              fileName: '카카오뱅크_거래내역_9월.xlsx',
              recordCount: 42,
              uploadedByName: '김가온',
            },
            latestTransactionDate: '2026-09-19T21:30:00.000Z',
            pendingWork: { unconfirmed: 12, unmatched: 3, needsReview: 5 },
          },
          pendingLeaveRequests: 2,
          summary: {
            totalMembers: DASHBOARD_MEMBERS.length,
            exemptMembers: 2,
            coupleGroups: 1,
            yearTotal: 3240000,
            // 직접 추가한 납부가 있을 때 총 수입 아래에 따로 보이는 줄
            manualPayments: { count: 3, amount: 75000 },
            monthlyStats: Array.from({ length: 12 }, (_, month) => ({
              month: month + 1,
              paidCount: 10 - (month % 4),
              totalCount: 10,
              amount: (10 - (month % 4)) * 30000,
            })),
          },
        }}
      />
    </>
  );
}

const PREVIEW_LEAVE_REQUESTS: AdminLeaveRequestItem[] = [
  {
    id: 1,
    userId: 1,
    memberName: '회원 A',
    startYear: 2026,
    startMonth: 12,
    endYear: 2027,
    endMonth: 1,
    months: 2,
    reason: '개인 사정',
    status: 'PENDING',
    createdAt: '2026-11-29T03:00:00.000Z',
    decidedAt: null,
    rejectReason: null,
    paidCount: 1,
    decidedByName: null,
  },
  {
    id: 2,
    userId: 2,
    memberName: '회원 B',
    startYear: 2027,
    startMonth: 2,
    endYear: 2027,
    endMonth: 2,
    months: 1,
    reason: '출산 휴가로 한 달 쉬려고 해요',
    status: 'PENDING',
    createdAt: '2026-11-30T03:00:00.000Z',
    decidedAt: null,
    rejectReason: null,
    paidCount: 0,
    decidedByName: null,
  },
  {
    id: 3,
    userId: 3,
    memberName: '회원 C',
    startYear: 2026,
    startMonth: 11,
    endYear: 2026,
    endMonth: 12,
    months: 2,
    reason: '부상',
    status: 'APPROVED',
    createdAt: '2026-11-20T03:00:00.000Z',
    decidedAt: '2026-11-21T03:00:00.000Z',
    rejectReason: null,
    paidCount: 0,
    decidedByName: '임원 가',
  },
  {
    id: 4,
    userId: 4,
    memberName: '회원 D',
    startYear: 2026,
    startMonth: 12,
    endYear: 2027,
    endMonth: 2,
    months: 3,
    reason: '해외 출장',
    status: 'REJECTED',
    createdAt: '2026-11-18T03:00:00.000Z',
    decidedAt: '2026-11-19T03:00:00.000Z',
    rejectReason: '최대 개월 수를 넘어요. 두 번에 나눠 신청해 주세요',
    paidCount: 0,
    decidedByName: '임원 가',
  },
];

/** 휴회 신청: 대기 2건·처리됨 2건. 승인·거절은 서버에 보내지 않고 알림만 보인다 */
function FeeLeaveRequestsPreview() {
  const [status, setStatus] = useState<'pending' | 'decided'>('pending');
  const requests = PREVIEW_LEAVE_REQUESTS.filter((request) =>
    status === 'pending'
      ? request.status === 'PENDING'
      : request.status !== 'PENDING'
  );

  return (
    <>
      <PageHeader title="휴회 신청" backHref="/clubs/1/membership-fee" />
      <LeaveRequestsView
        status={status}
        onChangeStatus={setStatus}
        requests={requests}
        isLoading={false}
        onApprove={async () => {
          toast.success('승인했어요 · 낸 회비 1건을 2027년 2월로 넘겼어요');
          return true;
        }}
        onReject={async () => {
          toast.success('거절했어요');
          return true;
        }}
        busy={false}
      />
    </>
  );
}

const INITIAL_LEAVES: MemberLeaveItem[] = [
  {
    id: 1,
    clubMemberId: 10,
    startYear: 2026,
    startMonth: 3,
    endYear: 2026,
    endMonth: 5,
    reason: '부상',
    createdAt: '2026-03-01T00:00:00.000Z',
  },
  {
    id: 2,
    clubMemberId: 10,
    startYear: 2026,
    startMonth: 9,
    endYear: null,
    endMonth: null,
    reason: null,
    createdAt: '2026-09-01T00:00:00.000Z',
  },
];

/** 회원 상세: 탈퇴 회원으로 두어 탈퇴일·마지막 월 입력까지 보이게 한다. */
function MemberFeePreview() {
  const [leaves, setLeaves] = useState(INITIAL_LEAVES);
  const [feeStart, setFeeStart] = useState('2025-02');
  const [leftAt, setLeftAt] = useState('2026-06-15');
  const [feeEnd, setFeeEnd] = useState('2026-06');
  const [positionOrder, setPositionOrder] = useState('3');
  // 4월 회비를 낸 뒤 3~5월이 휴회가 된 경우
  const [orphanPayments, setOrphanPayments] = useState([
    { id: 'p4', year: 2026, month: 4, amount: 25000 },
  ]);
  const [feeExcluded, setFeeExcluded] = useState(false);
  // 콕 계좌로 보낸 9월, 재무 표 기준으로 채운 10월
  const [manualPayments, setManualPayments] = useState([
    {
      id: 'm10',
      year: 2026,
      month: 10,
      amount: 25000,
      reason: '재무 표 기준',
      confirmedAt: '2026-11-23T01:00:00.000Z',
      confirmedByName: '김재무',
    },
    {
      id: 'm9',
      year: 2026,
      month: 9,
      amount: 25000,
      reason: '다른 계좌로 보냄',
      confirmedAt: '2026-11-23T01:00:00.000Z',
      confirmedByName: '김재무',
    },
  ]);

  return (
    <>
      <PageHeader title="김가온 회원 상세" backHref="/dev/admin-preview" />
      <div className="space-y-6">
        <MemberFeeDetailView
          member={{
            id: 10,
            name: '김가온',
            status: 'LEFT',
            createdAt: '2025-01-02T00:00:00.000Z',
            feeObligationStartAt: '2025-02-01T00:00:00.000Z',
            leftAt: '2026-06-15T00:00:00.000Z',
            position: '총무',
            positionOrder: Number(positionOrder) || null,
            feeExcluded,
          }}
          historySlot={
            <section>
              <h2 className="px-4 pb-2 text-footnote text-secondary">
                납부 이력
              </h2>
              <MemberFeeHistoryView
                history={PREVIEW_FEE_HISTORY}
                onChangeYear={() => {}}
                showLeaves={false}
              />
            </section>
          }
          leaves={leaves}
          saving={false}
          feeStartInput={feeStart}
          onChangeFeeStart={setFeeStart}
          onSaveFeeStart={() => {}}
          leftAtInput={leftAt}
          onChangeLeftAt={setLeftAt}
          feeEndInput={feeEnd}
          onChangeFeeEnd={setFeeEnd}
          onSaveLeftInfo={() => {}}
          onSubmitLeave={async (value) => {
            if (!value.start) return false;
            const [startYear, startMonth] = value.start.split('-').map(Number);
            const [endYear, endMonth] = value.end
              ? value.end.split('-').map(Number)
              : [null, null];
            const next = {
              startYear,
              startMonth,
              endYear,
              endMonth,
              reason: value.reason.trim() || null,
            };
            setLeaves((prev) =>
              value.editingId == null
                ? [
                    ...prev,
                    {
                      ...next,
                      id: Math.max(0, ...prev.map((leave) => leave.id)) + 1,
                      clubMemberId: 10,
                      createdAt: '2026-10-01T00:00:00.000Z',
                    },
                  ]
                : prev.map((leave) =>
                    leave.id === value.editingId ? { ...leave, ...next } : leave
                  )
            );
            return true;
          }}
          onDeleteLeave={(leaveId) =>
            setLeaves((prev) => prev.filter((leave) => leave.id !== leaveId))
          }
          positionOrderInput={positionOrder}
          onChangePositionOrder={setPositionOrder}
          onSavePositionOrder={() => {}}
          orphanPayments={orphanPayments}
          onShiftPayments={() => {
            setOrphanPayments([]);
            toast.success('1건 이월, 0건 실패');
          }}
          onToggleFeeExcluded={setFeeExcluded}
        />
        <ManualPaymentSection
          payments={manualPayments}
          saving={false}
          onSuggestAmount={async () => 25000}
          onAdd={async (value) => {
            setManualPayments((prev) => [
              {
                ...value,
                id: `m${value.year}${value.month}`,
                confirmedAt: new Date().toISOString(),
                confirmedByName: '김재무',
              },
              ...prev,
            ]);
            return true;
          }}
          onDelete={(id) =>
            setManualPayments((prev) => prev.filter((p) => p.id !== id))
          }
        />
      </div>
    </>
  );
}

/**
 * 로그인 없이 운영진 화면을 가짜 데이터로 보는 화면.
 * 눌러도 이 화면 안의 가짜 상태만 바뀐다. 서버에는 아무것도 보내지 않는다.
 */
/** 4월부터 면제가 된 임원 (연중에 면제가 된 경우) */
const PREVIEW_EXEMPTION = {
  id: 1,
  clubMemberId: 1,
  year: PREVIEW_YEAR,
  startMonth: 4,
  endMonth: 12,
  reason: '임원',
  createdAt: new Date(),
  createdById: 2,
  clubMember: { id: 1, name: NAMES[0] },
} as FeeExemption;

/** 면제 등록·수정 시트. ?mode=edit 이면 수정으로 연다. */
/** 탈퇴 처리 · 다시 가입 처리 시트 (?kind=rejoin이면 다시 가입) */
function MemberStatusMonthPreview() {
  const router = useRouter();
  const kind = router.query.kind === 'rejoin' ? 'rejoin' : 'leave';
  const [open, setOpen] = useState(true);

  return (
    <>
      <PageHeader title="클럽 멤버 관리" />
      <Button type="button" onClick={() => setOpen(true)}>
        시트 다시 열기
      </Button>
      <MemberStatusMonthSheet
        key={kind}
        open={open}
        kind={kind}
        defaults={PREVIEW_STATUS_DEFAULTS}
        onCancel={() => setOpen(false)}
        onConfirm={(month) => {
          toast.success(month);
          setOpen(false);
        }}
      />
    </>
  );
}

/** 납부현황 이미지에 쓰는 가짜 회원 44명 (11월 기준: 12월은 빈칸). 이미지에는 탈퇴 회원이 없다 */
function previewSheet(): FeeStatusSheetResponse {
  // 실제 회원 이름을 쓰지 않는다 (저장소가 공개다). 성과 이름을 엮어 지어낸다.
  const SURNAMES = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임'];
  const GIVEN = [
    '가람',
    '나래',
    '다솜',
    '라온',
    '마루',
    '바다',
    '사랑',
    '아름',
  ];
  const NAMES = Array.from(
    { length: 40 },
    (_, index) =>
      `${SURNAMES[index % SURNAMES.length]}${GIVEN[Math.floor(index / 5) % GIVEN.length]}`
  );
  const month = (status: CellStatus) => status;
  const cellsOf = (index: number): CellStatus[] =>
    Array.from({ length: 12 }, (_, m) => {
      if (m === 11) return month('FUTURE');
      if (index % 9 === 4 && m < 4) return month('NONE');
      if (index % 7 === 3 && (m === 8 || m === 9)) return month('UNPAID');
      return month('PAID');
    });
  const noShortfalls = Array<number | null>(12).fill(null);
  const rows: FeeStatusSheetRow[] = [
    {
      no: 1,
      name: '한가온',
      cells: cellsOf(0),
      shortfalls: noShortfalls,
      remark: '회장',
      thickBottom: false,
    },
    {
      no: 2,
      name: '서이슬',
      cells: Array<CellStatus>(11).fill('EXEMPT').concat('EXEMPT'),
      shortfalls: noShortfalls,
      remark: '총무 · 부부',
      thickBottom: true,
    },
    ...NAMES.map((name, index) => {
      const cells = cellsOf(index + 2);
      if (index === 5) cells[2] = cells[3] = cells[4] = 'LEAVE';
      // 부족 칸 보기: 5월 5,000원, 6월 20,000원이 남았다
      const shortfalls = [...noShortfalls];
      if (index === 7) {
        cells[4] = cells[5] = 'PARTIAL';
        shortfalls[4] = 5000;
        shortfalls[5] = 20000;
      }
      return {
        no: index + 3,
        name,
        cells,
        shortfalls,
        remark: index % 11 === 6 ? '부부' : '',
        thickBottom: false,
      };
    }),
    {
      no: 43,
      name: '남궁가나다라',
      cells: cellsOf(1),
      shortfalls: noShortfalls,
      remark: '',
      thickBottom: false,
    },
    {
      no: 44,
      name: '문하늘',
      cells: cellsOf(2),
      shortfalls: noShortfalls,
      remark: '',
      thickBottom: false,
    },
  ];
  return { year: 2026, asOf: '2026-11-26', stamp: '20261126', rows };
}

/**
 * 카톡에 올리는 납부현황 이미지. 가짜 회원 44명으로 그린다.
 * ?clubId=1&year=2026 이면 로그인한 관리자로 실제 데이터를 불러 그린다 (운영 데이터는 읽기만).
 */
function FeeStatusImagePreview() {
  const router = useRouter();
  const { clubId, year } = router.query;
  const [urls, setUrls] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!router.isReady) return;
    let cancelled = false;
    let created: string[] = [];
    (async () => {
      try {
        const sheet =
          typeof clubId === 'string'
            ? (
                await axios.get<{ data: { sheet: FeeStatusSheetResponse } }>(
                  `/api/clubs/${clubId}/membership-fee/export-sheet${
                    typeof year === 'string' ? `?year=${year}` : ''
                  }`
                )
              ).data.data.sheet
            : previewSheet();
        const blobs = await renderFeeStatusImages(sheet);
        created = blobs.map((blob) => URL.createObjectURL(blob));
        if (!cancelled) setUrls(created);
      } catch (err) {
        if (!cancelled) setError(String(err));
      }
    })();
    return () => {
      cancelled = true;
      created.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [router.isReady, clubId, year]);

  return (
    <>
      <PageHeader title="납부현황 이미지" />
      {error && <p className="text-footnote text-negative">{error}</p>}
      <div className="space-y-4">
        {urls.map((url, index) => (
          // 브라우저가 그린 PNG(blob 주소)라 next/image를 쓰지 않는다
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={url}
            src={url}
            alt={`납부현황 ${index + 1}쪽`}
            className="w-full max-w-3xl rounded-md border border-border"
          />
        ))}
      </div>
    </>
  );
}

function ExemptionSheetPreview() {
  const router = useRouter();
  const isEdit = router.query.mode === 'edit';
  const [open, setOpen] = useState(true);

  return (
    <>
      <PageHeader title="회비 면제 관리" />
      <Button type="button" onClick={() => setOpen(true)}>
        시트 다시 열기
      </Button>
      <ExemptionRegisterSheet
        isOpen={open}
        onClose={() => setOpen(false)}
        onSubmit={(values) =>
          toast.success(
            `${values.startMonth}월~${values.endMonth}월 · ${values.reason}`
          )
        }
        onDelete={() => toast.success('삭제를 눌렀어요')}
        editing={isEdit ? PREVIEW_EXEMPTION : null}
        members={NAMES.map((name, index) => ({ id: index + 1, name }))}
        exemptedMemberIds={[]}
        year={PREVIEW_YEAR}
      />
    </>
  );
}

const PREVIEW_PERMISSION_MEMBERS: PermissionMember[] = [
  ['김가온', '회장', 'ADMIN', ['PERMISSION_ADMIN'], 'APPROVED'],
  ['이나래', '재무', 'ADMIN', ['MEMBERSHIP_FEE'], 'APPROVED'],
  ['박다람', '총무', 'ADMIN', [], 'APPROVED'],
  ['정마루', '레슨 반장', 'MEMBER', ['LESSON'], 'APPROVED'],
  ['한카이', '이사', 'MEMBER', [], 'ON_LEAVE'],
].map(
  ([name, position, role, permissions, status], index) =>
    ({
      clubMemberId: index + 1,
      userId: index + 1,
      name,
      status,
      role,
      position,
      positionOrder: index + 1,
      permissions,
    }) as PermissionMember
);

// 이나래(재무, 회비 정산 있음) 기준. 새것부터, 지금 체크와 맞아야 한다
const PREVIEW_PERMISSION_LOGS: PermissionLogItem[] = [
  {
    id: 3,
    field: 'PERMISSION',
    before: '',
    after: 'MEMBERSHIP_FEE',
    createdAt: '2026-12-01T03:00:00Z',
    actorName: '김가온',
  },
  {
    id: 2,
    field: 'PERMISSION',
    before: 'MEMBERSHIP_FEE',
    after: '',
    createdAt: '2026-11-25T03:00:00Z',
    actorName: '김가온',
  },
  {
    id: 1,
    field: 'PERMISSION',
    before: '',
    after: 'MEMBERSHIP_FEE',
    createdAt: '2026-11-20T03:00:00Z',
    actorName: null,
  },
];

function PermissionsPreview() {
  const [editing, setEditing] = useState<PermissionMember | null>(null);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  // 실제 API처럼 승인 회원만 후보로 보인다
  const candidates = INITIAL_MEMBERS.filter(
    (user) =>
      user.clubMember.status === 'APPROVED' &&
      user.clubMember.name.includes(query.trim())
  ).map(
    (user) =>
      ({
        clubMemberId: user.clubMember.id,
        userId: user.id,
        name: user.clubMember.name,
        status: user.clubMember.status,
        role: 'MEMBER',
        position: null,
        positionOrder: null,
        permissions: [],
      }) as PermissionMember
  );

  return (
    <>
      <PageHeader title="권한 관리" />
      <PermissionsView
        members={PREVIEW_PERMISSION_MEMBERS}
        isLoading={false}
        onSelect={setEditing}
        onAdd={() => setAdding(true)}
      />
      <PermissionAddSheet
        open={adding}
        query={query}
        onChangeQuery={setQuery}
        candidates={candidates}
        isLoading={false}
        onClose={() => setAdding(false)}
        onPick={(member) => {
          setAdding(false);
          setEditing(member);
        }}
      />
      <PermissionEditSheet
        member={editing}
        logs={PREVIEW_PERMISSION_LOGS}
        saving={false}
        onClose={() => setEditing(null)}
        onSave={(input) => {
          toast.success(JSON.stringify(input));
          setEditing(null);
        }}
      />
    </>
  );
}

export default function AdminPreviewPage() {
  const router = useRouter();
  const queryScreen = router.query.screen;
  const screen: Screen =
    SCREENS.find((option) => option.value === queryScreen)?.value ?? 'members';

  return (
    <AppShell
      variant="admin"
      clubId="1"
      clubName="당산 배드민턴 클럽"
      items={getNavItems({
        clubId: '1',
        isMember: true,
        isAdmin: true,
        tournamentMenuEnabled: true,
        permissions: ['MEMBERSHIP_FEE', 'PERMISSION_ADMIN'],
      })}
      currentPath={
        screen === 'guest-check'
          ? '/clubs/1/guest/check'
          : screen.startsWith('fee-')
            ? '/clubs/1/membership-fee'
            : screen === 'permissions'
              ? '/clubs/1/permissions'
              : '/clubs/1/members'
      }
      isAuthenticated
      onLogin={() => {}}
      onLogout={() => {}}
    >
      <div className="mb-4 space-y-2 rounded-md border border-dashed border-border p-3">
        <p className="text-footnote text-secondary">
          개발용 미리보기 — 가짜 데이터예요. 눌러도 서버에 보내지 않아요.
        </p>
        <OptionPicker<Screen>
          aria-label="미리 볼 화면"
          options={[...SCREENS]}
          value={screen}
          onChange={(next) =>
            router.replace(`/dev/admin-preview?screen=${next}`)
          }
        />
      </div>

      {screen === 'members' ? (
        <StatusFilterProvider>
          <MembersPreview />
        </StatusFilterProvider>
      ) : screen === 'guest-check' ? (
        <GuestCheckPreview />
      ) : screen === 'fee-process' ? (
        <FeeProcessPreview />
      ) : screen === 'fee-dashboard' ? (
        <FeeDashboardPreview />
      ) : screen === 'fee-leave-requests' ? (
        <FeeLeaveRequestsPreview />
      ) : screen === 'fee-member' ? (
        <MemberFeePreview />
      ) : screen === 'fee-exemption' ? (
        <ExemptionSheetPreview />
      ) : screen === 'member-status-month' ? (
        <MemberStatusMonthPreview />
      ) : screen === 'fee-status-image' ? (
        <FeeStatusImagePreview />
      ) : screen === 'permissions' ? (
        <PermissionsPreview />
      ) : (
        <TablePreview />
      )}
    </AppShell>
  );
}
