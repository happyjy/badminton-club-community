import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@/lib/prisma', () => ({
  prisma: { clubMember: { findUnique: jest.fn() } },
}));

import { prisma } from '@/lib/prisma';

import {
  ClubAuthError,
  requireActiveClubMember,
  requireClubAdmin,
  requireClubAdminOrPermission,
  authorizeClubPermission,
  requireClubMember,
  requireClubPermission,
} from './clubAuth';

type MemberRow = {
  id: number;
  role: string;
  status: string;
  name: string | null;
  permissions: string[];
} | null;

const findUnique = prisma.clubMember.findUnique as unknown as jest.Mock<
  () => Promise<MemberRow>
>;

const APPROVED_MEMBER = {
  id: 10,
  role: 'MEMBER',
  status: 'APPROVED',
  name: '홍길동',
  permissions: [],
};

describe('requireClubMember', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('승인된 회원이면 컨텍스트를 반환한다', async () => {
    findUnique.mockResolvedValue(APPROVED_MEMBER);
    await expect(requireClubMember(1, 2)).resolves.toEqual(APPROVED_MEMBER);
  });

  it('클럽 멤버가 아니면 403', async () => {
    findUnique.mockResolvedValue(null);
    await expect(requireClubMember(1, 2)).rejects.toMatchObject({
      status: 403,
    });
  });

  it('휴가 중인 회원도 회원 기능을 쓸 수 있다', async () => {
    findUnique.mockResolvedValue({ ...APPROVED_MEMBER, status: 'ON_LEAVE' });
    await expect(requireClubMember(1, 2)).resolves.toMatchObject({
      status: 'ON_LEAVE',
    });
  });

  it.each(['REJECTED', 'LEFT'])('%s 회원이면 403', async (status) => {
    findUnique.mockResolvedValue({ ...APPROVED_MEMBER, status });
    await expect(requireClubMember(1, 2)).rejects.toMatchObject({
      status: 403,
    });
  });

  it('승인 대기중이면 403', async () => {
    findUnique.mockResolvedValue({ ...APPROVED_MEMBER, status: 'PENDING' });
    await expect(requireClubMember(1, 2)).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe('requireActiveClubMember', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each(['APPROVED', 'ON_LEAVE'])(
    '%s 회원이면 컨텍스트를 반환한다',
    async (status) => {
      findUnique.mockResolvedValue({ ...APPROVED_MEMBER, status });
      await expect(requireActiveClubMember(1, 2)).resolves.toMatchObject({
        status,
      });
    }
  );

  it.each(['PENDING', 'REJECTED', 'LEFT'])(
    '%s 회원이면 403',
    async (status) => {
      findUnique.mockResolvedValue({ ...APPROVED_MEMBER, status });
      await expect(requireActiveClubMember(1, 2)).rejects.toMatchObject({
        status: 403,
      });
    }
  );

  it('클럽 멤버가 아니면 403', async () => {
    findUnique.mockResolvedValue(null);
    await expect(requireActiveClubMember(1, 2)).rejects.toBeInstanceOf(
      ClubAuthError
    );
  });
});

describe('requireClubAdmin', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('휴가 중인 임원은 임원 기능을 쓸 수 없다', async () => {
    findUnique.mockResolvedValue({
      ...APPROVED_MEMBER,
      role: 'ADMIN',
      status: 'ON_LEAVE',
    });
    await expect(requireClubAdmin(1, 2)).rejects.toMatchObject({ status: 403 });
  });

  it('ADMIN이면 컨텍스트를 반환한다', async () => {
    findUnique.mockResolvedValue({ ...APPROVED_MEMBER, role: 'ADMIN' });
    await expect(requireClubAdmin(1, 2)).resolves.toMatchObject({
      role: 'ADMIN',
    });
  });

  it('일반 회원이면 403', async () => {
    findUnique.mockResolvedValue(APPROVED_MEMBER);
    await expect(requireClubAdmin(1, 2)).rejects.toMatchObject({ status: 403 });
  });

  it('ClubAuthError 인스턴스를 던진다', async () => {
    findUnique.mockResolvedValue(APPROVED_MEMBER);
    await expect(requireClubAdmin(1, 2)).rejects.toBeInstanceOf(ClubAuthError);
  });
});

describe('requireClubPermission', () => {
  const FEE = {
    id: 10,
    role: 'MEMBER',
    status: 'APPROVED',
    name: '가나다',
    permissions: ['MEMBERSHIP_FEE'],
  };
  it('관리자가 아니어도 영역이 있으면 통과한다', async () => {
    findUnique.mockResolvedValue(FEE);
    await expect(
      requireClubPermission(1, 2, 'MEMBERSHIP_FEE')
    ).resolves.toMatchObject({ id: 10 });
  });
  it('관리자라도 영역이 없으면 403 권한이 없습니다', async () => {
    findUnique.mockResolvedValue({ ...FEE, role: 'ADMIN', permissions: [] });
    await expect(
      requireClubPermission(1, 2, 'MEMBERSHIP_FEE')
    ).rejects.toMatchObject({ status: 403, message: '권한이 없습니다' });
  });
  it.each(['ON_LEAVE', 'LEFT'])(
    '%s 회원은 영역이 있어도 403',
    async (status) => {
      findUnique.mockResolvedValue({ ...FEE, status });
      await expect(
        requireClubPermission(1, 2, 'MEMBERSHIP_FEE')
      ).rejects.toMatchObject({ status: 403 });
    }
  );
  it('회원이 아니면 403', async () => {
    findUnique.mockResolvedValue(null);
    await expect(
      requireClubPermission(1, 2, 'MEMBERSHIP_FEE')
    ).rejects.toMatchObject({ status: 403 });
  });
});

describe('authorizeClubPermission', () => {
  it('막히면 403 응답을 보내고 null', async () => {
    findUnique.mockResolvedValue(null);
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    await expect(
      authorizeClubPermission(res as never, 1, 2, 'MEMBERSHIP_FEE')
    ).resolves.toBeNull();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      error: '권한이 없습니다',
      status: 403,
    });
  });
});

describe('requireClubAdminOrPermission', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('승인 관리자 통과, 영역 있는 일반 회원 통과, 둘 다 아니면 403', async () => {
    findUnique.mockResolvedValue({ ...APPROVED_MEMBER, role: 'ADMIN' });
    await expect(
      requireClubAdminOrPermission(1, 2, 'MEMBERSHIP_FEE')
    ).resolves.toMatchObject({ id: 10 });

    findUnique.mockResolvedValue({
      ...APPROVED_MEMBER,
      permissions: ['MEMBERSHIP_FEE'],
    });
    await expect(
      requireClubAdminOrPermission(1, 2, 'MEMBERSHIP_FEE')
    ).resolves.toMatchObject({ id: 10 });

    findUnique.mockResolvedValue(APPROVED_MEMBER);
    await expect(
      requireClubAdminOrPermission(1, 2, 'MEMBERSHIP_FEE')
    ).rejects.toMatchObject({ status: 403, message: '권한이 없습니다' });
  });

  it('승인 상태가 아닌 관리자와 비회원은 403', async () => {
    findUnique.mockResolvedValue({
      ...APPROVED_MEMBER,
      role: 'ADMIN',
      status: 'ON_LEAVE',
    });
    await expect(
      requireClubAdminOrPermission(1, 2, 'MEMBERSHIP_FEE')
    ).rejects.toMatchObject({ status: 403 });
    findUnique.mockResolvedValue(null);
    await expect(
      requireClubAdminOrPermission(1, 2, 'MEMBERSHIP_FEE')
    ).rejects.toMatchObject({ status: 403 });
  });
});
