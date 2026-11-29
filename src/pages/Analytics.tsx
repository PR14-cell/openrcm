import React, { useEffect, useState, useCallback } from 'react';
import {
  BarChart3,
  Users,
  PhoneCall,
  Calendar,
  TrendingUp,
  Download,
  Mail,
  Clock,
  CheckCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { crmApi } from '../lib/crmApi';
import { useAuth } from '../lib/auth';
import { getLocalTodayDate } from '../lib/utils';
import { exportTeamProductionReport } from '../lib/spreadsheet';
import type { ProductionAnalytics, TeamMember } from '../types/crm';

export default function Analytics() {
  const { isAdmin } = useAuth();
  const [data, setData] = useState<ProductionAnalytics | null>(null);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);

  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [workedBy, setWorkedBy] = useState('');

  const loadAnalytics = useCallback(async () => {
    try {
      setLoading(true);
      const [prod, members] = await Promise.all([
        crmApi.getProductionAnalytics({
          start_date: startDate || undefined,
          end_date: endDate || undefined,
          worked_by: workedBy || undefined,
        }),
        crmApi.getTeamMembers(false),
      ]);
      setData(prod);
      setTeamMembers(members);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load production analytics');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, workedBy]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const setPresetRange = (days: number | null) => {
    if (days === null) {
      setStartDate('');
      setEndDate('');
      return;
    }
    setStartDate(getLocalTodayDate(-days));
    setEndDate(getLocalTodayDate());
  };

  if (loading && !data) {
    return <div className="p-8 text-center text-gray-500">Loading team production analytics...</div>;
  }

  const summary = data?.summary;
  const teamStats = data?.team_production || [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">
            {isAdmin ? 'Team Production' : 'My Production'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => exportTeamProductionReport(teamStats, 'xlsx')}
            disabled={teamStats.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-white border text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            <span>Export Production Excel</span>
          </button>
          <button
            onClick={() => exportTeamProductionReport(teamStats, 'csv')}
            disabled={teamStats.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-white border text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white p-4 rounded-xl border shadow-sm flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setPresetRange(0)}
            className="px-2.5 py-1.5 text-xs font-medium bg-gray-100 hover:bg-gray-200 rounded-lg"
          >
            Today
          </button>
          <button
            onClick={() => setPresetRange(7)}
            className="px-2.5 py-1.5 text-xs font-medium bg-gray-100 hover:bg-gray-200 rounded-lg"
          >
            Last 7 Days
          </button>
          <button
            onClick={() => setPresetRange(30)}
            className="px-2.5 py-1.5 text-xs font-medium bg-gray-100 hover:bg-gray-200 rounded-lg"
          >
            Last 30 Days
          </button>
          <button
            onClick={() => setPresetRange(null)}
            className="px-2.5 py-1.5 text-xs font-medium bg-gray-100 hover:bg-gray-200 rounded-lg"
          >
            All Time
          </button>
        </div>

        <div className="flex items-center gap-2 text-sm">
          <span className="text-xs text-gray-500">From:</span>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="px-2.5 py-1.5 text-sm border rounded-lg"
          />
          <span className="text-xs text-gray-500">To:</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="px-2.5 py-1.5 text-sm border rounded-lg"
          />
        </div>

        {isAdmin && (
          <select
            value={workedBy}
            onChange={(e) => setWorkedBy(e.target.value)}
            className="px-3 py-1.5 text-sm border rounded-lg bg-white ml-auto"
          >
            <option value="">All Team Members</option>
            {teamMembers.map((m) => (
              <option key={m.id} value={m.name}>{m.name}</option>
            ))}
          </select>
        )}
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-xl border shadow-sm">
          <div className="flex items-center gap-2 text-xs font-medium text-gray-500">
            <PhoneCall className="h-4 w-4 text-blue-600" />
            <span>Leads Worked (In Range)</span>
          </div>
          <div className="text-2xl font-bold text-gray-900 mt-1">{summary?.total_worked_in_range ?? 0}</div>
          <div className="text-xs text-gray-500 mt-1">{summary?.worked_today ?? 0} worked today</div>
        </div>

        <div className="bg-white p-5 rounded-xl border shadow-sm">
          <div className="flex items-center gap-2 text-xs font-medium text-gray-500">
            <CheckCircle className="h-4 w-4 text-emerald-600" />
            <span>Total Call Logs Recorded</span>
          </div>
          <div className="text-2xl font-bold text-gray-900 mt-1">{summary?.total_logs_in_range ?? 0}</div>
          <div className="text-xs text-gray-500 mt-1">Across {teamStats.length} team members</div>
        </div>

        <div className="bg-white p-5 rounded-xl border shadow-sm">
          <div className="flex items-center gap-2 text-xs font-medium text-gray-500">
            <TrendingUp className="h-4 w-4 text-emerald-600" />
            <span>Interested / Meeting Booked</span>
          </div>
          <div className="text-2xl font-bold text-emerald-600 mt-1">{summary?.interested_or_booked ?? 0}</div>
          <div className="text-xs text-gray-500 mt-1">Out of {summary?.total_calling_leads ?? 0} calling leads</div>
        </div>

        <div className="bg-white p-5 rounded-xl border shadow-sm">
          <div className="flex items-center gap-2 text-xs font-medium text-gray-500">
            <Calendar className="h-4 w-4 text-amber-600" />
            <span>Follow-Ups Pending</span>
          </div>
          <div className="text-2xl font-bold text-amber-600 mt-1">
            {(summary?.follow_ups_due_today ?? 0) + (summary?.follow_ups_overdue ?? 0)}
          </div>
          <div className="text-xs text-red-600 mt-1">{summary?.follow_ups_overdue ?? 0} overdue</div>
        </div>
      </div>

      {/* Team Production Leaderboard */}
      <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b flex items-center justify-between">
          <h2 className="text-base font-semibold text-gray-900 flex items-center gap-2">
            <Users className="h-5 w-5 text-blue-600" />
            <span>Production by Team Member</span>
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Team Member</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Role</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Daily Goal Progress</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600 uppercase">Leads Worked</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600 uppercase">Call Logs</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600 uppercase">Interested / Booked</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600 uppercase">Callbacks</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600 uppercase">Not Interested / DNC</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600 uppercase">Conversion %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {teamStats.map((rep) => {
                const pct = Math.min(100, Math.round((rep.worked_today / (rep.daily_call_target || 50)) * 100));
                return (
                  <tr key={rep.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium text-gray-900">{rep.name}</td>
                    <td className="px-4 py-3 text-gray-500">{rep.role}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-24 bg-gray-200 rounded-full h-2 overflow-hidden">
                          <div className="bg-blue-600 h-2 rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="text-xs text-gray-600">
                          {rep.worked_today} / {rep.daily_call_target}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">{rep.total_worked}</td>
                    <td className="px-4 py-3 text-right text-gray-700">{rep.calls_logged}</td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-600">{rep.interested_or_booked}</td>
                    <td className="px-4 py-3 text-right text-blue-600">{rep.callbacks_scheduled}</td>
                    <td className="px-4 py-3 text-right text-red-600">{rep.not_interested}</td>
                    <td className="px-4 py-3 text-right font-bold text-gray-900">{rep.conversion_rate}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Call Status Breakdown & Email Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border shadow-sm p-5">
          <h3 className="text-base font-semibold text-gray-900 mb-4">Call Status Breakdown</h3>
          <div className="space-y-2.5">
            {(data?.call_statuses || []).map((item) => {
              const total = summary?.total_calling_leads || 1;
              const pct = Math.round((item.count / total) * 100);
              return (
                <div key={item.status} className="space-y-1">
                  <div className="flex justify-between text-xs font-medium">
                    <span className="text-gray-700">{item.status}</span>
                    <span className="text-gray-900">{item.count} ({pct}%)</span>
                  </div>
                  <div className="w-full bg-gray-100 rounded-full h-2">
                    <div className="bg-emerald-500 h-2 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
            {(data?.call_statuses || []).length === 0 && (
              <p className="text-sm text-gray-500">No calling data recorded yet.</p>
            )}
          </div>
        </div>

        <div className="bg-white rounded-xl border shadow-sm p-5">
          <h3 className="text-base font-semibold text-gray-900 mb-4 flex items-center gap-2">
            <Mail className="h-5 w-5 text-blue-600" />
            <span>Email Outreach Statuses & Stats</span>
          </h3>
          <div className="grid grid-cols-4 gap-3 mb-4 text-center">
            <div className="bg-blue-50 p-3 rounded-lg">
              <div className="text-xs text-blue-700">Sent</div>
              <div className="text-lg font-bold text-blue-900">{data?.email_stats.total_sent ?? 0}</div>
            </div>
            <div className="bg-green-50 p-3 rounded-lg">
              <div className="text-xs text-green-700">Opened</div>
              <div className="text-lg font-bold text-green-900">{data?.email_stats.total_opened ?? 0}</div>
            </div>
            <div className="bg-indigo-50 p-3 rounded-lg">
              <div className="text-xs text-indigo-700">Clicked</div>
              <div className="text-lg font-bold text-indigo-900">{data?.email_stats.total_clicked ?? 0}</div>
            </div>
            <div className="bg-red-50 p-3 rounded-lg">
              <div className="text-xs text-red-700">Bounced</div>
              <div className="text-lg font-bold text-red-900">{data?.email_stats.total_bounced ?? 0}</div>
            </div>
          </div>
          <div className="space-y-2">
            {(data?.email_statuses || []).map((st) => (
              <div key={st.status} className="flex justify-between text-xs py-1 border-b last:border-0">
                <span className="text-gray-700 font-medium">{st.status}</span>
                <span className="font-bold text-gray-900">{st.count} leads</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Recent Activity Log */}
      <div className="bg-white rounded-xl border shadow-sm p-5">
        <h3 className="text-base font-semibold text-gray-900 mb-3 flex items-center gap-2">
          <Clock className="h-5 w-5 text-gray-500" />
          <span>Recent Team Call Activity</span>
        </h3>
        {(data?.recent_logs || []).length === 0 ? (
          <p className="text-sm text-gray-500">No call activity logged yet.</p>
        ) : (
          <div className="divide-y max-h-72 overflow-y-auto text-sm">
            {data?.recent_logs.map((log) => (
              <div key={log.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-gray-900">{log.worked_by || 'Unassigned'}</span>{' '}
                  <span className="text-gray-500">marked</span>{' '}
                  <span className="px-2 py-0.5 text-xs rounded-full bg-gray-100 font-medium">
                    {log.call_status}
                  </span>
                  {log.notes && <span className="text-gray-600 ml-2">— {log.notes}</span>}
                </div>
                <div className="text-xs text-gray-500">
                  Work Date: {log.work_date || '-'}
                  {log.follow_up_date && ` • Follow Up: ${log.follow_up_date}`}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
