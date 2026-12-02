import { useEffect, useState } from 'react';

import { Button } from '@/components/atoms/buttons/Button';
import { Checkbox } from '@/components/atoms/inputs/Checkbox';
import { Select } from '@/components/atoms/inputs/Select';
import { FormField } from '@/components/molecules/form/FormField';
import { formatPermissionLog } from '@/components/organisms/permissions/permissionLogDisplay';
import { useChoice } from '@/components/organisms/sheet/ConfirmProvider';
import { Sheet } from '@/components/organisms/sheet/Sheet';

import {
  CLUB_PERMISSION_LABELS,
  CLUB_PERMISSIONS,
  ClubPermission,
  CLUB_POSITIONS,
  isClubPosition,
  normalizePermissions,
  POSITION_DEFAULTS,
} from '@/constants/clubPermissions';
import type {
  PermissionLogItem,
  PermissionMember,
  UpdateMemberAccessInput,
} from '@/types/clubPermission.types';
import { Role } from '@/types/enums';

interface PermissionEditSheetProps {
  /** null이면 닫힘 */
  member: PermissionMember | null;
  logs: PermissionLogItem[];
  saving: boolean;
  onClose: () => void;
  onSave: (input: UpdateMemberAccessInput) => void;
}

/** 한 사람의 직책·관리자·영역을 바꾸는 시트 */
export function PermissionEditSheet({
  member,
  logs,
  saving,
  onClose,
  onSave,
}: PermissionEditSheetProps) {
  const choose = useChoice();
  const [position, setPosition] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [permissions, setPermissions] = useState<ClubPermission[]>([]);
  const [filledByDefault, setFilledByDefault] = useState(false);

  const memberId = member?.clubMemberId;
  useEffect(() => {
    if (!member) return;
    setPosition(member.position ?? '');
    setIsAdmin(member.role === Role.ADMIN);
    setPermissions(normalizePermissions(member.permissions));
    setFilledByDefault(false);
    // 사람이 바뀔 때만 다시 채운다. 저장 뒤 목록이 새로 와도 입력을 덮지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId]);

  const positionOptions = [...CLUB_POSITIONS] as string[];
  const current = member?.position;
  if (current && !isClubPosition(current)) positionOptions.push(current);

  const changePosition = (next: string) => {
    setPosition(next);
    if (isClubPosition(next)) {
      const defaults = POSITION_DEFAULTS[next];
      setIsAdmin(defaults.isAdmin);
      setPermissions([...defaults.permissions]);
      setFilledByDefault(true);
    } else {
      setFilledByDefault(false);
    }
  };

  const togglePermission = (permission: ClubPermission, checked: boolean) =>
    setPermissions((prev) =>
      normalizePermissions(
        checked ? [...prev, permission] : prev.filter((p) => p !== permission)
      )
    );

  const handleSave = async () => {
    if (!member) return;
    let nextPermissions = permissions;
    if (member.role === Role.ADMIN && !isAdmin && permissions.length > 0) {
      const choice = await choose({
        title: '영역 권한도 함께 뺄까요?',
        confirmLabel: '함께 빼기',
        cancelLabel: '관리자만 해제',
      });
      // 닫기만 한 것(null)은 어느 쪽도 고르지 않았으니 저장하지 않는다.
      if (choice === null) return;
      if (choice === 'confirm') nextPermissions = [];
    }
    onSave({
      position: position || null,
      isAdmin,
      permissions: nextPermissions,
    });
  };

  return (
    <Sheet
      open={member !== null}
      onClose={onClose}
      title={member?.name ?? '권한'}
      footer={
        <Button
          className="w-full"
          pending={saving}
          onClick={() => void handleSave()}
        >
          저장
        </Button>
      }
    >
      {member && (
        <div className="space-y-4">
          <div className="space-y-1">
            <FormField label="직책">
              <Select
                value={position}
                placeholder="직책 없음"
                options={positionOptions.map((p) => ({ value: p, label: p }))}
                onChange={(e) => changePosition(e.target.value)}
              />
            </FormField>
            {filledByDefault && (
              <p className="text-footnote text-secondary">
                직책 기본 권한으로 채웠습니다
              </p>
            )}
          </div>

          <label className="flex min-h-11 items-center text-body text-primary">
            <Checkbox
              checked={isAdmin}
              onChange={(e) => setIsAdmin(e.target.checked)}
            />
            관리자
          </label>

          <fieldset className="space-y-1">
            <legend className="text-footnote text-secondary">영역</legend>
            {CLUB_PERMISSIONS.map((permission) => (
              <label
                key={permission}
                className="flex min-h-11 items-center text-body text-primary"
              >
                <Checkbox
                  checked={permissions.includes(permission)}
                  onChange={(e) =>
                    togglePermission(permission, e.target.checked)
                  }
                />
                {CLUB_PERMISSION_LABELS[permission]}
              </label>
            ))}
          </fieldset>

          <section className="space-y-1">
            <h3 className="text-footnote text-secondary">변경 기록</h3>
            {logs.length > 0 ? (
              <ul className="space-y-1">
                {logs.map((log) => (
                  <li key={log.id} className="text-callout text-primary">
                    {formatPermissionLog(log)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-callout text-secondary">기록이 없습니다</p>
            )}
          </section>
        </div>
      )}
    </Sheet>
  );
}
