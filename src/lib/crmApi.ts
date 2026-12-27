import { getApiBaseUrl } from '../config/env';
import type {
  AppSettings,
  BucketSummaryResponse,
  CallLog,
  CallingLead,
  EmailLead,
  ProductionAnalytics,
  SecurityStatus,
  TeamMember,
  UserPreferences,
} from '../types/crm';

function apiRoot() {
  const api = getApiBaseUrl();
  if (api.startsWith('http')) {
    return `${api.replace(/\/api\/v1$/, '')}/api/v1`;
  }
  return '/api/v1';
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${apiRoot()}${path}`, {
    credentials: 'include',
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new Error(json.error || `Request failed (${res.status})`);
  }
  return json;
}

export const crmApi = {
  // Authentication
  getAuthStatus: async (): Promise<{ initialized: boolean }> => {
    return request<{ initialized: boolean }>('/auth/status');
  },
  setupAdmin: async (payload: { name: string; email: string; username?: string; password: string }) => {
    return request<{ user: TeamMember; token: string }>('/auth/setup-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  login: async (identifier: string, password: string) => {
    return request<{ user: TeamMember; token: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
  },
  logout: async () => {
    return request('/auth/logout', { method: 'POST' });
  },
  getMe: async (): Promise<TeamMember> => {
    const res = await request<{ user: TeamMember }>('/auth/me');
    return res.user;
  },
  updateMyPreferences: async (preferences: UserPreferences): Promise<TeamMember> => {
    const res = await request<{ user: TeamMember }>('/auth/me/preferences', {
      method: 'PUT',
      body: JSON.stringify({ preferences }),
    });
    return res.user;
  },
  changePassword: async (currentPassword: string, newPassword: string) => {
    return request<{ message: string }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },

  // Team members (Users)
  getTeamMembers: async (activeOnly = false): Promise<TeamMember[]> => {
    const res = await request<{ data: TeamMember[] }>(`/crm/team${activeOnly ? '?active=true' : ''}`);
    return res.data;
  },
  createTeamMember: async (payload: Partial<TeamMember> & { password?: string }): Promise<TeamMember> => {
    const res = await request<{ data: TeamMember }>('/crm/team', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  },
  updateTeamMember: async (id: string, payload: Partial<TeamMember> & { password?: string }): Promise<TeamMember> => {
    const res = await request<{ data: TeamMember }>(`/crm/team/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    return res.data;
  },
  deleteTeamMember: async (id: string): Promise<void> => {
    await request(`/crm/team/${id}`, { method: 'DELETE' });
  },

  // Production Buckets
  getBucketSummary: async (): Promise<BucketSummaryResponse> => {
    const res = await request<{ data: BucketSummaryResponse }>('/crm/buckets/summary');
    return res.data;
  },

  // Email leads
  getEmailLeads: async (filters?: {
    search?: string;
    status?: string;
    assigned_to?: string;
    bucket?: string;
    limit?: number;
    offset?: number;
  }): Promise<EmailLead[]> => {
    const params = new URLSearchParams();
    if (filters?.search) params.set('search', filters.search);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.assigned_to) params.set('assigned_to', filters.assigned_to);
    if (filters?.bucket) params.set('bucket', filters.bucket);
    if (filters?.limit) params.set('limit', String(filters.limit));
    if (filters?.offset) params.set('offset', String(filters.offset));
    const qs = params.toString();
    const res = await request<{ data: EmailLead[] }>(`/crm/email-leads${qs ? `?${qs}` : ''}`);
    return res.data;
  },
  createEmailLead: async (payload: Partial<EmailLead>): Promise<EmailLead> => {
    const res = await request<{ data: EmailLead }>('/crm/email-leads', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  },
  bulkImportEmailLeads: async (
    leads: Partial<EmailLead>[],
    skipDuplicates = true,
    assignBucketUserId = '',
    distributionMode: 'single' | 'round_robin' | 'unassigned' = 'single'
  ) => {
    return request<{ inserted: number; skipped: number; total: number }>('/crm/email-leads/bulk', {
      method: 'POST',
      body: JSON.stringify({ leads, skipDuplicates, assignBucketUserId, distributionMode }),
    });
  },
  bulkAssignEmailLeads: async (payload: {
    ids: string[];
    assigned_user_id?: string;
    assigned_to?: string;
    lead_status?: string;
  }) => {
    return request<{ updated: number }>('/crm/email-leads/bulk-assign', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateEmailLead: async (id: string, payload: Partial<EmailLead>): Promise<EmailLead> => {
    const res = await request<{ data: EmailLead }>(`/crm/email-leads/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    return res.data;
  },
  deleteEmailLead: async (id: string): Promise<void> => {
    await request(`/crm/email-leads/${id}`, { method: 'DELETE' });
  },
  bulkDeleteEmailLeads: async (ids: string[], all = false): Promise<void> => {
    await request('/crm/email-leads/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids, all }),
    });
  },

  // Calling leads
  getCallingLeads: async (filters?: {
    search?: string;
    call_status?: string;
    worked_by?: string;
    work_date?: string;
    follow_up_filter?: string;
    bucket?: string;
    limit?: number;
    offset?: number;
  }): Promise<CallingLead[]> => {
    const params = new URLSearchParams();
    if (filters?.search) params.set('search', filters.search);
    if (filters?.call_status) params.set('call_status', filters.call_status);
    if (filters?.worked_by) params.set('worked_by', filters.worked_by);
    if (filters?.work_date) params.set('work_date', filters.work_date);
    if (filters?.follow_up_filter) params.set('follow_up_filter', filters.follow_up_filter);
    if (filters?.bucket) params.set('bucket', filters.bucket);
    if (filters?.limit) params.set('limit', String(filters.limit));
    if (filters?.offset) params.set('offset', String(filters.offset));
    const qs = params.toString();
    const res = await request<{ data: CallingLead[] }>(`/crm/calling-leads${qs ? `?${qs}` : ''}`);
    return res.data;
  },
  createCallingLead: async (payload: Partial<CallingLead>): Promise<CallingLead> => {
    const res = await request<{ data: CallingLead }>('/crm/calling-leads', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  },
  bulkImportCallingLeads: async (
    leads: Partial<CallingLead>[],
    skipDuplicates = true,
    assignBucketUserId = '',
    distributionMode: 'single' | 'round_robin' | 'unassigned' = 'single'
  ) => {
    return request<{ inserted: number; skipped: number; total: number }>('/crm/calling-leads/bulk', {
      method: 'POST',
      body: JSON.stringify({ leads, skipDuplicates, assignBucketUserId, distributionMode }),
    });
  },
  updateCallingLead: async (id: string, payload: Partial<CallingLead> & { logCall?: boolean }): Promise<CallingLead> => {
    const res = await request<{ data: CallingLead }>(`/crm/calling-leads/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    return res.data;
  },
  logCallActivity: async (
    id: string,
    payload: {
      worked_by?: string;
      work_date?: string;
      follow_up_date?: string;
      call_status?: string;
      notes?: string;
      interest_level?: 'green' | 'yellow' | 'red' | null;
      source?: string;
    }
  ): Promise<{ data: CallingLead; logs: CallLog[]; counted_as_production: boolean }> => {
    return request<{ data: CallingLead; logs: CallLog[]; counted_as_production: boolean }>(`/crm/calling-leads/${id}/log-call`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  getCallingLeadLogs: async (id: string): Promise<CallLog[]> => {
    const res = await request<{ data: CallLog[] }>(`/crm/calling-leads/${id}/logs`);
    return res.data;
  },
  bulkAssignCallingLeads: async (payload: {
    ids: string[];
    assigned_user_id?: string;
    worked_by?: string;
    call_status?: string;
    follow_up_date?: string;
    work_date?: string;
  }) => {
    return request<{ updated: number }>('/crm/calling-leads/bulk-assign', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  deleteCallingLead: async (id: string): Promise<void> => {
    await request(`/crm/calling-leads/${id}`, { method: 'DELETE' });
  },
  bulkDeleteCallingLeads: async (ids: string[], all = false): Promise<void> => {
    await request('/crm/calling-leads/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids, all }),
    });
  },

  // Sequences
  getSequences: async () => {
    const res = await request<{ data: any[] }>('/crm/sequences');
    return res.data;
  },
  createSequence: async (payload: any) => {
    return request<{ id: string }>('/crm/sequences', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateSequence: async (id: string, payload: any) => {
    return request(`/crm/sequences/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  toggleSequence: async (id: string, enabled: boolean) => {
    return request(`/crm/sequences/${id}/toggle`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    });
  },
  addLeadsToSequence: async (sequenceId: string, leadIds: string[], leadSource: 'email' | 'calling' = 'email') => {
    return request(`/crm/sequences/${sequenceId}/leads`, {
      method: 'POST',
      body: JSON.stringify({ leadIds, leadSource }),
    });
  },
  removeLeadFromSequence: async (sequenceId: string, leadId: string) => {
    return request(`/crm/sequences/${sequenceId}/leads/${leadId}`, {
      method: 'DELETE',
    });
  },

  // Analytics
  getProductionAnalytics: async (filters?: {
    start_date?: string;
    end_date?: string;
    worked_by?: string;
  }): Promise<ProductionAnalytics> => {
    const params = new URLSearchParams();
    if (filters?.start_date) params.set('start_date', filters.start_date);
    if (filters?.end_date) params.set('end_date', filters.end_date);
    if (filters?.worked_by) params.set('worked_by', filters.worked_by);
    const qs = params.toString();
    const res = await request<{ data: ProductionAnalytics }>(`/crm/analytics/production${qs ? `?${qs}` : ''}`);
    return res.data;
  },

  // Settings, Security & Backup
  getSettings: async (): Promise<AppSettings> => {
    const res = await request<{ data: AppSettings }>('/crm/settings');
    return res.data;
  },
  saveSettings: async (payload: Partial<AppSettings>): Promise<void> => {
    await request('/crm/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  getSecurityStatus: async (): Promise<SecurityStatus> => {
    const res = await request<{ data: SecurityStatus }>('/crm/security/status');
    return res.data;
  },
  downloadBackup: async () => {
    const res = await request<{ data: any }>('/crm/backup');
    return res.data;
  },
  restoreBackup: async (snapshot: any, mode: 'merge' | 'replace' = 'merge') => {
    return request<{ restored: { email_leads: number; calling_leads: number } }>('/crm/restore', {
      method: 'POST',
      body: JSON.stringify({ snapshot, mode }),
    });
  },
};
