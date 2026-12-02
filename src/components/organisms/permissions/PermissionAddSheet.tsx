import { Input } from '@/components/atoms/inputs/Input';
import { ListGroup } from '@/components/molecules/list/ListGroup';
import { ListRow } from '@/components/molecules/list/ListRow';
import { Sheet } from '@/components/organisms/sheet/Sheet';

import { memberStatusLabel } from '@/constants/memberStatus';
import type { PermissionMember } from '@/types/clubPermission.types';

interface PermissionAddSheetProps {
  open: boolean;
  query: string;
  onChangeQuery: (query: string) => void;
  candidates: PermissionMember[];
  isLoading: boolean;
  onClose: () => void;
  onPick: (member: PermissionMember) => void;
}

/** 이름을 검색해 권한을 줄 사람을 고르는 시트. 고르면 그 사람의 편집 시트로 이어진다. */
export function PermissionAddSheet({
  open,
  query,
  onChangeQuery,
  candidates,
  isLoading,
  onClose,
  onPick,
}: PermissionAddSheetProps) {
  return (
    <Sheet open={open} onClose={onClose} title="사람 추가">
      <div className="space-y-3">
        <Input
          type="search"
          aria-label="이름 검색"
          placeholder="이름 검색"
          value={query}
          onChange={(e) => onChangeQuery(e.target.value)}
        />
        {candidates.length > 0 ? (
          <ListGroup>
            {candidates.map((candidate) => (
              <ListRow
                key={candidate.clubMemberId}
                title={candidate.name ?? '(이름 없음)'}
                subtitle={memberStatusLabel(candidate.status)}
                onClick={() => onPick(candidate)}
              />
            ))}
          </ListGroup>
        ) : (
          <p className="py-6 text-center text-callout text-secondary">
            {isLoading ? '불러오는 중이에요.' : '찾는 사람이 없습니다.'}
          </p>
        )}
      </div>
    </Sheet>
  );
}
