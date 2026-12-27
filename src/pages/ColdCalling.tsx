import React, { useEffect, useState, useCallback } from 'react';
import {
  Phone,
  PhoneCall,
  Upload,
  Download,
  Plus,
  Search,
  Trash2,
  Edit2,
  ExternalLink,
  Calendar,
  UserCheck,
  Bot,
  CheckCircle,
  FolderKanban,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { crmApi } from '../lib/crmApi';
import { useAuth } from '../lib/auth';
import { getLocalTodayDate } from '../lib/utils';
import { exportCallingLeads } from '../lib/spreadsheet';
import BulkImportModal from '../components/BulkImportModal';
import LogInteractionModal from '../components/LogInteractionModal';
import CallScriptEditor from '../components/CallScriptEditor';
import { defaultCallScript, placeCall } from '../lib/vapi';
import type { CallingLead, TeamMember } from '../types/crm';

const CALL_STATUS_COLORS: Record<string, string> = {
  'Not Called': 'bg-gray-100 text-gray-700',
  'Attempted / No Answer': 'bg-slate-100 text-slate-700',
  Voicemail: 'bg-amber-100 text-amber-800',
  Gatekeeper: 'bg-orange-100 text-orange-800',
  'Callback Scheduled': 'bg-blue-100 text-blue-700',
  Interested: 'bg-green-100 text-green-800',
  'Meeting Booked': 'bg-emerald-100 text-emerald-800',
  'Not Interested': 'bg-red-100 text-red-700',
  'Wrong Number': 'bg-rose-100 text-rose-700',
  DNC: 'bg-red-200 text-red-900',
};

function addDaysToToday(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().split('T')[0];
}

export default function ColdCalling() {
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth();
  const [activeTab, setActiveTab] = useState<'tracker' | 'ai-dialer'>('tracker');
  const [leads, setLeads] = useState<CallingLead[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [callStatuses, setCallStatuses] = useState<string[]>([
    'Not Called',
    'Attempted / No Answer',
    'Voicemail',
    'Gatekeeper',
    'Callback Scheduled',
    'Interested',
    'Meeting Booked',
    'Not Interested',
    'Wrong Number',
    'DNC',
  ]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [workedByFilter, setWorkedByFilter] = useState('');
  const [bucketFilter, setBucketFilter] = useState('');
  const [workDateFilter, setWorkDateFilter] = useState('');
  const [followUpFilter, setFollowUpFilter] = useState('');

  // Selection & Modals
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showImport, setShowImport] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Bulk assign bar
  const [bulkBucketUserId, setBulkBucketUserId] = useState('');
  const [bulkStatus, setBulkStatus] = useState('');
  const [bulkFollowUp, setBulkFollowUp] = useState('');

  // Log Interaction Modal
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [logModalLead, setLogModalLead] = useState<CallingLead | null>(null);

  // AI Dialer (VAPI) state
  const [callScript, setCallScript] = useState(defaultCallScript);
  const [vapiLeadId, setVapiLeadId] = useState('');
  const [vapiPhone, setVapiPhone] = useState('');
  const [vapiLoading, setVapiLoading] = useState(false);
  const [vapiResult, setVapiResult] = useState<any>(null);

  const today = getLocalTodayDate();
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    Promise.all([crmApi.getTeamMembers(false), crmApi.getSettings()])
      .then(([membersData, settingsData]) => {
        setTeamMembers(membersData);
        if (settingsData.call_statuses?.length) {
          setCallStatuses(settingsData.call_statuses);
        }
      })
      .catch((err: any) => toast.error(err?.message || 'Failed to load filter options'));
  }, []);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const leadsData = await crmApi.getCallingLeads({
        search: debouncedSearch || undefined,
        call_status: statusFilter || undefined,
        worked_by: workedByFilter || undefined,
        work_date: workDateFilter || undefined,
        follow_up_filter: followUpFilter || undefined,
        bucket: isAdmin ? (bucketFilter || undefined) : undefined,
      });
      setLeads(leadsData);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load calling leads');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, statusFilter, workedByFilter, bucketFilter, workDateFilter, followUpFilter, isAdmin]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleQuickStatusChange = async (lead: CallingLead, newStatus: string) => {
    try {
      const repName = isAdmin ? (lead.worked_by || user?.name || '') : (user?.name || '');
      const res = await crmApi.logCallActivity(lead.id, {
        call_status: newStatus,
        work_date: today,
        worked_by: repName,
        notes: lead.notes,
        follow_up_date: lead.follow_up_date,
      });
      setLeads((prev) => prev.map((l) => (l.id === lead.id ? res.data : l)));
      toast.success(`Status updated to ${newStatus}`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to update status');
    }
  };

  const handleBulkAssign = async () => {
    if (selectedIds.length === 0) return;
    if (!bulkBucketUserId && !bulkStatus && !bulkFollowUp) {
      toast.error('Select at least one field to update');
      return;
    }
    try {
      await crmApi.bulkAssignCallingLeads({
        ids: selectedIds,
        assigned_user_id: isAdmin && bulkBucketUserId ? bulkBucketUserId : undefined,
        call_status: bulkStatus || undefined,
        follow_up_date: bulkFollowUp || undefined,
        work_date: bulkStatus ? today : undefined,
      });
      toast.success(`Updated ${selectedIds.length} calling leads`);
      setBulkBucketUserId('');
      setBulkStatus('');
      setBulkFollowUp('');
      setSelectedIds([]);
      loadData();
    } catch (err: any) {
      toast.error(err.message || 'Bulk update failed');
    }
  };

  const handleBulkDelete = async () => {
    try {
      if (selectedIds.length > 0) {
        await crmApi.bulkDeleteCallingLeads(selectedIds, false);
        toast.success(`Deleted ${selectedIds.length} calling leads`);
      } else if (isAdmin) {
        await crmApi.bulkDeleteCallingLeads([], true);
        toast.success('Deleted all calling leads');
      }
      setSelectedIds([]);
      setShowDeleteConfirm(false);
      loadData();
    } catch (err: any) {
      toast.error(err.message || 'Delete failed');
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (leads.length === 0) return;
    if (selectedIds.length === leads.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(leads.map((l) => l.id));
    }
  };

  const handlePlaceVapiCall = async () => {
    if (!vapiLeadId || !vapiPhone) {
      toast.error('Select a lead and verify phone number');
      return;
    }
    const leadObj = leads.find((l) => l.id === vapiLeadId);
    if (!leadObj) return;

    setVapiLoading(true);
    setVapiResult(null);
    try {
      const res = await placeCall(vapiPhone, leadObj, callScript);
      setVapiResult(res);
      toast.success('AI Call initiated via VAPI');
    } catch (err: any) {
      toast.error(err.message || 'Failed to initiate AI call');
    } finally {
      setVapiLoading(false);
    }
  };

  const workedTodayCount = leads.filter((l) => l.work_date === today).length;
  const dueTodayCount = leads.filter((l) => l.follow_up_date === today).length;
  const overdueCount = leads.filter(
    (l) =>
      l.follow_up_date &&
      l.follow_up_date < today &&
      !['Not Interested', 'DNC', 'Wrong Number', 'Meeting Booked'].includes(l.call_status)
  ).length;
  const interestedCount = leads.filter((l) =>
    ['Interested', 'Meeting Booked'].includes(l.call_status)
  ).length;

  const exportTarget = selectedIds.length > 0 ? leads.filter((l) => selectedIds.includes(l.id)) : leads;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">
            Cold Calling
          </h1>
        </div>

        <div className="flex items-center gap-2 bg-gray-100 p-1 rounded-lg">
          <button
            onClick={() => setActiveTab('tracker')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium ${
              activeTab === 'tracker' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'
            }`}
          >
            <PhoneCall className="h-4 w-4" />
            <span>Calling Tracker</span>
          </button>
          {isAdmin && (
            <button
              onClick={() => setActiveTab('ai-dialer')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium ${
                activeTab === 'ai-dialer' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'
              }`}
            >
              <Bot className="h-4 w-4" />
              <span>AI Voice Dialer (VAPI)</span>
            </button>
          )}
        </div>
      </div>

      {activeTab === 'tracker' ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="bg-white p-3.5 rounded-xl border shadow-sm">
              <div className="text-xs font-medium text-gray-500">{isAdmin ? 'Total Calling List' : 'In My Bucket'}</div>
              <div className="text-xl font-bold text-gray-900 mt-0.5">{leads.length}</div>
            </div>
            <div className="bg-white p-3.5 rounded-xl border shadow-sm">
              <div className="text-xs font-medium text-gray-500">Worked Today</div>
              <div className="text-xl font-bold text-blue-600 mt-0.5">{workedTodayCount}</div>
            </div>
            <button
              onClick={() => setFollowUpFilter(followUpFilter === 'due_today' ? '' : 'due_today')}
              className={`text-left p-3.5 rounded-xl border shadow-sm transition-colors ${
                followUpFilter === 'due_today' ? 'bg-amber-50 border-amber-300' : 'bg-white hover:bg-gray-50'
              }`}
            >
              <div className="text-xs font-medium text-amber-700">Follow-Ups Today</div>
              <div className="text-xl font-bold text-amber-700 mt-0.5">{dueTodayCount}</div>
            </button>
            <button
              onClick={() => setFollowUpFilter(followUpFilter === 'overdue' ? '' : 'overdue')}
              className={`text-left p-3.5 rounded-xl border shadow-sm transition-colors ${
                followUpFilter === 'overdue' ? 'bg-red-50 border-red-300' : 'bg-white hover:bg-gray-50'
              }`}
            >
              <div className="text-xs font-medium text-red-600">Overdue Follow-Ups</div>
              <div className="text-xl font-bold text-red-600 mt-0.5">{overdueCount}</div>
            </button>
            <div className="bg-white p-3.5 rounded-xl border shadow-sm">
              <div className="text-xs font-medium text-emerald-700">Interested / Booked</div>
              <div className="text-xl font-bold text-emerald-600 mt-0.5">{interestedCount}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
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
                onClick={() => navigate('/add-lead?target=calling')}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 text-white text-sm font-medium rounded-lg hover:bg-emerald-700"
              >
                <Plus className="h-4 w-4" />
                <span>Add Calling Lead</span>
              </button>
              <button
                onClick={() => setShowImport(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700"
              >
                <Upload className="h-4 w-4" />
                <span>Import Calling CSV / Excel</span>
              </button>
              <button
                onClick={() => exportCallingLeads(exportTarget, 'xlsx')}
                disabled={exportTarget.length === 0}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-white border text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50 disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                <span>Export Excel</span>
              </button>
              <button
                onClick={() => exportCallingLeads(exportTarget, 'csv')}
                disabled={exportTarget.length === 0}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-white border text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50 disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                <span>Export CSV</span>
              </button>
            </div>

            {(isAdmin || selectedIds.length > 0) && (
              <button
                onClick={() => setShowDeleteConfirm(true)}
                disabled={leads.length === 0}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-red-600 text-white text-sm font-medium rounded-lg hover:bg-red-700 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                <span>{selectedIds.length > 0 ? `Delete (${selectedIds.length})` : 'Delete All'}</span>
              </button>
            )}
          </div>

          {selectedIds.length > 0 && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 flex flex-wrap items-center gap-3">
              <span className="text-sm font-semibold text-blue-900 flex items-center gap-1.5">
                <FolderKanban className="h-4 w-4" />
                {selectedIds.length} selected:
              </span>
              {isAdmin && (
                <select
                  value={bulkBucketUserId}
                  onChange={(e) => setBulkBucketUserId(e.target.value)}
                  className="text-sm border-blue-200 rounded-lg bg-white"
                >
                  <option value="">Assign to User Bucket...</option>
                  {teamMembers.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
              )}
              <select
                value={bulkStatus}
                onChange={(e) => setBulkStatus(e.target.value)}
                className="text-sm border-blue-200 rounded-lg bg-white"
              >
                <option value="">Set Call Status...</option>
                {callStatuses.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <input
                type="date"
                value={bulkFollowUp}
                onChange={(e) => setBulkFollowUp(e.target.value)}
                title="Set Follow Up Date"
                className="text-sm border-blue-200 rounded-lg bg-white"
              />
              <button
                onClick={handleBulkAssign}
                className="px-3.5 py-1.5 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700"
              >
                Apply to Selected
              </button>
              <button
                onClick={() => setSelectedIds([])}
                className="text-xs text-blue-700 hover:underline ml-auto"
              >
                Clear selection
              </button>
            </div>
          )}

          {/* Filters */}
          <div className="bg-white p-4 rounded-xl border shadow-sm flex flex-wrap gap-3 items-center">
            <div className="flex-1 min-w-[200px] relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
              <input
                type="text"
                placeholder="Search Name, Email, Company, Ph#, Notes..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-sm border rounded-lg"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-sm border rounded-lg bg-white"
            >
              <option value="">All Call Statuses</option>
              {callStatuses.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            {isAdmin && (
              <>
                <select
                  value={bucketFilter}
                  onChange={(e) => setBucketFilter(e.target.value)}
                  className="px-3 py-2 text-sm border rounded-lg bg-white"
                >
                  <option value="">All User Buckets</option>
                  <option value="unassigned">Unassigned Pool</option>
                  {teamMembers.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}'s Bucket</option>
                  ))}
                </select>
                <select
                  value={workedByFilter}
                  onChange={(e) => setWorkedByFilter(e.target.value)}
                  className="px-3 py-2 text-sm border rounded-lg bg-white"
                >
                  <option value="">All Worked By</option>
                  {teamMembers.map((m) => (
                    <option key={m.id} value={m.name}>{m.name}</option>
                  ))}
                </select>
              </>
            )}
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-gray-500">Work Date:</span>
              <input
                type="date"
                value={workDateFilter}
                onChange={(e) => setWorkDateFilter(e.target.value)}
                className="px-2.5 py-1.5 text-sm border rounded-lg bg-white"
              />
            </div>
            <select
              value={followUpFilter}
              onChange={(e) => setFollowUpFilter(e.target.value)}
              className="px-3 py-2 text-sm border rounded-lg bg-white"
            >
              <option value="">All Follow-Ups</option>
              <option value="due_today">Follow-Up Due Today</option>
              <option value="overdue">Overdue Follow-Ups</option>
              <option value="upcoming">Upcoming Follow-Ups</option>
              <option value="scheduled">Any Scheduled Follow-Up</option>
            </select>
            {(search || statusFilter || workedByFilter || bucketFilter || workDateFilter || followUpFilter) && (
              <button
                onClick={() => {
                  setSearch('');
                  setStatusFilter('');
                  setWorkedByFilter('');
                  setBucketFilter('');
                  setWorkDateFilter('');
                  setFollowUpFilter('');
                }}
                className="text-xs text-blue-600 hover:underline"
              >
                Reset
              </button>
            )}
          </div>

          <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-3 py-3 text-left">
                      <input
                        type="checkbox"
                        checked={leads.length > 0 && selectedIds.length === leads.length}
                        onChange={toggleSelectAll}
                        className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                      />
                    </th>
                    <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Dr.</th>
                    <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Name</th>
                    <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase bg-blue-50/50">Email</th>
                    <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Company & Website</th>
                    <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Ph#</th>
                    <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Call Status</th>
                    {isAdmin && (
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Bucket</th>
                    )}
                    <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Worked By</th>
                    <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Work Date</th>
                    <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Follow Up</th>
                    <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Notes</th>
                    <th className="px-3 py-3 text-right text-xs font-semibold text-gray-600 uppercase">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 bg-white">
                  {loading ? (
                    <tr>
                      <td colSpan={isAdmin ? 13 : 12} className="px-4 py-10 text-center text-gray-500">
                        Loading calling leads...
                      </td>
                    </tr>
                  ) : leads.length === 0 ? (
                    <tr>
                      <td colSpan={isAdmin ? 13 : 12} className="px-4 py-12 text-center text-gray-500">
                        No calling leads in this bucket yet. Upload a CSV/Excel or add a lead.
                      </td>
                    </tr>
                  ) : (
                    leads.map((lead) => {
                      const isOverdue =
                        lead.follow_up_date &&
                        lead.follow_up_date < today &&
                        !['Not Interested', 'DNC', 'Wrong Number', 'Meeting Booked'].includes(lead.call_status);
                      const isDueToday = lead.follow_up_date === today;

                      return (
                        <tr key={lead.id} className="hover:bg-gray-50">
                          <td className="px-3 py-3">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(lead.id)}
                              onChange={() => toggleSelect(lead.id)}
                              className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                            />
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-gray-600">{lead.dr || '-'}</td>
                          <td className="px-3 py-3 whitespace-nowrap font-medium text-gray-900">
                            {lead.first_name} {lead.last_name}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap bg-blue-50/30">
                            {lead.email ? (
                              <a href={`mailto:${lead.email}`} className="text-blue-700 hover:underline">
                                {lead.email}
                              </a>
                            ) : (
                              <span className="text-gray-400">-</span>
                            )}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <div className="font-medium text-gray-800">{lead.company_name || '-'}</div>
                            {lead.website && (
                              <a
                                href={lead.website.startsWith('http') ? lead.website : `https://${lead.website}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline max-w-[150px] truncate"
                              >
                                <span className="truncate">{lead.website}</span>
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </a>
                            )}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            {lead.phone ? (
                              <a href={`tel:${lead.phone}`} className="text-emerald-700 font-medium hover:underline">
                                {lead.phone}
                              </a>
                            ) : (
                              <span className="text-gray-400">-</span>
                            )}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <select
                              value={lead.call_status || 'Not Called'}
                              onChange={(e) => handleQuickStatusChange(lead, e.target.value)}
                              className={`text-xs font-semibold rounded-full px-2.5 py-1 border-0 cursor-pointer ${
                                CALL_STATUS_COLORS[lead.call_status] || 'bg-gray-100 text-gray-700'
                              }`}
                            >
                              {callStatuses.map((s) => (
                                <option key={s} value={s}>{s}</option>
                              ))}
                            </select>
                          </td>
                          {isAdmin && (
                            <td className="px-3 py-3 whitespace-nowrap text-xs">
                              <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-medium">
                                {lead.assigned_to || 'Unassigned'}
                              </span>
                            </td>
                          )}
                          <td className="px-3 py-3 whitespace-nowrap text-gray-700">
                            {lead.worked_by ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-gray-100 text-xs font-medium text-gray-800">
                                <UserCheck className="h-3 w-3 text-gray-500" />
                                {lead.worked_by}
                              </span>
                            ) : (
                              <span className="text-gray-400 text-xs">-</span>
                            )}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-xs text-gray-600">
                            {lead.work_date || '-'}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-xs">
                            {lead.follow_up_date ? (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-medium ${
                                  isOverdue
                                    ? 'bg-red-100 text-red-700'
                                    : isDueToday
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-blue-50 text-blue-700'
                                }`}
                              >
                                <Calendar className="h-3 w-3" />
                                {lead.follow_up_date}
                              </span>
                            ) : (
                              <span className="text-gray-400">-</span>
                            )}
                          </td>
                          <td className="px-3 py-3 max-w-[180px]">
                            <p className="text-xs text-gray-600 truncate" title={lead.notes}>
                              {lead.notes || '-'}
                            </p>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-right">
                            <button
                              onClick={() => {
                                setLogModalLead(lead);
                                setLogModalOpen(true);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                              <span>Log Call</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl border shadow-sm p-6 space-y-4">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <Bot className="h-5 w-5 text-blue-600" />
              <span>AI Voice Outbound Call (VAPI)</span>
            </h2>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Select Calling Lead</label>
              <select
                value={vapiLeadId}
                onChange={(e) => {
                  const id = e.target.value;
                  setVapiLeadId(id);
                  const found = leads.find((l) => l.id === id);
                  setVapiPhone(found?.phone || '');
                }}
                className="w-full rounded-lg border-gray-300 text-sm"
              >
                <option value="">-- Choose a lead --</option>
                {leads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.dr} {l.first_name} {l.last_name} ({l.company_name}) - {l.phone || 'No phone'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Phone Number (E.164)</label>
              <input
                type="tel"
                value={vapiPhone}
                onChange={(e) => setVapiPhone(e.target.value)}
                placeholder="+15551234567"
                className="w-full rounded-lg border-gray-300 text-sm"
              />
            </div>
            <button
              onClick={handlePlaceVapiCall}
              disabled={vapiLoading || !vapiLeadId || !vapiPhone}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 text-white text-sm font-medium rounded-lg hover:bg-emerald-700 disabled:opacity-50"
            >
              <PhoneCall className="h-4 w-4" />
              <span>{vapiLoading ? 'Initiating AI Call...' : 'Place AI Call'}</span>
            </button>

            {vapiResult && (
              <div className="p-4 bg-green-50 border border-green-200 rounded-lg text-sm text-green-800 flex items-start gap-2">
                <CheckCircle className="h-5 w-5 text-green-600 shrink-0" />
                <div>
                  <p className="font-semibold">Call queued with VAPI</p>
                  <pre className="text-xs mt-1 whitespace-pre-wrap">{JSON.stringify(vapiResult, null, 2)}</pre>
                </div>
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border shadow-sm p-6">
            <h2 className="text-lg font-semibold mb-4">AI Call Script Configuration</h2>
            <CallScriptEditor value={callScript} onChange={setCallScript} />
          </div>
        </div>
      )}

      <LogInteractionModal
        isOpen={logModalOpen}
        lead={logModalLead}
        leadsList={leads}
        onClose={() => setLogModalOpen(false)}
        onSaved={(updated) => {
          setLeads((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
        }}
      />

      <BulkImportModal
        mode="calling"
        isOpen={showImport}
        onClose={() => setShowImport(false)}
        onSuccess={loadData}
      />

      {showDeleteConfirm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl p-6 max-w-md w-full space-y-4">
            <h3 className="text-lg font-semibold text-red-600">Confirm Deletion</h3>
            <p className="text-sm text-gray-600">
              Delete {selectedIds.length > 0 ? `${selectedIds.length} selected calling leads` : 'ALL calling leads'}?
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowDeleteConfirm(false)}
                className="px-4 py-2 text-sm border rounded-lg"
              >
                Cancel
              </button>
              <button
                onClick={handleBulkDelete}
                className="px-4 py-2 text-sm bg-red-600 text-white rounded-lg hover:bg-red-700"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
