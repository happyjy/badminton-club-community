import { useEffect, useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { toast } from 'react-hot-toast';

import { Button } from '@/components/atoms/buttons/Button';
import { Input } from '@/components/atoms/inputs/Input';
import { FormField } from '@/components/molecules/form/FormField';

import { MEMBER_FEE_HISTORY_KEY } from '@/hooks/membership-fee/useMemberFeeHistory';
import { useFeeSettings } from '@/hooks/useCustomSettings';

interface FeeSettingsFormProps {
  clubId: string;
}

const MONTHS_RANGE_MESSAGE = '휴회 최대 개월 수는 1~12 사이로 정해주세요';

/** 1~12의 정수 문자열인가. 빈 값·소수·범위 밖은 서버에 보내지 않는다 */
function parseMonths(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const months = Number(trimmed);
  return Number.isInteger(months) && months >= 1 && months <= 12
    ? months
    : null;
}

function FeeSettingsForm({ clubId }: FeeSettingsFormProps) {
  const queryClient = useQueryClient();
  const { data } = useFeeSettings(clubId);
  const [feeBankAccount, setFeeBankAccount] = useState('');
  // 입력 중에는 문자열로 들고 있다가 저장할 때만 숫자로 바꾼다
  const [monthsValue, setMonthsValue] = useState('2');
  const [monthsError, setMonthsError] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!data) return;
    setFeeBankAccount(data.feeBankAccount ?? '');
    setMonthsValue(String(data.leaveRequestMaxMonths));
  }, [data]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const months = parseMonths(monthsValue);
    if (months === null) {
      setMonthsError(MONTHS_RANGE_MESSAGE);
      return;
    }
    setMonthsError(undefined);

    setIsSubmitting(true);
    try {
      await axios.put(`/api/clubs/${clubId}/custom/fee`, {
        feeBankAccount,
        leaveRequestMaxMonths: months,
      });
      // 설정 화면과 회원의 내 회비(계좌 안내)가 바로 새 값을 보이게 한다.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['feeSettings', clubId] }),
        queryClient.invalidateQueries({
          queryKey: [MEMBER_FEE_HISTORY_KEY, clubId],
        }),
      ]);
      toast.success('회비 설정을 저장했습니다');
    } catch (error) {
      console.error('Error saving fee settings:', error);
      const serverMessage = axios.isAxiosError(error)
        ? error.response?.data?.error
        : undefined;
      toast.error(serverMessage ?? '설정 저장에 실패했습니다');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="space-y-1">
        <FormField label="회비 계좌">
          <Input
            value={feeBankAccount}
            onChange={(e) => setFeeBankAccount(e.target.value)}
            placeholder="카카오뱅크 0000-00-0000000 예금주 OOO"
          />
        </FormField>
        <p className="text-footnote text-secondary">
          비우면 회원의 회비·휴회 화면에 입금 안내가 나오지 않아요.
        </p>
      </div>

      <FormField
        label="휴회 신청 — 한 번에 신청할 수 있는 최대 개월 수"
        error={monthsError}
      >
        <Input
          type="number"
          min={1}
          max={12}
          value={monthsValue}
          onChange={(e) => setMonthsValue(e.target.value)}
        />
      </FormField>

      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? '저장 중...' : '저장'}
      </Button>
    </form>
  );
}

export default FeeSettingsForm;
