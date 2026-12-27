import React, { useEffect, useState, useCallback } from 'react';
import {
  Mail,
  Phone,
  PhoneCall,
  Calendar,
  TrendingUp,
  Upload,
  Download,
  Plus,
  ArrowRight,
  AlertCircle,
  Clock,
  CheckCircle2,
  FolderKanban,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { crmApi } from '../lib/crmApi';
import { useAuth } from '../lib/auth';
import { exportCallingLeads, exportEmailLeads } from '../lib/spreadsheet';
import BulkImportModal from '../components/BulkImportModal';
import LogInteractionModal from '../components/LogInteractionModal';
import type { BucketSummaryResponse, CallingLead, EmailLead, ProductionAnalytics } from '../types/crm';

export default function Dashboard() {
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth();
  const [activeListTab, setActiveListTab] = useState<'calling' | 'email'>('calling');
  const [analytics, setAnalytics] = useState<ProductionAnalytics | null>(null);
  const [buckets, setBuckets] = useState<BucketSummaryResponse | null>(null);
  const [callingLeads, setCallingLeads] = useState<CallingLead[]>([]);
  const [emailLeads, setEmailLeads] = useState<EmailLead[]>([]);
  const [loading, setLoading] = useState(true);
  const [importMode, setImportMode] = useState<'email' | 'calling' | null>(null);
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [logModalLead, setLogModalLead] = useState<CallingLead | null>(null);

  const loadDashboard = useCallback(async () => {
    try {
      setLoading(true);
      const [prod, bucketData, calling, email] = await Promise.all([
        crmApi.getProductionAnalytics(),
        crmApi.getBucketSummary(),
        crmApi.getCallingLeads({ limit: 15 }),
        crmApi.getEmailLeads({ limit: 15 }),
      ]);
      setAnalytics(prod);
      setBuckets(bucketData);
      setCallingLeads(calling);
      setEmailLeads(email);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load CRM dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const summary = analytics?.summary;
  const dueToday = analytics?.follow_ups.due_today || [];
  const overdue = analytics?.follow_ups.overdue || [];

  const dailyTarget = user?.daily_call_target || 50;
  const workedToday = summary?.worked_today ?? 0;
  const targetPct = Math.min(100, Math.round((workedToday / dailyTarget) * 100));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">
            {isAdmin ? 'Dashboard' : `Dashboard — ${user?.name}`}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              setLogModalLead(null);
              setLogModalOpen(true);
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-gray-900 text-white text-sm font-medium rounded-lg hover:bg-gray-800"
          >
            <PhoneCall className="h-4 w-4" />
            <span>Log Interaction</span>
          </button>
          <button
            onClick={() => navigate('/add-lead')}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 text-white text-sm font-medium rounded-lg hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            <span>Add Lead</span>
          </button>
          <button
            onClick={() => setImportMode(activeListTab)}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700"
          >
            <Upload className="h-4 w-4" />
            <span>Import {activeListTab === 'calling' ? 'Calling' : 'Email'} Data</span>
          </button>
          <button
            onClick={async () => {
              try {
                if (activeListTab === 'calling') {
                  const full = (summary?.total_calling_leads ?? 0) > callingLeads.length
                    ? await crmApi.getCallingLeads()
                    : callingLeads;
                  exportCallingLeads(full, 'xlsx');
                } else {
                  const full = (summary?.total_email_leads ?? 0) > emailLeads.length
                    ? await crmApi.getEmailLeads()
                    : emailLeads;
                  exportEmailLeads(full, 'xlsx');
                }
              } catch (err: any) {
                toast.error(err?.message || 'Export failed');
              }
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-white border text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50"
          >
            <Download className="h-4 w-4" />
            <span>Export Excel</span>
          </button>
        </div>
      </div>

      {/* User Daily Goal */}
      {!isAdmin && (
        <div className="bg-white rounded-lg p-4 border shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs text-gray-500">Today's Goal</div>
            <div className="text-lg font-semibold text-gray-900">
              {workedToday} / {dailyTarget} leads ({targetPct}%)
            </div>
          </div>
          <div className="w-full sm:w-64">
            <div className="w-full bg-gray-200 rounded-full h-2.5 overflow-hidden">
              <div className="bg-blue-600 h-2.5 rounded-full" style={{ width: `${targetPct}%` }} />
            </div>
          </div>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <Link to="/cold-calling" className="bg-white p-4 rounded-xl border shadow-sm hover:border-blue-300 transition-colors">
          <div className="flex items-center justify-between text-xs font-medium text-gray-500">
            <span>{isAdmin ? 'Calling Leads' : 'My Calling Bucket'}</span>
            <Phone className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-gray-900 mt-1">{summary?.total_calling_leads ?? 0}</div>
        </Link>

        <Link to="/email-leads" className="bg-white p-4 rounded-xl border shadow-sm hover:border-blue-300 transition-colors">
          <div className="flex items-center justify-between text-xs font-medium text-gray-500">
            <span>{isAdmin ? 'Email Leads' : 'My Email Bucket'}</span>
            <Mail className="h-4 w-4 text-blue-600" />
          </div>
          <div className="text-2xl font-bold text-gray-900 mt-1">{summary?.total_email_leads ?? 0}</div>
        </Link>

        <div className="bg-white p-4 rounded-xl border shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-gray-500">
            <span>Worked Today</span>
            <CheckCircle2 className="h-4 w-4 text-blue-600" />
          </div>
          <div className="text-2xl font-bold text-blue-600 mt-1">{summary?.worked_today ?? 0}</div>
        </div>

        <div className="bg-white p-4 rounded-xl border shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-gray-500">
            <span>Follow-Ups Today</span>
            <Calendar className="h-4 w-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-amber-600 mt-1">{summary?.follow_ups_due_today ?? 0}</div>
        </div>

        <div className="bg-white p-4 rounded-xl border shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-gray-500">
            <span>Overdue Follow-Ups</span>
            <AlertCircle className="h-4 w-4 text-red-600" />
          </div>
          <div className="text-2xl font-bold text-red-600 mt-1">{summary?.follow_ups_overdue ?? 0}</div>
        </div>

        <Link to="/analytics" className="bg-white p-4 rounded-xl border shadow-sm hover:border-blue-300 transition-colors">
          <div className="flex items-center justify-between text-xs font-medium text-gray-500">
            <span>Interested / Booked</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-emerald-600 mt-1">{summary?.interested_or_booked ?? 0}</div>
        </Link>
      </div>

      {/* Follow-Up Queue & Production Buckets */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-xl border shadow-sm p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-gray-900 flex items-center gap-2">
              <Clock className="h-5 w-5 text-amber-600" />
              <span>Follow-Up Queue (Due Today & Overdue)</span>
            </h2>
            <Link to="/cold-calling" className="text-xs font-medium text-blue-600 hover:underline flex items-center gap-1">
              <span>Open Cold Calling</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {overdue.length === 0 && dueToday.length === 0 ? (
            <div className="text-sm text-gray-500 py-6 text-center bg-gray-50 rounded-lg">
              No follow-ups due today or overdue.
            </div>
          ) : (
            <div className="divide-y max-h-64 overflow-y-auto">
              {[...overdue.slice(0, 5), ...dueToday.slice(0, 5)].map((lead) => {
                const isOverdue = overdue.some((o) => o.id === lead.id);
                return (
                  <div key={lead.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium text-gray-900">
                        {lead.dr} {lead.first_name} {lead.last_name}{' '}
                        <span className="text-gray-500 font-normal">• {lead.company_name}</span>
                      </div>
                      <div className="text-xs text-gray-500">
                        Ph#: {lead.phone || 'N/A'} • Bucket: {lead.assigned_to || 'Unassigned'} • Status: {lead.call_status}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                          isOverdue ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {isOverdue ? `Overdue (${lead.follow_up_date})` : 'Due Today'}
                      </span>
                      <button
                        onClick={() => {
                          setLogModalLead(lead);
                          setLogModalOpen(true);
                        }}
                        className="text-xs px-2.5 py-1 bg-blue-50 text-blue-700 rounded hover:bg-blue-100 font-medium"
                      >
                        Log
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border shadow-sm p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-gray-900 flex items-center gap-2">
              <FolderKanban className="h-5 w-5 text-indigo-600" />
              <span>{isAdmin ? 'User Production Buckets' : 'My Bucket Summary'}</span>
            </h2>
            {isAdmin && (
              <Link to="/settings" className="text-xs font-medium text-indigo-600 hover:underline">
                Manage Users
              </Link>
            )}
          </div>
          <div className="space-y-2.5 max-h-64 overflow-y-auto">
            {(buckets?.buckets || []).map((b) => (
              <div key={b.user_id} className="p-3 bg-gray-50 rounded-lg border border-gray-100">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-gray-900">{b.name}</span>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-white border text-gray-600">
                    {b.role === 'admin' ? 'Admin' : 'Sales Rep'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 mt-2 text-xs text-gray-600">
                  <div>Calling: <strong>{b.calling_count}</strong></div>
                  <div>Email: <strong>{b.email_count}</strong></div>
                  <div className="text-emerald-700">Interested: <strong>{b.interested_count}</strong></div>
                </div>
              </div>
            ))}
            {isAdmin && buckets && (buckets.unassigned.calling_count > 0 || buckets.unassigned.email_count > 0) && (
              <div className="p-3 bg-amber-50 rounded-lg border border-amber-200 text-xs text-amber-900">
                <strong>Unassigned Pool:</strong> {buckets.unassigned.calling_count} Calling • {buckets.unassigned.email_count} Email
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Separate Calling Data & Email Data Preview */}
      <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
        <div className="px-5 py-3 border-b bg-gray-50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveListTab('calling')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm font-medium ${
                activeListTab === 'calling'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white border text-gray-700 hover:bg-gray-100'
              }`}
            >
              <Phone className="h-4 w-4" />
              <span>Calling Data ({summary?.total_calling_leads ?? callingLeads.length})</span>
            </button>
            <button
              onClick={() => setActiveListTab('email')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm font-medium ${
                activeListTab === 'email'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white border text-gray-700 hover:bg-gray-100'
              }`}
            >
              <Mail className="h-4 w-4" />
              <span>Email Data ({summary?.total_email_leads ?? emailLeads.length})</span>
            </button>
          </div>
          <Link
            to={activeListTab === 'calling' ? '/cold-calling' : '/email-leads'}
            className="text-sm font-medium text-blue-600 hover:underline flex items-center gap-1"
          >
            <span>Open Full Workspace</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <div className="p-8 text-center text-gray-500 text-sm">Loading records...</div>
          ) : activeListTab === 'calling' ? (
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Dr. / Name</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase bg-blue-50/40">Email</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Company & Website</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Ph#</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Call Status</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Bucket</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Work Date</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Follow Up</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Notes</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600 uppercase">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {callingLeads.slice(0, 15).map((l) => (
                  <tr key={l.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 whitespace-nowrap font-medium text-gray-900">
                      {l.dr} {l.first_name} {l.last_name}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap bg-blue-50/20 text-blue-700">{l.email || '-'}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="text-gray-900">{l.company_name || '-'}</div>
                      <div className="text-xs text-gray-500">{l.website || ''}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-gray-700">{l.phone || '-'}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-800">
                        {l.call_status}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-indigo-700 font-medium">
                      {l.assigned_to || 'Unassigned'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-gray-600">{l.work_date || '-'}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-gray-600">{l.follow_up_date || '-'}</td>
                    <td className="px-4 py-3 max-w-[180px] truncate text-xs text-gray-600">{l.notes || '-'}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-right">
                      <button
                        onClick={() => {
                          setLogModalLead(l);
                          setLogModalOpen(true);
                        }}
                        className="text-xs px-2.5 py-1 bg-blue-50 text-blue-700 rounded hover:bg-blue-100 font-medium"
                      >
                        Log
                      </button>
                    </td>
                  </tr>
                ))}
                {callingLeads.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-4 py-10 text-center text-gray-500">
                      No cold calling leads yet. Click <strong>Import Calling Data</strong> above.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Dr.</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">First Name</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Last Name</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase bg-blue-50/40">Email</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Company Name</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Website</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Ph#</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Bucket</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {emailLeads.slice(0, 15).map((l) => (
                  <tr key={l.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 whitespace-nowrap text-gray-600">{l.dr || '-'}</td>
                    <td className="px-4 py-3 whitespace-nowrap font-medium text-gray-900">{l.first_name || '-'}</td>
                    <td className="px-4 py-3 whitespace-nowrap font-medium text-gray-900">{l.last_name || '-'}</td>
                    <td className="px-4 py-3 whitespace-nowrap bg-blue-50/20 text-blue-700">{l.email || '-'}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-gray-800">{l.company_name || '-'}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-blue-600">{l.website || '-'}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-gray-700">{l.phone || '-'}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-indigo-700 font-medium">
                      {l.assigned_to || 'Unassigned'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700">
                        {l.lead_status}
                      </span>
                    </td>
                  </tr>
                ))}
                {emailLeads.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-gray-500">
                      No email leads yet. Click <strong>Import Email Data</strong> above.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {importMode && (
        <BulkImportModal
          mode={importMode}
          isOpen={true}
          onClose={() => setImportMode(null)}
          onSuccess={loadDashboard}
        />
      )}

      <LogInteractionModal
        isOpen={logModalOpen}
        lead={logModalLead}
        leadsList={(summary?.total_calling_leads ?? 0) <= callingLeads.length ? callingLeads : []}
        onClose={() => setLogModalOpen(false)}
        onSaved={() => loadDashboard()}
      />
    </div>
  );
}
