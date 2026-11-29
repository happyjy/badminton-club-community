export interface LeaveRequestEmailParams {
  clubName: string;
  memberName: string;
  range: string;
  months: number;
  reason: string;
  paidCount: number;
  url: string;
}

/** 회원이 쓴 값이 메일 HTML을 깨지 못하게 한다 */
const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const generateLeaveRequestEmailTemplate = ({
  clubName,
  memberName,
  range,
  months,
  reason,
  paidCount,
  url,
}: LeaveRequestEmailParams) => {
  const tableRows = [
    { label: '신청자', value: memberName },
    { label: '휴회 기간', value: `${range} (${months}개월)` },
    { label: '사유', value: reason },
    { label: '납부 내역', value: `이 기간에 이미 낸 회비 ${paidCount}건` },
  ];

  const tableHTML = tableRows
    .map(
      (row) => `
      <tr>
        <td style="padding: 8px; border: 1px solid #ddd;">${escapeHtml(row.label)}</td>
        <td style="padding: 8px; border: 1px solid #ddd;">${escapeHtml(row.value)}</td>
      </tr>
    `
    )
    .join('');

  return `
    <h2>새로운 휴회 신청</h2>
    <p>${escapeHtml(clubName)}에 새로운 휴회 신청이 접수되었습니다.</p>

    <p>아래 링크에서 신청 내용을 확인해주세요:</p>
    <a href="${escapeHtml(url)}" style="display: inline-block; padding: 10px 20px; background-color: #007bff; color: white; text-decoration: none; border-radius: 5px;">신청 내용 보기</a>

    <h3>신청 내용</h3>
    <table style="border-collapse: collapse; width: 100%; margin-bottom: 20px;">
      <tr style="background-color: #f5f5f5;">
        <th style="padding: 8px; border: 1px solid #ddd; text-align: left;">항목</th>
        <th style="padding: 8px; border: 1px solid #ddd; text-align: left;">내용</th>
      </tr>
      ${tableHTML}
    </table>
  `;
};
