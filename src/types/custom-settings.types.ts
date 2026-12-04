export interface ClubHomeSettings {
  clubOperatingTime?: string;
  clubLocation?: string;
  clubDescription?: string;
}

export interface GuestPageSettings {
  inquiryDescription?: string;
  guestDescription?: string;
}

export interface EmailSettings {
  emailRecipients: string[];
}

export interface SmsSettings {
  smsRecipients: string[];
}

export interface MenuSettings {
  tournamentMenuEnabled: boolean;
  /** 회비를 앱으로 관리하는 클럽인가 (활성 회비 유형이 있음). 조회 응답에만 있다 */
  feeMenuEnabled?: boolean;
}

export interface FeeSettings {
  /** 회원의 내 회비에 보일 입금 계좌 안내. 없으면 null */
  feeBankAccount: string | null;
  /** 휴회 신청 한 번에 신청할 수 있는 최대 개월 수 (1~12) */
  leaveRequestMaxMonths: number;
}

export interface ClubCustomSettings {
  clubHome: ClubHomeSettings;
  guestPage: GuestPageSettings;
  email: EmailSettings;
  sms: SmsSettings;
  menu: MenuSettings;
}
