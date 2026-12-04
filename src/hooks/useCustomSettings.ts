import { useQuery } from '@tanstack/react-query';
import axios from 'axios';

import {
  ClubHomeSettings,
  FeeSettings,
  GuestPageSettings,
  MenuSettings,
} from '@/types/custom-settings.types';

// 클럽 홈 설정 조회
export const useClubHomeSettings = (clubId: string) => {
  return useQuery<ClubHomeSettings>({
    queryKey: ['clubHomeSettings', clubId],
    queryFn: async () => {
      const { data } = await axios.get(`/api/clubs/${clubId}/custom/home`);
      return data;
    },
    enabled: !!clubId,
    staleTime: 1000 * 60 * 5, // 5분 동안 데이터를 신선한 상태로 유지
    gcTime: 1000 * 60 * 30, // 30분 동안 캐시 유지
  });
};

// 게스트 페이지 설정 조회
export const useGuestPageSettings = (clubId: string) => {
  return useQuery<GuestPageSettings>({
    queryKey: ['guestPageSettings', clubId],
    queryFn: async () => {
      const { data } = await axios.get(
        `/api/clubs/${clubId}/custom/guest-page`
      );
      return data;
    },
    enabled: !!clubId,
    staleTime: 1000 * 60 * 5, // 5분 동안 데이터를 신선한 상태로 유지
    gcTime: 1000 * 60 * 30, // 30분 동안 캐시 유지
  });
};

// 메뉴 노출 설정 조회
export const useMenuSettings = (clubId: string) => {
  return useQuery<MenuSettings>({
    queryKey: ['menuSettings', clubId],
    queryFn: async () => {
      const { data } = await axios.get(`/api/clubs/${clubId}/custom/menu`);
      return data;
    },
    enabled: !!clubId,
    staleTime: 1000 * 60 * 5, // 5분 동안 데이터를 신선한 상태로 유지
    gcTime: 1000 * 60 * 30, // 30분 동안 캐시 유지
  });
};

// 회비 설정 조회 (임원 전용). 저장 직후 옛 값이 보이지 않게 캐시를 신선하게 두지 않는다
export const useFeeSettings = (clubId: string) => {
  return useQuery<FeeSettings>({
    queryKey: ['feeSettings', clubId],
    queryFn: async () => {
      const { data } = await axios.get(`/api/clubs/${clubId}/custom/fee`);
      return data;
    },
    enabled: !!clubId,
    staleTime: 0,
    gcTime: 1000 * 60 * 30, // 30분 동안 캐시 유지
  });
};
