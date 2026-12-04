import { useState } from 'react';

import { useRouter } from 'next/router';

import { toast } from 'react-hot-toast';

import { PageHeader } from '@/components/organisms/PageHeader';
import { PermissionAddSheet } from '@/components/organisms/permissions/PermissionAddSheet';
import { PermissionEditSheet } from '@/components/organisms/permissions/PermissionEditSheet';
import { PermissionsView } from '@/components/organisms/permissions/PermissionsView';

import {
  usePermissionCandidates,
  usePermissionLogs,
  usePermissionMembers,
  useUpdateMemberAccess,
} from '@/hooks/usePermissions';

import { withAuth } from '@/lib/withAuth';
import type {
  PermissionMember,
  UpdateMemberAccessInput,
} from '@/types/clubPermission.types';
import { checkPermissionAdminPermission } from '@/utils/permissions';

function PermissionsPage() {
  const router = useRouter();
  const clubId = String(router.query.id ?? '');

  const [editing, setEditing] = useState<PermissionMember | null>(null);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');

  const {
    data: members = [],
    isLoading,
    isError,
  } = usePermissionMembers(clubId);
  const { data: candidates = [], isLoading: candidatesLoading } =
    usePermissionCandidates(clubId, query.trim());
  const { data: logs = [] } = usePermissionLogs(
    clubId,
    editing?.clubMemberId ?? null
  );
  const update = useUpdateMemberAccess(clubId);

  const save = (input: UpdateMemberAccessInput) => {
    if (!editing) return;
    update.mutate(
      { clubMemberId: editing.clubMemberId, input },
      {
        onSuccess: () => {
          toast.success('권한을 저장했습니다');
          setEditing(null);
        },
        onError: (error) => toast.error(error.message),
      }
    );
  };

  return (
    <>
      <PageHeader title="권한 관리" />
      <PermissionsView
        members={members}
        isLoading={isLoading}
        isError={isError}
        onSelect={setEditing}
        onAdd={() => setAdding(true)}
      />
      <PermissionAddSheet
        open={adding}
        query={query}
        onChangeQuery={setQuery}
        candidates={candidates}
        isLoading={candidatesLoading}
        onClose={() => setAdding(false)}
        onPick={(member) => {
          setAdding(false);
          setEditing(member);
        }}
      />
      <PermissionEditSheet
        member={editing}
        logs={logs}
        saving={update.isPending}
        onClose={() => setEditing(null)}
        onSave={save}
      />
    </>
  );
}

export default withAuth(PermissionsPage, {
  requireAuth: true,
  checkPermission: checkPermissionAdminPermission,
});
