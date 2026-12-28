import ExcelJS from 'exceljs';

import {
  buildFeeStatusSheet,
  CELL_FILL,
  FEE_STATUS_LEGEND,
  type FeeStatusSheetRow,
  HEADER_FILL,
  INK,
  PAPER,
  shortfallText,
} from './feeStatusSheet';
import { type MemberYearStatus } from './memberYearStatus';
import { type BankFeeNotes, type MonthlyFeeSummary } from './monthlyFeeSummary';

/**
 * 연간 월회비 납부현황표를 엑셀로 만든다.
 * 재무가 손으로 만들어 온 표(제목·반영일·범례·NO/성명/1~12월/비고)와 같은 모양이다.
 * 줄 순서·비고·칸 색은 이미지 내보내기와 같이 쓰는 `feeStatusSheet`에서 온다.
 */

export { CELL_FILL };

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

// 열: A=NO, B=성명, C~N=1~12월, O=비고
const NO_COLUMN = 1;
const NAME_COLUMN = 2;
const FIRST_MONTH_COLUMN = 3;
const NOTE_COLUMN = 15;
const TITLE_ROW = 1;
const AS_OF_ROW = 2;
const LEGEND_ROW = 3;
const HEADER_ROW = 4;
const FIRST_DATA_ROW = 5;

const solid = (argb: string): ExcelJS.FillPattern => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb },
});
const thin: Partial<ExcelJS.Border> = { style: 'thin' };
const medium: Partial<ExcelJS.Border> = { style: 'medium' };
const box = (
  bottom: Partial<ExcelJS.Border> = thin
): Partial<ExcelJS.Borders> => ({
  top: thin,
  left: thin,
  right: thin,
  bottom,
});
const center: Partial<ExcelJS.Alignment> = {
  horizontal: 'center',
  vertical: 'middle',
};

function writeMemberRow(row: ExcelJS.Row, member: FeeStatusSheetRow) {
  const bottom = member.thickBottom ? medium : thin;
  row.getCell(NO_COLUMN).value = member.no;
  row.getCell(NAME_COLUMN).value = member.name;
  if (member.remark) row.getCell(NOTE_COLUMN).value = member.remark;

  member.cells.forEach((status, index) => {
    const cell = row.getCell(FIRST_MONTH_COLUMN + index);
    if (status !== 'FUTURE') cell.fill = solid(CELL_FILL[status]);
    const remaining = member.shortfalls[index];
    if (status === 'PARTIAL' && remaining != null) {
      cell.value = shortfallText(remaining);
      cell.font = { size: 9, color: { argb: INK } };
      cell.alignment = center;
    }
    cell.border = box(bottom);
  });

  for (const column of [NO_COLUMN, NAME_COLUMN, NOTE_COLUMN]) {
    const cell = row.getCell(column);
    cell.border = box(bottom);
    cell.alignment = center;
  }
  row.getCell(NOTE_COLUMN).font = { size: 9 };
}

const asOfText = (asOf: Date) =>
  `반영일 : ${asOf.getFullYear()}.${asOf.getMonth() + 1}.${asOf.getDate()}`;

