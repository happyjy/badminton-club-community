import { ReactNode } from 'react';

import { toast } from 'react-hot-toast';

import { Button } from '@/components/atoms/buttons/Button';
import { StatusChip } from '@/components/atoms/StatusChip';
import { EmptyState } from '@/components/molecules/EmptyState';
import { ListGroup } from '@/components/molecules/list/ListGroup';
import { ListRow } from '@/components/molecules/list/ListRow';
import { OptionPicker } from '@/components/molecules/OptionPicker';

import type {
  FeeHistoryLeave,
  FeeHistoryMonth,
  FeeHistoryPayment,
  MemberFeeHistory,
} from '@/types/membership-fee.types';

import {
  formatAsOf,
  formatDepositDate,
  formatMonthlyFee,
  formatUnpaidSummary,
  MONTH_STATUS_LABEL,
  visibleMonths,
} from './memberFeeHistoryDisplay';

interface MemberFeeHistoryViewProps {
  history: MemberFeeHistory;
  onChangeYear: (year: number) => void;
  /** 휴회 묶음을 그릴지. 회원 상세는 자기 휴회 섹션이 있어 그리지 않는다 */
  showLeaves: boolean;
  /** 계좌가 있고 회비 대상이면 요약 아래에 "입금 안내"를 그린다 (내 회비) */
  showDepositGuide?: boolean;
  /** 주면 기본 휴회 묶음 대신 이것을 그린다. 회비 대상 아님 안내 아래에도 그린다 */
  leavesSlot?: ReactNode;
}

const won = (amount: number) => `${amount.toLocaleString('ko-KR')}원`;
const ym = (year: number, month: number) =>
  `${year}.${String(month).padStart(2, '0')}`;

/** 한 납부의 한 줄: "25,000원 · 5월 1일 입금 · 입금자 OOO · 부부" */
function paymentLine(
  year: number,
  month: FeeHistoryMonth,
  payment: FeeHistoryPayment
) {
  const parts = [won(payment.amount)];
  if (payment.transactionDate) {
    parts.push(`${formatDepositDate(payment.transactionDate, year)} 입금`);
  } else {
    parts.push('직접 추가');
    if (payment.manualReason) parts.push(payment.manualReason);
  }
  if (payment.depositorName) parts.push(`입금자 ${payment.depositorName}`);
  if (month.isCouple) parts.push('부부');
  if (month.status === 'LEAVE' || month.status === 'NONE') {
    parts.push('의무 없는 달에 낸 회비');
  }
  if (month.status === 'EXEMPT') parts.push('면제 달에 낸 회비');
  return parts.join(' · ');
}

function leaveLabel(leave: FeeHistoryLeave) {
  const end =
    leave.endYear != null && leave.endMonth != null
      ? ym(leave.endYear, leave.endMonth)
      : '미정';
  const range = `${ym(leave.startYear, leave.startMonth)} ~ ${end}`;
  return leave.reason ? `${range} · ${leave.reason}` : range;
}

/** 계좌를 클립보드에 복사하고 알린다. 못 쓰는 환경이면 실패를 알린다 */
async function copyAccount(account: string) {
  try {
    await navigator.clipboard.writeText(account);
    toast.success('계좌를 복사했어요');
  } catch {
    toast.error('계좌를 복사하지 못했어요');
  }
}

/**
 * 회원 한 명의 한 해 납부 이력. 내 회비(회원)와 회원 상세(임원)가 같이 쓴다.
 * 칸 상태는 대시보드와 같은 계산(memberYearStatus)에서 온다.
 */
export function MemberFeeHistoryView({
  history,
  onChangeYear,
  showLeaves,
  showDepositGuide = false,
  leavesSlot,
}: MemberFeeHistoryViewProps) {
  if (history.member.feeExcluded) {
    return (
      <div className="space-y-6">
        <EmptyState
          title="회비 대상이 아니에요"
          className="rounded-md bg-surface"
        />
        {leavesSlot}
      </div>
    );
  }

  const account = showDepositGuide ? history.feeBankAccount : null;

  const monthlyFee = formatMonthlyFee(history.summary.monthlyFee);
  const months = visibleMonths(history.months);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 px-4">
        <p className="text-footnote text-secondary">
          {formatAsOf(history.asOf)}
        </p>
        <OptionPicker
          aria-label="연도"
          align="right"
          options={history.years.map((year) => ({
            value: String(year),
            label: `${year}년`,
          }))}
          value={String(history.year)}
          onChange={(value) => onChangeYear(Number(value))}
        />
      </div>

      <ListGroup>
        <ListRow title={formatUnpaidSummary(history.year, history.summary)} />
        {monthlyFee && <ListRow title="월 회비" subtitle={monthlyFee} />}
      </ListGroup>

      {account && (
        <ListGroup
          label="입금 안내"
          footer={
            <>
              <span className="block">입금자명은 본인 실명으로 해 주세요.</span>
              <span className="block">
                다른 사람 이름으로 냈다면 재무님께 알려 주세요.
              </span>
            </>
          }
        >
          <ListRow
            // 계좌는 잘리면 안 되므로 줄 제목의 말줄임을 풀고 줄바꿈을 허용한다
            title={
              <span className="block whitespace-normal break-keep [overflow-wrap:anywhere]">
                {account}
              </span>
            }
            trailing={
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => void copyAccount(account)}
              >
                복사
              </Button>
            }
          />
        </ListGroup>
      )}

      {history.pendingDeposits.length > 0 && (
        <ListGroup label="확인 중인 입금">
          {history.pendingDeposits.map((deposit) => (
            <ListRow
              key={`${deposit.transactionDate}-${deposit.amount}`}
              title={`${formatDepositDate(deposit.transactionDate, history.year)} 입금 · ${won(deposit.amount)}`}
              trailing={
                <span className="text-footnote text-secondary">
                  재무님 확인 중
                </span>
              }
            />
          ))}
        </ListGroup>
      )}

      <ListGroup label={`${history.year}년 납부 이력`}>
        {months.length === 0 && (
          <ListRow title="이 해에는 회비를 낼 달이 없어요" />
        )}
        {months.map((month) => {
          const lines = [
            ...(month.status === 'LEAVE' && month.leaveReason
              ? [month.leaveReason]
              : []),
            ...month.payments.map((payment) =>
              paymentLine(history.year, month, payment)
            ),
          ];
          return (
            <ListRow
              key={month.month}
              title={`${month.month}월`}
              subtitle={
                lines.length > 0
                  ? lines.map((line, index) => (
                      <span key={index} className="block">
                        {line}
                      </span>
                    ))
                  : undefined
              }
              trailing={
                <span className="flex items-center gap-2">
                  {month.status === 'PARTIAL' && month.shortfall != null && (
                    <span className="text-footnote text-secondary">
                      부족 {won(month.shortfall)}
                    </span>
                  )}
                  <StatusChip domain="feeMonth" status={month.status}>
                    {MONTH_STATUS_LABEL[month.status]}
                  </StatusChip>
                </span>
              }
            />
          );
        })}
      </ListGroup>

      {leavesSlot !== undefined
        ? leavesSlot
        : showLeaves &&
          history.leaves.length > 0 && (
            <ListGroup label="휴회">
              {history.leaves.map((leave) => (
                <ListRow
                  key={`${leave.startYear}-${leave.startMonth}`}
                  title={leaveLabel(leave)}
                />
              ))}
            </ListGroup>
          )}
    </div>
  );
}

export default MemberFeeHistoryView;
