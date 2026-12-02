import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';

import type {
  PermissionLogItem,
  PermissionMember,
  UpdateMemberAccessInput,
} from '@/types/clubPermission.types';

/** 권한 관리 캐시 키의 앞부분. 저장하면 [키, clubId]로 비운다 */
export const PERMISSIONS_KEY = 'clubPermissions';

export function usePermissionMembers(clubId: string) {
  return useQuery<PermissionMember[]>({
    queryKey: [PERMISSIONS_KEY, clubId, 'members'],
    queryFn: async () => {
      const response = await axios.get(`/api/clubs/${clubId}/permissions`);
      return response.data.data.members;
    },
    enabled: !!clubId,
  });
}

export function usePermissionCandidates(clubId: string, query: string) {
  return useQuery<PermissionMember[]>({
    queryKey: [PERMISSIONS_KEY, clubId, 'candidates', query],
    queryFn: async () => {
      const response = await axios.get(
        `/api/clubs/${clubId}/permissions/candidates`,
        { params: { q: query } }
      );
      return response.data.data.candidates;
    },
    enabled: !!clubId,
  });
}

export function usePermissionLogs(clubId: string, clubMemberId: number | null) {
  return useQuery<PermissionLogItem[]>({
    queryKey: [PERMISSIONS_KEY, clubId, 'logs', clubMemberId],
    queryFn: async () => {
      const response = await axios.get(
        `/api/clubs/${clubId}/permissions/${clubMemberId}/logs`
      );
      return response.data.data.logs;
    },
    enabled: !!clubId && clubMemberId != null,
  });
}

export function useUpdateMemberAccess(clubId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      clubMemberId,
      input,
    }: {
      clubMemberId: number;
      input: UpdateMemberAccessInput;
    }) => {
      try {
        const response = await axios.put(
          `/api/clubs/${clubId}/permissions/${clubMemberId}`,
          input
        );
        return response.data.data.member as PermissionMember;
      } catch (err: unknown) {
        if (axios.isAxiosError(err) && err.response?.data?.error) {
          throw new Error(err.response.data.error);
        }
        throw err;
      }
    },
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: [PERMISSIONS_KEY, clubId] }),
        // 자기 자신을 고쳤을 때 메뉴와 화면 가드가 바로 바뀌도록 내 회원 정보도 비운다 (useClubMember 키)
        queryClient.invalidateQueries({ queryKey: ['clubMember', clubId] }),
      ]),
  });
}
