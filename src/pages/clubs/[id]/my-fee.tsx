import { useState } from 'react';

import { useRouter } from 'next/router';

import { Button } from '@/components/atoms/buttons/Button';
import { MemberFeeHistorySection } from '@/components/organisms/membership-fee/MemberFeeHistorySection';
import { MyLeaveSection } from '@/components/organisms/membership-fee/MyLeaveSection';
import { PageHeader } from '@/components/organisms/PageHeader';

import { useMemberFeeHistory } from '@/hooks/membership-fee/useMemberFeeHistory';

import { AuthProps, withAuth } from '@/lib/withAuth';

/**
 * 회비·휴회: 회원이 자기 납부 이력(몇 월분을 언제 냈는지, 미납, 월 회비)을 본다.
 * 회원 상세의 "납부 이력"과 같은 부품이고, 서버가 본인·임원만 읽게 막는다.
 * 입금 안내(클럽 회비 계좌)와 휴회 신청·취소도 여기서 한다.
 * 휴회 신청은 화면 머리와 아래 휴회 묶음 두 곳에서 같은 시트를 연다.
 */
function MyFeePage({ user }: AuthProps) {
  const router = useRouter();
  const { id: clubId } = router.query;
  const [isLeaveRequestOpen, setIsLeaveRequestOpen] = useState(false);
  // 아래 납부 이력과 같은 쿼리 키(올해)라 요청이 더 생기지 않는다. 회비 대상인지만 본다
  const { data: currentYearHistory } = useMemberFeeHistory(
    typeof clubId === 'string' ? clubId : '',
    user?.id,
    undefined
  );

  if (!user || typeof clubId !== 'string') return null;

  return (
    <>
      <PageHeader
        title="회비·휴회"
        action={
          currentYearHistory &&
          !currentYearHistory.member.feeExcluded && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setIsLeaveRequestOpen(true)}
            >
              휴회 신청
            </Button>
          )
        }
      />
      <MemberFeeHistorySection
        clubId={clubId}
        userId={user.id}
        showLeaves
        showDepositGuide
        renderLeaves={(history) => (
          <MyLeaveSection
            clubId={clubId}
            year={history.year}
            leaves={history.leaves}
            canRequest={!history.member.feeExcluded}
            requestOpen={isLeaveRequestOpen}
            onRequestOpenChange={setIsLeaveRequestOpen}
          />
        )}
      />
    </>
  );
}

export default withAuth(MyFeePage);
