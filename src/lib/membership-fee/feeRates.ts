import type { FeeRateSettings } from './transactionClassifier';

/**
 * 그 해의 단가. 없으면 가장 가까운 직전 연도의 단가를 빌려 쓴다.
 * 연초에 새 해 단가를 등록하기 전에 1월 파일을 올려도 막히지 않게 한다.
 */
export function ratesForYear(
  ctx: { ratesByYear: Map<number, FeeRateSettings> },
  year: number
): { rates: FeeRateSettings; fallbackYear: number | null } | null {
  const exact = ctx.ratesByYear.get(year);
  if (exact) return { rates: exact, fallbackYear: null };
  const prior = [...ctx.ratesByYear.keys()]
    .filter((y) => y < year)
    .sort((a, b) => b - a)[0];
  if (prior === undefined) return null;
  return { rates: ctx.ratesByYear.get(prior)!, fallbackYear: prior };
}
