export interface UserPreferences {
  defaultFollowUpDays?: number;
  quickNotes?: string[];
  defaultCallStatus?: string;
}

export interface TeamMember {
  id: string;
  name: string;
  username: string;
  email: string;
  role: 'admin' | 'user';
  daily_call_target: number;
  daily_email_target: number;
  active: boolean;
  preferences?: UserPreferences;
  last_login_at?: string;
  created_at: string;
}

export interface EmailLead {
  id: string;
  dr: string;
  first_name: string;
  last_name: string;
  email: string;
  company_name: string;
  website: string;
  address?: string;
  phone: string;
  lead_status: string;
  assigned_to: string;
  assigned_user_id: string;
  notes: string;
  sequence_name: string;
  last_contacted_at: string;
  created_at: string;
  updated_at: string;
}

export interface CallingLead {
  id: string;
  dr: string;
  first_name: string;
  last_name: string;
  email: string;
  company_name: string;
  website: string;
  address?: string;
  phone: string;
  notes: string;
  work_date: string;
  worked_by: string;
  assigned_to: string;
  assigned_user_id: string;
  follow_up_date: string;
  call_status: string;
  interest_level: 'green' | 'yellow' | 'red' | null;
  vapi_call_id?: string;
  recording_url?: string;
  transcript?: string;
  created_at: string;
  updated_at: string;
}

export interface CallLog {
  id: string;
  calling_lead_id: string;
  worked_by: string;
  work_date: string;
  follow_up_date: string;
  call_status: string;
  notes: string;
  source: string;
  duration: number;
  recording_url: string;
  transcript: string;
  counted_as_production?: number | boolean;
  created_at: string;
}

export interface BucketSummaryItem {
  user_id: string;
  name: string;
  role: 'admin' | 'user';
  email_count: number;
  calling_count: number;
  calling_unworked: number;
  interested_count: number;
}

export interface BucketSummaryResponse {
  buckets: BucketSummaryItem[];
  unassigned: {
    email_count: number;
    calling_count: number;
  };
}

export interface SecurityStatus {
  algorithm: string;
  password_hashing: string;
  session_auth: string;
  key_source: string;
  encrypted_email_leads: number;
  total_email_leads: number;
  encrypted_calling_leads: number;
  total_calling_leads: number;
  total_users: number;
  active_users: number;
}

export interface TeamProductionStat {
  id: string;
  name: string;
  role: string;
  active: boolean;
  daily_call_target: number;
  total_worked: number;
  worked_today: number;
  calls_logged: number;
  interested_or_booked: number;
  callbacks_scheduled: number;
  not_interested: number;
  conversion_rate: number;
}

export interface ProductionAnalytics {
  summary: {
    total_email_leads: number;
    total_calling_leads: number;
    worked_today: number;
    total_worked_in_range: number;
    total_logs_in_range: number;
    interested_or_booked: number;
    follow_ups_due_today: number;
    follow_ups_overdue: number;
  };
  email_statuses: Array<{ status: string; count: number }>;
  call_statuses: Array<{ status: string; count: number }>;
  team_production: TeamProductionStat[];
  daily_trend: Array<{ date: string; worked: number; positive: number }>;
  follow_ups: {
    due_today: CallingLead[];
    overdue: CallingLead[];
  };
  recent_logs: CallLog[];
  email_stats: {
    total_sent: number;
    total_opened: number;
    total_clicked: number;
    total_bounced: number;
  };
}

export interface AppSettings {
  general: {
    companyName: string;
    timezone: string;
  };
  call_statuses: string[];
  lead_statuses: string[];
  smtp: {
    host: string;
    port: string;
    secure: boolean;
    user: string;
    password: string;
    fromName: string;
    hasPassword?: boolean;
  };
  vapi: {
    apiKey: string;
    privateKey: string;
    assistantId: string;
    phoneNumberId: string;
    ngrokUrl: string;
    hasPrivateKey?: boolean;
  };
}
