import React, { useState } from 'react';
import { User, Lock, Save, Plus, X, Sliders, Target } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../lib/auth';
import { crmApi } from '../../lib/crmApi';

export default function UserSettings() {
  const { user, refreshUser } = useAuth();

  // Preferences
  const [defaultFollowUpDays, setDefaultFollowUpDays] = useState<number>(
    user?.preferences?.defaultFollowUpDays ?? 2
  );
  const [quickNotes, setQuickNotes] = useState<string[]>(
    user?.preferences?.quickNotes || [
      'Left voicemail, will follow up',
      'Spoke with front desk / gatekeeper',
      'Doctor busy, requested callback',
      'Interested - requested more info',
    ]
  );
  const [newSnippet, setNewSnippet] = useState('');
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Change Password
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      await crmApi.updateMyPreferences({
        defaultFollowUpDays,
        quickNotes,
      });
      await refreshUser();
      toast.success('Workflow preferences saved!');
    } catch (err: any) {
      toast.error(err.message || 'Failed to save preferences');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      toast.error('New passwords do not match');
      return;
    }
    if (newPassword.length < 6) {
      toast.error('Password must be at least 6 characters');
      return;
    }
    setSavingPw(true);
    try {
      await crmApi.changePassword(currentPassword, newPassword);
      toast.success('Password updated successfully!');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      toast.error(err.message || 'Failed to change password');
    } finally {
      setSavingPw(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-gray-900">Settings</h1>
      </div>

      {/* Profile & Assigned Targets */}
      <div className="bg-white rounded-xl border shadow-sm p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="space-y-3">
          <h2 className="text-base font-semibold text-gray-900">Account Details</h2>
          <div className="text-sm space-y-1.5 text-gray-600">
            <div>Name: <strong className="text-gray-900">{user?.name}</strong></div>
            <div>Email: <strong className="text-gray-900">{user?.email || '-'}</strong></div>
            <div>Username: <strong className="text-gray-900">{user?.username || '-'}</strong></div>
            <div>
              Role:{' '}
              <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700">
                Sales Representative
              </span>
            </div>
          </div>
        </div>

        <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center gap-2 text-blue-900 font-semibold text-sm">
            <Target className="h-4 w-4 text-blue-600" />
            <span>My Production Targets (Set by Admin)</span>
          </div>
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="bg-white rounded-lg p-3 border border-blue-100">
              <div className="text-xs text-gray-500">Daily Call Goal</div>
              <div className="text-xl font-bold text-blue-700">{user?.daily_call_target || 50}</div>
            </div>
            <div className="bg-white rounded-lg p-3 border border-blue-100">
              <div className="text-xs text-gray-500">Daily Email Goal</div>
              <div className="text-xl font-bold text-indigo-700">{user?.daily_email_target || 50}</div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Personal Calling Workflow Preferences */}
        <form onSubmit={handleSavePreferences} className="bg-white rounded-xl border shadow-sm p-6 space-y-4">
          <h2 className="text-base font-semibold text-gray-900 flex items-center gap-2">
            <Sliders className="h-4 w-4 text-blue-600" />
            <span>My Calling Shortcuts</span>
          </h2>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              Default Follow-Up Offset (Days)
            </label>
            <input
              type="number"
              min={0}
              max={60}
              value={defaultFollowUpDays}
              onChange={(e) => setDefaultFollowUpDays(Number(e.target.value))}
              className="w-full rounded-lg border-gray-300 text-sm"
            />
            <p className="text-xs text-gray-500 mt-1">
              Automatically pre-fills Follow Up Date when opening a new lead to log.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              1-Click Quick Note Snippets
            </label>
            <div className="flex gap-2 mb-2">
              <input
                type="text"
                value={newSnippet}
                onChange={(e) => setNewSnippet(e.target.value)}
                placeholder="Add quick call note..."
                className="flex-1 rounded-lg border-gray-300 text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  const val = newSnippet.trim();
                  if (!val || quickNotes.includes(val)) return;
                  setQuickNotes([...quickNotes, val]);
                  setNewSnippet('');
                }}
                className="px-3 py-1.5 bg-blue-600 text-white text-xs font-medium rounded-lg hover:bg-blue-700 flex items-center gap-1"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {quickNotes.map((note) => (
                <span
                  key={note}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-gray-100 rounded-full text-xs text-gray-700"
                >
                  <span>{note}</span>
                  <button
                    type="button"
                    onClick={() => setQuickNotes(quickNotes.filter((n) => n !== note))}
                    className="text-gray-400 hover:text-red-600"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={savingPrefs}
            className="w-full flex items-center justify-center gap-1.5 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            <span>{savingPrefs ? 'Saving...' : 'Save Preferences'}</span>
          </button>
        </form>

        {/* Change Password & Security */}
        <form onSubmit={handleChangePassword} className="bg-white rounded-xl border shadow-sm p-6 space-y-4">
          <h2 className="text-base font-semibold text-gray-900 flex items-center gap-2">
            <Lock className="h-4 w-4 text-blue-600" />
            <span>Security & Change Password</span>
          </h2>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Current Password</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-lg border-gray-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">New Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border-gray-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Confirm New Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-lg border-gray-300 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={savingPw}
            className="w-full flex items-center justify-center gap-1.5 px-4 py-2 bg-slate-800 text-white text-sm font-medium rounded-lg hover:bg-slate-900 disabled:opacity-50"
          >
            <Lock className="h-4 w-4" />
            <span>{savingPw ? 'Updating...' : 'Update Password'}</span>
          </button>

        </form>
      </div>
    </div>
  );
}
