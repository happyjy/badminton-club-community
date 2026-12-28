/* eslint-disable no-console */
/**
 * 부족(PARTIAL)으로 보이게 될 칸을 뽑는 읽기 전용 점검 스크립트.
 *
 * 출력에 회원 실명이 있으니 저장소·대화에 붙이지 않는다.
 * 사용자가 터미널에서 직접 보고, 밖에는 건수와 금액대만 전한다.
 *
 * DB에 아무것도 쓰지 않는다(조회만). 끝나면 연결을 닫는다.
 * 대시보드와 같은 계산(`loadMemberYearData` → `buildMemberYearStatus`)을 쓴다.
 * 운영 서버와 같은 수를 보려면 운영과 같은 시간대(UTC)로 돌린다(`TZ=UTC`). 의무 시작월 등 일부 월 계산이 프로세스 시간대를 따른다.
 *
 * 실행:
 *   TZ=UTC NODE_PATH=$PWD/node_modules npx tsx -r dotenv/config src/scripts/listShortfallCells.ts 2026
 *   (클럽을 하나로 좁히려면 뒤에 클럽 id를 더한다: ... 2026 1)
 *
 * 출력: 한 줄에 한 칸 — 회원 id · 이름 · 연-월 · 낸 금액 · 남은 금액
 *       끝에 건수와, 연납을 월납으로 저장한 흔적(22,916·22,917원)인 칸의 건수
 */
import { PrismaClient } from '@prisma/client';

import { buildMemberYearStatus } from '../lib/membership-fee/memberYearStatus';
import { loadMemberYearData } from '../lib/membership-fee/memberYearStatusLoader';

const prisma = new PrismaClient();

/** 연납을 월납으로 저장한 흔적의 금액 (275,000 ÷ 12 = 22,916.67) */
const ANNUAL_TRACE_AMOUNTS = [22916, 22917];

async function main() {
  const year = Number(process.argv[2]);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    console.error('사용법: listShortfallCells.ts <연도> [클럽 id]');
    process.exitCode = 1;
    return;
  }
  const clubIdArg = process.argv[3] ? Number(process.argv[3]) : null;

  const clubs = await prisma.club.findMany({
    where: clubIdArg != null ? { id: clubIdArg } : undefined,
    select: { id: true },
    orderBy: { id: 'asc' },
  });

  let total = 0;
  let annualTrace = 0;
  for (const club of clubs) {
    const data = await loadMemberYearData(prisma, club.id, year);
    for (const member of data.members) {
      const status = buildMemberYearStatus(year, member);
      for (let month = 1; month <= 12; month++) {
        if (status.cells[month] !== 'PARTIAL') continue;
        const paid = member.monthlyPaidAmounts?.get(month) ?? 0;
        const remaining = status.shortfalls[month] ?? 0;
        total += 1;
        if (ANNUAL_TRACE_AMOUNTS.includes(paid)) annualTrace += 1;
        console.log(
          [
            member.id,
            member.name ?? '(이름 없음)',
            `${year}-${String(month).padStart(2, '0')}`,
            paid.toLocaleString('ko-KR'),
            remaining.toLocaleString('ko-KR'),
          ].join(' · ')
        );
      }
    }
  }
  console.log(`부족 칸 ${total}건`);
  console.log(
    `그중 낸 금액이 ${ANNUAL_TRACE_AMOUNTS.map((a) =>
      a.toLocaleString('ko-KR')
    ).join('·')}원인 칸 ${annualTrace}건`
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
