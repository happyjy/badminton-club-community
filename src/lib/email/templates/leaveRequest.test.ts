import { describe, expect, it } from '@jest/globals';

import { generateLeaveRequestEmailTemplate } from './leaveRequest';

const PARAMS = {
  clubName: '테스트 클럽',
  memberName: '가나다',
  range: '2026.12 ~ 2027.01',
  months: 2,
  reason: '개인 사정',
  paidCount: 1,
  url: 'http://localhost:3000/clubs/1/membership-fee/leave-requests',
};

describe('generateLeaveRequestEmailTemplate', () => {
  it('기간·개월 수·사유·이미 낸 회비·링크를 담는다', () => {
    const html = generateLeaveRequestEmailTemplate(PARAMS);

    expect(html).toContain('2026.12 ~ 2027.01');
    expect(html).toContain('2개월');
    expect(html).toContain('개인 사정');
    expect(html).toContain('이 기간에 이미 낸 회비 1건');
    expect(html).toContain(PARAMS.url);
  });

  it('회원이 쓴 값의 HTML을 이스케이프한다', () => {
    const html = generateLeaveRequestEmailTemplate({
      ...PARAMS,
      clubName: '<i>클럽</i>',
      memberName: '<u>가나다</u>',
      reason: '<b>굵게</b>',
      url: 'http://localhost:3000/a?x="1"&y=2',
    });

    expect(html).toContain('&lt;b&gt;굵게&lt;/b&gt;');
    expect(html).toContain('&lt;u&gt;가나다&lt;/u&gt;');
    expect(html).toContain('&lt;i&gt;클럽&lt;/i&gt;');
    expect(html).not.toContain('<b>굵게</b>');
    expect(html).toContain('x=&quot;1&quot;&amp;y=2');
  });
});