export async function buildFeeStatusWorkbook(params: {
  year: number;
  /** 반영일 (내보낸 날) */
  asOf: Date;
  rows: MemberYearStatus[];
  /** 있으면 두 번째 시트 「{연도}년 월별 회비」를 더한다 */
  monthly?: MonthlyFeeSummary;
}): Promise<Buffer> {
  const { year, asOf, rows, monthly } = params;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(`${year}년 납부현황`, {
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      // 쪽마다 범례와 머리글을 반복한다
      printTitlesRow: `${LEGEND_ROW}:${HEADER_ROW}`,
      horizontalCentered: true,
    },
    headerFooter: { oddFooter: '&C- &P -' },
  });
  sheet.columns = [
    { width: 6 },
    { width: 9 },
    ...MONTHS.map(() => ({ width: 6.5 })),
    { width: 10 },
  ];

  sheet.mergeCells(TITLE_ROW, NO_COLUMN, TITLE_ROW, NOTE_COLUMN);
  const title = sheet.getCell(TITLE_ROW, NO_COLUMN);
  title.value = `${year}년 월회비 납부현황`;
  title.font = { size: 20, bold: true };
  title.alignment = center;
  sheet.getRow(TITLE_ROW).height = 40;

  const asOfCell = sheet.getCell(AS_OF_ROW, NOTE_COLUMN);
  asOfCell.value = asOfText(asOf);
  asOfCell.font = { bold: true };
  asOfCell.alignment = { horizontal: 'right' };

  // 범례: 표의 오른쪽 끝에 맞춰 "이름 + 색칸"을 범례 개수만큼 둔다
  const legendStart = NOTE_COLUMN - FEE_STATUS_LEGEND.length * 2 + 1;
  FEE_STATUS_LEGEND.forEach(({ label, status }, index) => {
    const labelCell = sheet.getCell(LEGEND_ROW, legendStart + index * 2);
    labelCell.value = label;
    labelCell.alignment = { horizontal: 'right', vertical: 'middle' };
    const colorCell = sheet.getCell(LEGEND_ROW, legendStart + index * 2 + 1);
    colorCell.fill = solid(CELL_FILL[status]);
  });

  const header = sheet.getRow(HEADER_ROW);
  header.values = [
    'NO',
    '성명',
    ...MONTHS.map((month) => `${month}월`),
    '비고',
  ];
  header.eachCell((cell) => {
    cell.fill = solid(HEADER_FILL);
    cell.font = { bold: true, color: { argb: PAPER } };
    cell.alignment = center;
    cell.border = box();
  });

  // 활동 회원(직책 있는 회원 먼저) → 탈퇴 회원
  let rowNumber = FIRST_DATA_ROW;
  for (const member of buildFeeStatusSheet(rows)) {
    writeMemberRow(sheet.getRow(rowNumber++), member);
  }

  if (monthly) writeMonthlyFeeSheet(workbook, { year, asOf, summary: monthly });

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

// ── 월별 회비 시트 ─────────────────────────────────────────────
// 설계: docs/superpowers/specs/2026-12-29-monthly-fee-sheet-design.md §5.1

/** 걷힘 확인용 표의 열 수. 제목 병합도 이 폭이다 */
const MONTHLY_COLUMNS = 6;
const BANK_COLUMNS = 5;
const AMOUNT_FORMAT = '#,##0';
const won = (amount: number) => amount.toLocaleString('ko-KR');

/** 머리글 줄. 「납부현황」의 머리글과 같은 색·테두리를 쓴다 */
function writeHeader(row: ExcelJS.Row, labels: string[]) {
  row.values = labels;
  row.eachCell((cell) => {
    cell.fill = solid(HEADER_FILL);
    cell.font = { bold: true, color: { argb: PAPER } };
    cell.alignment = { ...center, wrapText: true };
    cell.border = box();
  });
}

/** 달·합계 줄. values가 null이면 달 이름만 쓴다 (반영일 뒤의 달) */
function writeAmountRow(
  row: ExcelJS.Row,
  columns: number,
  label: string,
  values: (number | null)[] | null,
  bottom: Partial<ExcelJS.Border> = thin
) {
  const labelCell = row.getCell(1);
  labelCell.value = label;
  labelCell.alignment = center;
  values?.forEach((value, index) => {
    const cell = row.getCell(index + 2);
    cell.value = value;
    if (value != null) cell.numFmt = AMOUNT_FORMAT;
    cell.alignment = { horizontal: 'right', vertical: 'middle' };
  });
  for (let column = 1; column <= columns; column++) {
    row.getCell(column).border = box(bottom);
  }
}

function sectionTitle(row: ExcelJS.Row, text: string) {
  const cell = row.getCell(1);
  cell.value = text;
  cell.font = { bold: true, size: 12 };
}

function bankNoteLines(year: number, notes: BankFeeNotes): string[] {
  const lines: string[] = [];
  if (notes.prepaidFromLastYear > 0) {
    lines.push(
      `· ${year - 1}년에 미리 받은 ${year}년 몫: ${won(notes.prepaidFromLastYear)}원`
    );
  }
  if (notes.manual.count > 0) {
    lines.push(
      `· 통장 밖에서 직접 추가한 회비: ${notes.manual.count}건 ${won(notes.manual.amount)}원`
    );
  }
  if (notes.unconfirmed.count > 0) {
    lines.push(
      `· 아직 확정하지 않은 입금: ${notes.unconfirmed.count}건 ${won(notes.unconfirmed.amount)}원 (회비가 아닌 입금도 섞여 있을 수 있습니다)`
    );
  }
  if (notes.unassignedOverpay > 0) {
    lines.push(`· 달에 넣지 않은 초과 금액: ${won(notes.unassignedOverpay)}원`);
  }
  return lines;
}

const sum = <T>(items: (T | null)[], pick: (item: T) => number) =>
  items.reduce((total, item) => total + (item ? pick(item) : 0), 0);

