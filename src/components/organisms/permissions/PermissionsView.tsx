import { Check, Plus } from 'lucide-react';

import { Button } from '@/components/atoms/buttons/Button';
import { StatusChip } from '@/components/atoms/StatusChip';
import { EmptyState } from '@/components/molecules/EmptyState';
import { Column, DataTable } from '@/components/organisms/table/DataTable';
import { Toolbar } from '@/components/organisms/table/Toolbar';

import {
  CLUB_PERMISSION_LABELS,
  CLUB_PERMISSIONS,
  ClubPermission,
} from '@/constants/clubPermissions';
import { memberStatusLabel } from '@/constants/memberStatus';
import type { PermissionMember } from '@/types/clubPermission.types';
import { Role, Status } from '@/types/enums';

interface PermissionsViewProps {
  members: PermissionMember[];
  isLoading: boolean;
  /** 목록을 불러오지 못했을 때. 빈 목록 안내 대신 오류 안내를 보여 준다 */
  isError?: boolean;
  onSelect: (member: PermissionMember) => void;
  onAdd: () => void;
}

function Mark() {
  return <Check aria-label="있음" className="h-4 w-4 text-primary" />;
}

function StatusBadge({ status }: { status: string }) {
  if (status === Status.APPROVED) return null;
  return (
    <StatusChip domain="member" status={status}>
      {memberStatusLabel(status)}
    </StatusChip>
  );
}

const areaNames = (member: PermissionMember) =>
  member.permissions.map((p) => CLUB_PERMISSION_LABELS[p]).join(', ');

const columns: Column<PermissionMember>[] = [
  {
    key: 'name',
    header: '이름',
    cell: (m) => (
      <span className="inline-flex items-center gap-2">
        {m.name ?? '(이름 없음)'}
        <StatusBadge status={m.status} />
      </span>
    ),
  },
  { key: 'position', header: '직책', cell: (m) => m.position ?? '' },
  {
    key: 'admin',
    header: '관리자',
    cell: (m) => (m.role === Role.ADMIN ? <Mark /> : null),
  },
  ...CLUB_PERMISSIONS.map(
    (permission: ClubPermission): Column<PermissionMember> => ({
      key: permission,
      header: CLUB_PERMISSION_LABELS[permission],
      cell: (m) => (m.permissions.includes(permission) ? <Mark /> : null),
    })
  ),
];

/** 권한 관리의 그리는 부분. PC에서는 표, 휴대폰에서는 리스트. */
export function PermissionsView({
  members,
  isLoading,
  isError = false,
  onSelect,
  onAdd,
}: PermissionsViewProps) {
  return (
    <>
      <Toolbar
        summary={isLoading || isError ? undefined : `총 ${members.length}명`}
        actions={
          <Button size="sm" onClick={onAdd}>
            <Plus aria-hidden className="mr-1 h-4 w-4" />
            사람 추가
          </Button>
        }
      />
      {isError ? (
        <EmptyState title="목록을 불러오지 못했습니다" />
      ) : (
        <DataTable
          aria-label="권한 관리"
          rows={members}
          rowKey={(m) => m.clubMemberId}
          columns={columns}
          list={{
            title: (m) => m.name ?? '(이름 없음)',
            subtitle: (m) =>
              [m.position, areaNames(m)].filter(Boolean).join(' · '),
            trailing: (m) => <StatusBadge status={m.status} />,
          }}
          onRowClick={onSelect}
          empty={
            isLoading
              ? '불러오는 중이에요.'
              : '직책이나 권한을 가진 사람이 없습니다.'
          }
        />
      )}
    </>
  );
}
