import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Save, ArrowLeft, Mail, Phone, FolderKanban } from 'lucide-react';
import toast from 'react-hot-toast';
import { crmApi } from '../lib/crmApi';
import { useAuth } from '../lib/auth';
import { getLocalTodayDate } from '../lib/utils';
import type { TeamMember } from '../types/crm';

export default function AddLead() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, isAdmin } = useAuth();
  const initialTarget = (searchParams.get('target') as 'email' | 'calling' | 'both') || 'both';

  const [targetList, setTargetList] = useState<'email' | 'calling' | 'both'>(initialTarget);
  const [loading, setLoading] = useState(false);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [callStatuses, setCallStatuses] = useState<string[]>([]);
  const [leadStatuses, setLeadStatuses] = useState<string[]>([]);

  const [formData, setFormData] = useState({
    dr: 'Dr.',
    first_name: '',
    last_name: '',
    email: '',
    company_name: '',
    website: '',
    address: '',
    phone: '',
    lead_status: 'New',
    assigned_user_id: user?.id || '',
    assigned_to: user?.name || '',
    notes: '',
    work_date: getLocalTodayDate(),
    worked_by: user?.name || '',
    follow_up_date: '',
    call_status: 'Not Called',
  });

  useEffect(() => {
    Promise.all([crmApi.getTeamMembers(true), crmApi.getSettings()])
      .then(([members, settings]) => {
        setTeamMembers(members);
        setCallStatuses(settings.call_statuses || ['Not Called', 'Interested', 'Not Interested']);
        setLeadStatuses(settings.lead_statuses || ['New', 'Contacted', 'Interested']);
        if (user) {
          setFormData((prev) => ({
            ...prev,
            assigned_user_id: prev.assigned_user_id || user.id,
            assigned_to: prev.assigned_to || user.name,
            worked_by: prev.worked_by || user.name,
          }));
        }
      })
      .catch((err) => toast.error(err?.message || 'Failed to load form options'));
  }, [user]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleBucketChange = (userId: string) => {
    const selected = teamMembers.find((m) => m.id === userId);
    setFormData((prev) => ({
      ...prev,
      assigned_user_id: userId,
      assigned_to: selected?.name || '',
      worked_by: selected?.name || prev.worked_by,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.first_name && !formData.last_name && !formData.email && !formData.phone && !formData.company_name) {
      toast.error('Please enter at least a name, email, phone, or company.');
      return;
    }
    setLoading(true);
    try {
      const bucketUserId = isAdmin ? formData.assigned_user_id : user?.id || '';
      const bucketUserName = isAdmin ? formData.assigned_to : user?.name || '';

      if (targetList === 'email' || targetList === 'both') {
        await crmApi.createEmailLead({
          dr: formData.dr,
          first_name: formData.first_name,
          last_name: formData.last_name,
          email: formData.email,
          company_name: formData.company_name,
          website: formData.website,
          address: formData.address,
          phone: formData.phone,
          lead_status: formData.lead_status,
          assigned_user_id: bucketUserId,
          assigned_to: bucketUserName,
          notes: formData.notes,
        });
      }
      if (targetList === 'calling' || targetList === 'both') {
        await crmApi.createCallingLead({
          dr: formData.dr,
          first_name: formData.first_name,
          last_name: formData.last_name,
          email: formData.email,
          company_name: formData.company_name,
          website: formData.website,
          address: formData.address,
          phone: formData.phone,
          notes: formData.notes,
          work_date: formData.work_date,
          worked_by: isAdmin ? formData.worked_by : user?.name || '',
          assigned_user_id: bucketUserId,
          assigned_to: bucketUserName,
          follow_up_date: formData.follow_up_date,
          call_status: formData.call_status,
        });
      }
      toast.success('Lead added');
      navigate(targetList === 'email' ? '/email-leads' : targetList === 'calling' ? '/cold-calling' : '/');
    } catch (err: any) {
      toast.error(err.message || 'Failed to add lead');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <button
          onClick={() => navigate(-1)}
          className="p-2 rounded-lg border bg-white hover:bg-gray-50"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div>
          <h1 className="text-xl font-semibold text-gray-900">Add Lead</h1>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="bg-white shadow-sm border rounded-xl p-6 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">Store Lead In</label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setTargetList('email')}
                className={`flex items-center justify-center gap-1.5 p-2.5 rounded-lg border text-xs font-medium ${
                  targetList === 'email'
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-gray-200 hover:bg-gray-50'
                }`}
              >
                <Mail className="h-4 w-4" />
                <span>Email</span>
              </button>
              <button
                type="button"
                onClick={() => setTargetList('calling')}
                className={`flex items-center justify-center gap-1.5 p-2.5 rounded-lg border text-xs font-medium ${
                  targetList === 'calling'
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-gray-200 hover:bg-gray-50'
                }`}
              >
                <Phone className="h-4 w-4" />
                <span>Calling</span>
              </button>
              <button
                type="button"
                onClick={() => setTargetList('both')}
                className={`flex items-center justify-center gap-1.5 p-2.5 rounded-lg border text-xs font-medium ${
                  targetList === 'both'
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-gray-200 hover:bg-gray-50'
                }`}
              >
                <span>Both</span>
              </button>
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2 flex items-center gap-1.5">
              <FolderKanban className="h-4 w-4 text-indigo-600" />
              <span>Assign to Production Bucket</span>
            </label>
            {isAdmin ? (
              <select
                value={formData.assigned_user_id}
                onChange={(e) => handleBucketChange(e.target.value)}
                className="w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 text-sm"
              >
                <option value="">-- Unassigned Pool --</option>
                {teamMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.role === 'admin' ? 'Admin' : 'Sales Rep'})
                  </option>
                ))}
              </select>
            ) : (
              <div className="px-3 py-2 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-800 font-medium">
                My Production Bucket ({user?.name})
              </div>
            )}
          </div>
        </div>

        <div className="border-t pt-5">
          <h2 className="text-base font-semibold text-gray-800 mb-4">Contact & Company Details</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Dr. / Prefix</label>
              <input
                type="text"
                name="dr"
                value={formData.dr}
                onChange={handleChange}
                placeholder="Dr., Mr., Ms."
                className="w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">First Name</label>
              <input
                type="text"
                name="first_name"
                value={formData.first_name}
                onChange={handleChange}
                className="w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Last Name</label>
              <input
                type="text"
                name="last_name"
                value={formData.last_name}
                onChange={handleChange}
                className="w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Email</label>
              <input
                type="email"
                name="email"
                value={formData.email}
                onChange={handleChange}
                className="w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Company Name</label>
              <input
                type="text"
                name="company_name"
                value={formData.company_name}
                onChange={handleChange}
                className="w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Website</label>
              <input
                type="text"
                name="website"
                value={formData.website}
                onChange={handleChange}
                placeholder="https://..."
                className="w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Address</label>
              <input
                type="text"
                name="address"
                value={formData.address}
                onChange={handleChange}
                placeholder="Street, City, State"
                className="w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Ph# (Phone Number)</label>
              <input
                type="tel"
                name="phone"
                value={formData.phone}
                onChange={handleChange}
                className="w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 text-sm"
              />
            </div>
            {(targetList === 'email' || targetList === 'both') && (
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Email Lead Status</label>
                <select
                  name="lead_status"
                  value={formData.lead_status}
                  onChange={handleChange}
                  className="w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 text-sm"
                >
                  {leadStatuses.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {(targetList === 'calling' || targetList === 'both') && (
          <div className="border-t pt-5">
            <h2 className="text-base font-semibold text-gray-800 mb-4">Cold Calling Tracking Details</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Call Status</label>
                <select
                  name="call_status"
                  value={formData.call_status}
                  onChange={handleChange}
                  className="w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 text-sm"
                >
                  {callStatuses.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Worked By</label>
                {isAdmin ? (
                  <select
                    name="worked_by"
                    value={formData.worked_by}
                    onChange={handleChange}
                    className="w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 text-sm"
                  >
                    <option value="">-- Select Team Member --</option>
                    {teamMembers.map((m) => (
                      <option key={m.id} value={m.name}>{m.name}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    readOnly
                    value={user?.name || ''}
                    className="w-full rounded-lg border-gray-200 bg-gray-50 text-sm text-gray-700"
                  />
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Work Date</label>
                <input
                  type="date"
                  name="work_date"
                  value={formData.work_date}
                  onChange={handleChange}
                  className="w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Follow Up Date</label>
                <input
                  type="date"
                  name="follow_up_date"
                  value={formData.follow_up_date}
                  onChange={handleChange}
                  className="w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Notes</label>
              <textarea
                name="notes"
                rows={3}
                value={formData.notes}
                onChange={handleChange}
                placeholder="Call notes, decision maker details, or follow-up instructions..."
                className="w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 text-sm"
              />
            </div>
          </div>
        )}

        <div className="flex justify-end gap-3 pt-4 border-t">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border rounded-lg hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={loading}
            className="flex items-center gap-2 px-5 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            <span>{loading ? 'Saving...' : 'Save Lead'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