/**
 * 두 번째 시트. 결산용 표(통장에 들어온 날 기준)와 걷힘 확인용 표(그 달 몫 기준).
 * 회원 이름은 싣지 않는다. 이름별 내역은 「납부현황」 시트가 맡는다.
 */
function writeMonthlyFeeSheet(
  workbook: ExcelJS.Workbook,
  params: { year: number; asOf: Date; summary: MonthlyFeeSummary }
) {
  const { year, asOf, summary } = params;
  const sheet = workbook.addWorksheet(`${year}년 월별 회비`, {
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
    },
  });
  sheet.columns = [
    { width: 8 },
    ...Array.from({ length: MONTHLY_COLUMNS - 1 }, () => ({ width: 21 })),
  ];

  sheet.mergeCells(TITLE_ROW, 1, TITLE_ROW, MONTHLY_COLUMNS);
  const title = sheet.getCell(TITLE_ROW, 1);
  title.value = `${year}년 월별 회비`;
  title.font = { size: 20, bold: true };
  title.alignment = center;
  sheet.getRow(TITLE_ROW).height = 40;

  const asOfCell = sheet.getCell(AS_OF_ROW, MONTHLY_COLUMNS);
  asOfCell.value = asOfText(asOf);
  asOfCell.font = { bold: true };
  asOfCell.alignment = { horizontal: 'right' };

  // 결산용 표
  let rowNumber = AS_OF_ROW + 2;
  sectionTitle(
    sheet.getRow(rowNumber++),
    '결산용 — 통장에 들어온 날 기준 (회비만)'
  );
  writeHeader(sheet.getRow(rowNumber++), [
    '달',
    '통장에 들어온 회비',
    '이번 달 회비',
    '밀린 회비',
    '미리 낸 회비',
  ]);
  summary.bank.forEach((month, index) => {
    writeAmountRow(
      sheet.getRow(rowNumber++),
      BANK_COLUMNS,
      `${index + 1}월`,
      month && [month.total, month.current, month.arrears, month.advance]
    );
  });
  const bankTotal = sheet.getRow(rowNumber++);
  writeAmountRow(
    bankTotal,
    BANK_COLUMNS,
    '합계',
    [
      sum(summary.bank, (m) => m.total),
      sum(summary.bank, (m) => m.current),
      sum(summary.bank, (m) => m.arrears),
      sum(summary.bank, (m) => m.advance),
    ],
    medium
  );
  bankTotal.font = { bold: true };
  for (const line of bankNoteLines(year, summary.bankNotes)) {
    const cell = sheet.getRow(rowNumber++).getCell(1);
    cell.value = line;
    cell.font = { size: 9 };
  }

  // 걷힘 확인용 표
  rowNumber += 1;
  sectionTitle(sheet.getRow(rowNumber++), '걷힘 확인용 — 그 달 몫 기준');
  writeHeader(sheet.getRow(rowNumber++), [
    '달',
    '내야 하는 회원',
    '받아야 할 돈',
    '받은 돈',
    '덜 받은 돈(남은 회원)',
    '덜 받은 돈(탈퇴 회원)',
  ]);
  summary.collection.forEach((month, index) => {
    const row = sheet.getRow(rowNumber++);
    writeAmountRow(
      row,
      MONTHLY_COLUMNS,
      `${index + 1}월`,
      month && [
        month.members,
        month.due,
        month.received,
        month.shortStaying,
        month.shortLeft,
      ]
    );
    // 회원 수는 금액이 아니다
    if (month) row.getCell(2).numFmt = '0';
  });
  const collectionTotal = sheet.getRow(rowNumber++);
  writeAmountRow(
    collectionTotal,
    MONTHLY_COLUMNS,
    '합계',
    [
      null,
      sum(summary.collection, (m) => m.due),
      sum(summary.collection, (m) => m.received),
      sum(summary.collection, (m) => m.shortStaying),
      sum(summary.collection, (m) => m.shortLeft),
    ],
    medium
  );
  collectionTotal.font = { bold: true };
  const annualDiscount = sum(summary.collection, (m) => m.annualDiscount);
  if (annualDiscount > 0) {
    const cell = sheet.getRow(rowNumber++).getCell(1);
    cell.value = `· 연납 회원도 월 회비로 세었습니다. 실제로 받은 돈은 연납 할인분 ${won(annualDiscount)}원만큼 적습니다`;
    cell.font = { size: 9 };
  }
}
