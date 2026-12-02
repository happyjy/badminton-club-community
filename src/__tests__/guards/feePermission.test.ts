import fs from 'fs';
import path from 'path';

import { describe, expect, it } from '@jest/globals';

const FEE_API_DIR = path.join(
  process.cwd(),
  'src/pages/api/clubs/[id]/membership-fee'
);

/** 폴더 아래의 .ts/.tsx 파일 */
function tsFilesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return tsFilesUnder(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe('회비 API 권한', () => {
  it('회비 API는 ADMIN을 직접 확인하지 않고 회비 정산 영역을 검사한다', () => {
    const offenders = tsFilesUnder(FEE_API_DIR).filter((file) => {
      const code = fs.readFileSync(file, 'utf8');
      return (
        /Role\.ADMIN|'ADMIN'/.test(code) || !code.includes("'MEMBERSHIP_FEE'")
      );
    });
    expect(offenders.map((file) => path.relative(FEE_API_DIR, file))).toEqual(
      []
    );
  });
});
