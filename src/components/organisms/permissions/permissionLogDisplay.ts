import {
  CLUB_PERMISSION_LABELS,
  CLUB_PERMISSIONS,
} from '@/constants/clubPermissions';
import type { PermissionLogItem } from '@/types/clubPermission.types';

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 한국 시각 기준 "MM/DD" */
function formatDay(iso: string): string {
  const kst = new Date(new Date(iso).getTime() + KST_OFFSET_MS);
  const month = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const day = String(kst.getUTCDate()).padStart(2, '0');
  return `${month}/${day}`;
}

const splitList = (value: string | null): string[] =>
  value ? value.split(',').filter(Boolean) : [];

function describe(log: PermissionLogItem): string {
  if (log.field === 'ROLE') {
    return log.after === 'ADMIN' ? '관리자 지정' : '관리자 해제';
  }
  if (log.field === 'POSITION') {
    return log.after ? `직책 ${log.after}` : '직책 없음';
  }

  const before = splitList(log.before);
  const after = splitList(log.after);
  return CLUB_PERMISSIONS.flatMap((permission) => {
    const was = before.includes(permission);
    const now = after.includes(permission);
    if (was === now) return [];
    return [`${CLUB_PERMISSION_LABELS[permission]} ${now ? '켬' : '끔'}`];
  }).join(' · ');
}

/** "MM/DD 바꾼사람 · 내용". 바꾼 사람이 없으면 "처음 설정" */
export function formatPermissionLog(log: PermissionLogItem): string {
  const actor = log.actorName ?? '처음 설정';
  return `${formatDay(log.createdAt)} ${actor} · ${describe(log)}`;
}
