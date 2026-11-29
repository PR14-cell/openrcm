import React, { useEffect, useState, useCallback } from 'react';
import {
  Users,
  Plus,
  Trash2,
  Save,
  Mail,
  Send,
  Database,
  Download,
  Upload,
  ListChecks,
  X,
  KeyRound,
  FolderKanban,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { crmApi } from '../../lib/crmApi';
import { emailService } from '../../lib/email';
import type { AppSettings, BucketSummaryResponse, TeamMember } from '../../types/crm';

export default function AdminSettings() {
  const [activeTab, setActiveTab] = useState<'users' | 'buckets' | 'statuses' | 'email' | 'system'>('users');
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [buckets, setBuckets] = useState<BucketSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [newMember, setNewMember] = useState({
    name: '',
    username: '',
    email: '',
    password: '',
    role: 'user' as 'admin' | 'user',
    daily_call_target: 50,
    daily_email_target: 50,
  });

  const [resetTarget, setResetTarget] = useState<TeamMember | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');

  const [newCallStatus, setNewCallStatus] = useState('');
  const [newLeadStatus, setNewLeadStatus] = useState('');

  const [testEmailTo, setTestEmailTo] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [restoring, setRestoring] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      const [members, cfg, bkt] = await Promise.all([
        crmApi.getTeamMembers(false),
        crmApi.getSettings(),
        crmApi.getBucketSummary(),
      ]);
      setTeamMembers(members);
      setSettings(cfg);
      setBuckets(bkt);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMember.name.trim() || (!newMember.email.trim() && !newMember.username.trim())) {
      toast.error('Name and email or username are required');
      return;
    }
    if (newMember.password.length < 6) {
      toast.error('Password must be at least 6 characters');
      return;
    }
    try {
      const created = await crmApi.createTeamMember(newMember);
      setTeamMembers((prev) => [...prev, created]);
      setNewMember({
        name: '',
        username: '',
        email: '',
        password: '',
        role: 'user',
        daily_call_target: 50,
        daily_email_target: 50,
      });
      toast.success(`User ${created.name} added`);
      loadAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to create user');
    }
  };

  const handleToggleMemberActive = async (member: TeamMember) => {
    try {
      const updated = await crmApi.updateTeamMember(member.id, { active: !member.active });
      setTeamMembers((prev) => prev.map((m) => (m.id === member.id ? updated : m)));
      toast.success(`${updated.name} ${updated.active ? 'activated' : 'deactivated'}`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to update user');
    }
  };

  const handleChangeRole = async (member: TeamMember, role: 'admin' | 'user') => {
    try {
      const updated = await crmApi.updateTeamMember(member.id, { role });
      setTeamMembers((prev) => prev.map((m) => (m.id === member.id ? updated : m)));
      toast.success(`Role updated`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to update role');
    }
  };

  const handleResetPassword = async () => {
    if (!resetTarget || resetPasswordVal.length < 6) {
      toast.error('Password must be at least 6 characters');
      return;
    }
    try {
      await crmApi.updateTeamMember(resetTarget.id, { password: resetPasswordVal });
      toast.success(`Password updated for ${resetTarget.name}`);
      setResetTarget(null);
      setResetPasswordVal('');
    } catch (err: any) {
      toast.error(err.message || 'Failed to reset password');
    }
  };

  const handleDeleteMember = async (member: TeamMember) => {
    try {
      await crmApi.deleteTeamMember(member.id);
      setTeamMembers((prev) => prev.filter((m) => m.id !== member.id));
      toast.success(`Removed ${member.name}`);
      loadAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to remove user');
    }
  };

  const handleSaveSettings = async (patch: Partial<AppSettings>, message = 'Settings saved') => {
    try {
      await crmApi.saveSettings(patch);
      toast.success(message);
      loadAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to save settings');
    }
  };

  const handleDownloadBackup = async () => {
    try {
      const snapshot = await crmApi.downloadBackup();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `crm_backup_${new Date().toISOString().split('T')[0]}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Backup downloaded');
    } catch (err: any) {
      toast.error(err.message || 'Backup failed');
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (restoreMode === 'replace' && !window.confirm('Replace all existing leads and sequences with this backup?')) {
      return;
    }

    setRestoring(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const snapshot = parsed.data ? parsed.data : parsed;
      const res = await crmApi.restoreBackup(snapshot, restoreMode);
      toast.success(
        `Restored ${res.restored.calling_leads} calling and ${res.restored.email_leads} email leads`
      );
      loadAll();
    } catch (err: any) {
      toast.error(err.message || 'Invalid backup file');
    } finally {
      setRestoring(false);
    }
  };

  const handleSendTestEmail = async () => {
    if (!testEmailTo) {
      toast.error('Enter a recipient email address');
      return;
    }
    setSendingTest(true);
    try {
      await emailService.sendTestEmail(
        testEmailTo,
        'CRM Test Email',
        'Your SMTP configuration is working.'
      );
      toast.success('Test email sent');
      setTestEmailTo('');
    } catch (err: any) {
      toast.error(err.message || 'Failed to send test email');
    } finally {
      setSendingTest(false);
    }
  };

  if (loading && !settings) {
    return <div className="p-8 text-center text-gray-500">Loading settings...</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-gray-900">Settings</h1>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b pb-3">
        <button
          onClick={() => setActiveTab('users')}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-md text-sm font-medium ${
            activeTab === 'users' ? 'bg-blue-600 text-white' : 'bg-white border text-gray-700 hover:bg-gray-50'
          }`}
        >
          <Users className="h-4 w-4" />
          <span>Users</span>
        </button>
        <button
          onClick={() => setActiveTab('buckets')}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-md text-sm font-medium ${
            activeTab === 'buckets' ? 'bg-blue-600 text-white' : 'bg-white border text-gray-700 hover:bg-gray-50'
          }`}
        >
          <FolderKanban className="h-4 w-4" />
          <span>Buckets</span>
        </button>
        <button
          onClick={() => setActiveTab('statuses')}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-md text-sm font-medium ${
            activeTab === 'statuses' ? 'bg-blue-600 text-white' : 'bg-white border text-gray-700 hover:bg-gray-50'
          }`}
        >
          <ListChecks className="h-4 w-4" />
          <span>Statuses</span>
        </button>
        <button
          onClick={() => setActiveTab('email')}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-md text-sm font-medium ${
            activeTab === 'email' ? 'bg-blue-600 text-white' : 'bg-white border text-gray-700 hover:bg-gray-50'
          }`}
        >
          <Mail className="h-4 w-4" />
          <span>Email</span>
        </button>
        <button
          onClick={() => setActiveTab('system')}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-md text-sm font-medium ${
            activeTab === 'system' ? 'bg-blue-600 text-white' : 'bg-white border text-gray-700 hover:bg-gray-50'
          }`}
        >
          <Database className="h-4 w-4" />
          <span>Backup & Restore</span>
        </button>
      </div>

      {/* USERS TAB */}
      {activeTab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleAddMember} className="bg-white rounded-lg border shadow-sm p-5 space-y-3">
            <h2 className="text-base font-semibold text-gray-900">Add User</h2>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Full Name *</label>
              <input
                type="text"
                required
                value={newMember.name}
                onChange={(e) => setNewMember({ ...newMember, name: e.target.value })}
                placeholder="Full name"
                className="w-full"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Email *</label>
                <input
                  type="email"
                  required
                  value={newMember.email}
                  onChange={(e) => setNewMember({ ...newMember, email: e.target.value })}
                  placeholder="user@company.com"
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Username</label>
                <input
                  type="text"
                  value={newMember.username}
                  onChange={(e) => setNewMember({ ...newMember, username: e.target.value })}
                  placeholder="Optional"
                  className="w-full"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Password *</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newMember.password}
                  onChange={(e) => setNewMember({ ...newMember, password: e.target.value })}
                  placeholder="Min 6 chars"
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Role</label>
                <select
                  value={newMember.role}
                  onChange={(e) => setNewMember({ ...newMember, role: e.target.value as 'admin' | 'user' })}
                  className="w-full"
                >
                  <option value="user">User</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Daily Call Goal</label>
                <input
                  type="number"
                  min={1}
                  value={newMember.daily_call_target}
                  onChange={(e) => setNewMember({ ...newMember, daily_call_target: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Daily Email Goal</label>
                <input
                  type="number"
                  min={1}
                  value={newMember.daily_email_target}
                  onChange={(e) => setNewMember({ ...newMember, daily_email_target: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full flex items-center justify-center gap-1.5 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              <span>Add User</span>
            </button>
          </form>

          <div className="lg:col-span-2 bg-white rounded-lg border shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b">
              <h2 className="text-base font-semibold text-gray-900">Users ({teamMembers.length})</h2>
            </div>
            <div className="divide-y">
              {teamMembers.map((m) => (
                <div key={m.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-gray-900">{m.name}</span>
                      <select
                        value={m.role}
                        onChange={(e) => handleChangeRole(m, e.target.value as 'admin' | 'user')}
                        className="text-xs py-1 px-2"
                      >
                        <option value="user">User</option>
                        <option value="admin">Admin</option>
                      </select>
                      {!m.active && (
                        <span className="text-xs px-2 py-0.5 rounded bg-gray-100 text-gray-600">
                          Inactive
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5">
                      {m.email} {m.username ? `(@${m.username})` : ''} • Call Goal: {m.daily_call_target}/day
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setResetTarget(m);
                        setResetPasswordVal('');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border hover:bg-gray-50"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>Reset PW</span>
                    </button>
                    <button
                      onClick={() => handleToggleMemberActive(m)}
                      className={`px-3 py-1 text-xs font-medium rounded border ${
                        m.active ? 'bg-green-50 text-green-700 border-green-200' : 'bg-gray-50 text-gray-600'
                      }`}
                    >
                      {m.active ? 'Active' : 'Activate'}
                    </button>
                    <button
                      onClick={() => handleDeleteMember(m)}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                      title="Delete"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* BUCKETS TAB */}
      {activeTab === 'buckets' && buckets && (
        <div className="bg-white rounded-lg border shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b">
            <h2 className="text-base font-semibold text-gray-900">User Buckets</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-5 py-3 text-left text-xs font-semibold text-gray-600 uppercase">User</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Role</th>
                  <th className="px-5 py-3 text-right text-xs font-semibold text-gray-600 uppercase">Email Leads</th>
                  <th className="px-5 py-3 text-right text-xs font-semibold text-gray-600 uppercase">Calling Leads</th>
                  <th className="px-5 py-3 text-right text-xs font-semibold text-gray-600 uppercase">Not Called</th>
                  <th className="px-5 py-3 text-right text-xs font-semibold text-gray-600 uppercase">Interested</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {buckets.buckets.map((b) => (
                  <tr key={b.user_id} className="hover:bg-gray-50">
                    <td className="px-5 py-3 font-medium text-gray-900">{b.name}</td>
                    <td className="px-5 py-3 text-gray-500">{b.role === 'admin' ? 'Admin' : 'User'}</td>
                    <td className="px-5 py-3 text-right font-medium text-blue-700">{b.email_count}</td>
                    <td className="px-5 py-3 text-right font-medium text-emerald-700">{b.calling_count}</td>
                    <td className="px-5 py-3 text-right text-gray-700">{b.calling_unworked}</td>
                    <td className="px-5 py-3 text-right font-medium text-emerald-600">{b.interested_count}</td>
                  </tr>
                ))}
                <tr className="bg-gray-50">
                  <td className="px-5 py-3 font-medium text-gray-700">Unassigned</td>
                  <td className="px-5 py-3 text-gray-500">-</td>
                  <td className="px-5 py-3 text-right font-medium">{buckets.unassigned.email_count}</td>
                  <td className="px-5 py-3 text-right font-medium">{buckets.unassigned.calling_count}</td>
                  <td className="px-5 py-3 text-right">-</td>
                  <td className="px-5 py-3 text-right">-</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* STATUSES TAB */}
      {activeTab === 'statuses' && settings && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white rounded-lg border shadow-sm p-5 space-y-4">
            <h2 className="text-base font-semibold text-gray-900">Call Statuses</h2>
            <div className="flex gap-2">
              <input
                type="text"
                value={newCallStatus}
                onChange={(e) => setNewCallStatus(e.target.value)}
                placeholder="Add call status..."
                className="flex-1"
              />
              <button
                onClick={() => {
                  const val = newCallStatus.trim();
                  if (!val || settings.call_statuses.includes(val)) return;
                  const next = [...settings.call_statuses, val];
                  setSettings({ ...settings, call_statuses: next });
                  setNewCallStatus('');
                  handleSaveSettings({ call_statuses: next }, 'Call statuses updated');
                }}
                className="px-3.5 py-2 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {settings.call_statuses.map((st) => (
                <span key={st} className="inline-flex items-center gap-1.5 px-3 py-1 bg-gray-100 rounded-full text-xs font-medium text-gray-800">
                  <span>{st}</span>
                  <button
                    onClick={() => {
                      const next = settings.call_statuses.filter((s) => s !== st);
                      setSettings({ ...settings, call_statuses: next });
                      handleSaveSettings({ call_statuses: next }, 'Status removed');
                    }}
                    className="text-gray-400 hover:text-red-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-lg border shadow-sm p-5 space-y-4">
            <h2 className="text-base font-semibold text-gray-900">Email Lead Statuses</h2>
            <div className="flex gap-2">
              <input
                type="text"
                value={newLeadStatus}
                onChange={(e) => setNewLeadStatus(e.target.value)}
                placeholder="Add lead status..."
                className="flex-1"
              />
              <button
                onClick={() => {
                  const val = newLeadStatus.trim();
                  if (!val || settings.lead_statuses.includes(val)) return;
                  const next = [...settings.lead_statuses, val];
                  setSettings({ ...settings, lead_statuses: next });
                  setNewLeadStatus('');
                  handleSaveSettings({ lead_statuses: next }, 'Lead statuses updated');
                }}
                className="px-3.5 py-2 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {settings.lead_statuses.map((st) => (
                <span key={st} className="inline-flex items-center gap-1.5 px-3 py-1 bg-blue-50 rounded-full text-xs font-medium text-blue-800">
                  <span>{st}</span>
                  <button
                    onClick={() => {
                      const next = settings.lead_statuses.filter((s) => s !== st);
                      setSettings({ ...settings, lead_statuses: next });
                      handleSaveSettings({ lead_statuses: next }, 'Status removed');
                    }}
                    className="text-blue-400 hover:text-red-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* EMAIL SMTP TAB */}
      {activeTab === 'email' && settings && (
        <div className="bg-white rounded-lg border shadow-sm p-5 space-y-5 max-w-2xl">
          <h2 className="text-base font-semibold text-gray-900">SMTP Email Settings</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">SMTP Host</label>
              <input
                type="text"
                value={settings.smtp.host || ''}
                onChange={(e) => setSettings({ ...settings, smtp: { ...settings.smtp, host: e.target.value } })}
                placeholder="smtp.gmail.com"
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">SMTP Port</label>
              <input
                type="text"
                value={settings.smtp.port || '587'}
                onChange={(e) => setSettings({ ...settings, smtp: { ...settings.smtp, port: e.target.value } })}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Username / Email</label>
              <input
                type="text"
                value={settings.smtp.user || ''}
                onChange={(e) => setSettings({ ...settings, smtp: { ...settings.smtp, user: e.target.value } })}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Password / App Password</label>
              <input
                type="password"
                value={settings.smtp.password || ''}
                onChange={(e) => setSettings({ ...settings, smtp: { ...settings.smtp, password: e.target.value } })}
                className="w-full"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={Boolean(settings.smtp.secure)}
              onChange={(e) => setSettings({ ...settings, smtp: { ...settings.smtp, secure: e.target.checked } })}
              className="rounded border-gray-300 text-blue-600"
            />
            <span>Use SSL/TLS (port 465)</span>
          </label>
          <button
            onClick={() => handleSaveSettings({ smtp: settings.smtp }, 'SMTP settings saved')}
            className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700"
          >
            <Save className="h-4 w-4" />
            <span>Save SMTP Settings</span>
          </button>

          <div className="border-t pt-4 space-y-3">
            <h3 className="text-sm font-semibold text-gray-800">Send Test Email</h3>
            <div className="flex gap-2">
              <input
                type="email"
                value={testEmailTo}
                onChange={(e) => setTestEmailTo(e.target.value)}
                placeholder="recipient@example.com"
                className="flex-1"
              />
              <button
                onClick={handleSendTestEmail}
                disabled={sendingTest}
                className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 text-white text-sm rounded-md hover:bg-emerald-700 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                <span>{sendingTest ? 'Sending...' : 'Send Test'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BACKUP & RESTORE TAB */}
      {activeTab === 'system' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white rounded-lg border shadow-sm p-5 space-y-4">
            <h2 className="text-base font-semibold text-gray-900">Backup Data</h2>
            <p className="text-sm text-gray-600">
              Download all leads, call logs, users, and sequences as a JSON file.
            </p>
            <button
              onClick={handleDownloadBackup}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700"
            >
              <Download className="h-4 w-4" />
              <span>Download Backup (JSON)</span>
            </button>
          </div>

          <div className="bg-white rounded-lg border shadow-sm p-5 space-y-4">
            <h2 className="text-base font-semibold text-gray-900">Restore Data</h2>
            <p className="text-sm text-gray-600">
              Upload a previously downloaded JSON backup file to restore records.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Restore Mode</label>
                <select
                  value={restoreMode}
                  onChange={(e) => setRestoreMode(e.target.value as 'merge' | 'replace')}
                  className="w-full"
                >
                  <option value="merge">Merge (keep existing records and add missing)</option>
                  <option value="replace">Replace (clear existing leads and restore backup)</option>
                </select>
              </div>
              <label className="inline-flex items-center gap-2 px-4 py-2 bg-gray-900 text-white text-sm font-medium rounded-md hover:bg-gray-800 cursor-pointer">
                <Upload className="h-4 w-4" />
                <span>{restoring ? 'Restoring...' : 'Upload & Restore Backup (JSON)'}</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  disabled={restoring}
                  onChange={handleRestoreFile}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg p-5 max-w-sm w-full space-y-4">
            <h3 className="text-base font-semibold">Reset Password for {resetTarget.name}</h3>
            <input
              type="password"
              value={resetPasswordVal}
              onChange={(e) => setResetPasswordVal(e.target.value)}
              placeholder="New password (min 6 chars)"
              className="w-full"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setResetTarget(null)}
                className="px-4 py-2 text-sm border rounded-md"
              >
                Cancel
              </button>
              <button
                onClick={handleResetPassword}
                className="px-4 py-2 text-sm bg-blue-600 text-white rounded-md hover:bg-blue-700"
              >
                Save Password
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
