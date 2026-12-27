import React, { useEffect, useState, useCallback } from 'react';
import {
  Mail,
  Upload,
  Download,
  Plus,
  Trash2,
  Search,
  SendHorizontal,
  Edit2,
  ExternalLink,
  PhoneCall,
  X,
  Save,
  FolderKanban,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { crmApi } from '../lib/crmApi';
import { useAuth } from '../lib/auth';
import { exportEmailLeads } from '../lib/spreadsheet';
import BulkImportModal from '../components/BulkImportModal';
import type { EmailLead, TeamMember } from '../types/crm';

const STATUS_BADGE: Record<string, string> = {
  New: 'bg-gray-100 text-gray-700',
  Contacted: 'bg-blue-100 text-blue-700',
  Replied: 'bg-indigo-100 text-indigo-700',
  Interested: 'bg-green-100 text-green-700',
  'Meeting Booked': 'bg-emerald-100 text-emerald-800',
  'Not Interested': 'bg-red-100 text-red-700',
  Bounced: 'bg-orange-100 text-orange-700',
  Unsubscribed: 'bg-slate-200 text-slate-700',
};

export default function EmailLeads() {
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth();
  const [leads, setLeads] = useState<EmailLead[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [leadStatuses, setLeadStatuses] = useState<string[]>([
    'New',
    'Contacted',
    'Replied',
    'Interested',
    'Meeting Booked',
    'Not Interested',
    'Bounced',
  ]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [bucketFilter, setBucketFilter] = useState('');

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBucketUserId, setBulkBucketUserId] = useState('');
  const [bulkStatus, setBulkStatus] = useState('');

  const [showImport, setShowImport] = useState(false);
  const [editingLead, setEditingLead] = useState<EmailLead | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    Promise.all([crmApi.getTeamMembers(false), crmApi.getSettings()])
      .then(([membersData, settingsData]) => {
        setTeamMembers(membersData);
        if (settingsData.lead_statuses?.length) {
          setLeadStatuses(settingsData.lead_statuses);
        }
      })
      .catch((err: any) => toast.error(err?.message || 'Failed to load filter options'));
  }, []);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const leadsData = await crmApi.getEmailLeads({
        search: debouncedSearch || undefined,
        status: statusFilter || undefined,
        bucket: isAdmin ? (bucketFilter || undefined) : undefined,
      });
      setLeads(leadsData);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load email leads');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, statusFilter, bucketFilter, isAdmin]);

  useEffect(() => {
    loadData();
  }, [loadData]);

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

  const handleQuickUpdate = async (id: string, patch: Partial<EmailLead>) => {
    try {
      const updated = await crmApi.updateEmailLead(id, patch);
      setLeads((prev) => prev.map((l) => (l.id === id ? updated : l)));
      toast.success('Updated');
    } catch (err: any) {
      toast.error(err.message || 'Failed to update');
    }
  };

  const handleBulkAssignBucket = async () => {
    if (selectedIds.length === 0) return;
    if (!bulkBucketUserId && !bulkStatus) {
      toast.error('Select a User Bucket or Lead Status to apply');
      return;
    }
    try {
      await crmApi.bulkAssignEmailLeads({
        ids: selectedIds,
        assigned_user_id: bulkBucketUserId || undefined,
        lead_status: bulkStatus || undefined,
      });
      toast.success(`Updated ${selectedIds.length} email leads`);
      setBulkBucketUserId('');
      setBulkStatus('');
      setSelectedIds([]);
      loadData();
    } catch (err: any) {
      toast.error(err.message || 'Bulk assign failed');
    }
  };

  const handleSaveEdit = async () => {
    if (!editingLead) return;
    try {
      const updated = await crmApi.updateEmailLead(editingLead.id, editingLead);
      setLeads((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      setEditingLead(null);
      toast.success('Email lead saved');
    } catch (err: any) {
      toast.error(err.message || 'Failed to save lead');
    }
  };

  const handleBulkDelete = async () => {
    try {
      if (selectedIds.length > 0) {
        await crmApi.bulkDeleteEmailLeads(selectedIds, false);
        toast.success(`Deleted ${selectedIds.length} email leads`);
      } else if (isAdmin) {
        await crmApi.bulkDeleteEmailLeads([], true);
        toast.success('Deleted all email leads');
      }
      setSelectedIds([]);
      setShowDeleteConfirm(false);
      loadData();
    } catch (err: any) {
      toast.error(err.message || 'Delete failed');
    }
  };

  const handleSendToCalling = async (lead: EmailLead) => {
    try {
      await crmApi.createCallingLead({
        dr: lead.dr,
        first_name: lead.first_name,
        last_name: lead.last_name,
        email: lead.email,
        company_name: lead.company_name,
        website: lead.website,
        phone: lead.phone,
        notes: lead.notes,
        assigned_user_id: lead.assigned_user_id || user?.id,
        assigned_to: lead.assigned_to || user?.name,
        worked_by: lead.assigned_to || user?.name,
        call_status: 'Not Called',
      });
      toast.success('Added to Cold Calling Bucket');
    } catch (err: any) {
      toast.error(err.message || 'Failed to copy to calling list');
    }
  };

  const exportTarget = selectedIds.length > 0 ? leads.filter((l) => selectedIds.includes(l.id)) : leads;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">
            Email Leads
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => navigate('/add-lead?target=email')}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 text-white text-sm font-medium rounded-lg hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            <span>Add Lead</span>
          </button>

          <button
            onClick={() => setShowImport(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700"
          >
            <Upload className="h-4 w-4" />
            <span>Import CSV / Excel</span>
          </button>

          <button
            onClick={() => exportEmailLeads(exportTarget, 'xlsx')}
            disabled={exportTarget.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-white border text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            <span>Export Excel</span>
          </button>

          <button
            onClick={() => exportEmailLeads(exportTarget, 'csv')}
            disabled={exportTarget.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-white border text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            <span>Export CSV</span>
          </button>

          {isAdmin && selectedIds.length > 0 && (
            <button
              onClick={() => navigate('/sequences', { state: { selectedLeads: selectedIds, leadSource: 'email' } })}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
            >
              <SendHorizontal className="h-4 w-4" />
              <span>Add to Sequence ({selectedIds.length})</span>
            </button>
          )}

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
      </div>

      {/* Bulk Assign to Production Bucket Bar (Admin only) */}
      {isAdmin && selectedIds.length > 0 && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold text-indigo-900 flex items-center gap-1.5">
            <FolderKanban className="h-4 w-4" />
            {selectedIds.length} selected:
          </span>
          <select
            value={bulkBucketUserId}
            onChange={(e) => setBulkBucketUserId(e.target.value)}
            className="text-sm border-indigo-200 rounded-lg bg-white"
          >
            <option value="">Assign to Production Bucket...</option>
            {teamMembers.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
          <select
            value={bulkStatus}
            onChange={(e) => setBulkStatus(e.target.value)}
            className="text-sm border-indigo-200 rounded-lg bg-white"
          >
            <option value="">Set Lead Status...</option>
            {leadStatuses.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <button
            onClick={handleBulkAssignBucket}
            className="px-3.5 py-1.5 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
          >
            Apply to Selected
          </button>
          <button
            onClick={() => setSelectedIds([])}
            className="text-xs text-indigo-700 hover:underline ml-auto"
          >
            Clear selection
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white p-4 rounded-xl border shadow-sm flex flex-wrap gap-3 items-center">
        <div className="flex-1 min-w-[220px] relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <input
            type="text"
            placeholder="Search by Dr., Name, Email, Company, Website, Ph#..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-sm border rounded-lg focus:ring-blue-500 focus:border-blue-500"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-sm border rounded-lg bg-white"
        >
          <option value="">All Lead Statuses</option>
          {leadStatuses.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        {isAdmin && (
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
        )}
        <span className="text-xs font-medium text-gray-500 ml-auto">
          Showing {leads.length} email {leads.length === 1 ? 'record' : 'records'}
        </span>
      </div>

      {/* Table */}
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
                <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase">First Name</th>
                <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Last Name</th>
                <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase bg-blue-50/60">Email</th>
                <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Company Name</th>
                <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Website</th>
                <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Ph#</th>
                <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Status</th>
                {isAdmin && (
                  <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600 uppercase">Production Bucket</th>
                )}
                <th className="px-3 py-3 text-right text-xs font-semibold text-gray-600 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 bg-white">
              {loading ? (
                <tr>
                  <td colSpan={isAdmin ? 11 : 10} className="px-4 py-10 text-center text-gray-500">
                    Loading email leads...
                  </td>
                </tr>
              ) : leads.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 11 : 10} className="px-4 py-12 text-center text-gray-500">
                    No email leads in this bucket yet. Click <strong>Import CSV / Excel</strong> or <strong>Add Lead</strong>.
                  </td>
                </tr>
              ) : (
                leads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-gray-50">
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(lead.id)}
                        onChange={() => toggleSelect(lead.id)}
                        className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                      />
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-gray-700">{lead.dr || '-'}</td>
                    <td className="px-3 py-3 whitespace-nowrap font-medium text-gray-900">{lead.first_name || '-'}</td>
                    <td className="px-3 py-3 whitespace-nowrap font-medium text-gray-900">{lead.last_name || '-'}</td>
                    <td className="px-3 py-3 whitespace-nowrap bg-blue-50/30">
                      {lead.email ? (
                        <a href={`mailto:${lead.email}`} className="text-blue-700 hover:underline font-medium">
                          {lead.email}
                        </a>
                      ) : (
                        <span className="text-gray-400">-</span>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-gray-800">{lead.company_name || '-'}</td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {lead.website ? (
                        <a
                          href={lead.website.startsWith('http') ? lead.website : `https://${lead.website}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-blue-600 hover:underline max-w-[160px] truncate"
                        >
                          <span className="truncate">{lead.website}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="text-gray-400">-</span>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-gray-700">{lead.phone || '-'}</td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <select
                        value={lead.lead_status || 'New'}
                        onChange={(e) => handleQuickUpdate(lead.id, { lead_status: e.target.value })}
                        className={`text-xs font-medium rounded-full px-2.5 py-1 border-0 cursor-pointer ${
                          STATUS_BADGE[lead.lead_status] || 'bg-gray-100 text-gray-700'
                        }`}
                      >
                        {leadStatuses.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </td>
                    {isAdmin && (
                      <td className="px-3 py-3 whitespace-nowrap">
                        <select
                          value={lead.assigned_user_id || ''}
                          onChange={(e) => {
                            const rep = teamMembers.find((m) => m.id === e.target.value);
                            handleQuickUpdate(lead.id, {
                              assigned_user_id: e.target.value,
                              assigned_to: rep?.name || '',
                            });
                          }}
                          className="text-xs border-gray-200 rounded-md py-1 px-2"
                        >
                          <option value="">Unassigned</option>
                          {teamMembers.map((m) => (
                            <option key={m.id} value={m.id}>{m.name}</option>
                          ))}
                        </select>
                      </td>
                    )}
                    <td className="px-3 py-3 whitespace-nowrap text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => handleSendToCalling(lead)}
                          title="Copy to Cold Calling Bucket"
                          className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-md"
                        >
                          <PhoneCall className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => setEditingLead(lead)}
                          title="Edit"
                          className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-md"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button
                          onClick={async () => {
                            await crmApi.deleteEmailLead(lead.id);
                            setLeads((prev) => prev.filter((l) => l.id !== lead.id));
                            toast.success('Deleted');
                          }}
                          title="Delete"
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <BulkImportModal
        mode="email"
        isOpen={showImport}
        onClose={() => setShowImport(false)}
        onSuccess={loadData}
      />

      {editingLead && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-2xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="text-lg font-semibold">Edit Email Lead</h3>
              <button onClick={() => setEditingLead(null)} className="text-gray-400 hover:text-gray-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Dr.</label>
                <input
                  value={editingLead.dr}
                  onChange={(e) => setEditingLead({ ...editingLead, dr: e.target.value })}
                  className="w-full rounded-lg border-gray-300"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">First Name</label>
                <input
                  value={editingLead.first_name}
                  onChange={(e) => setEditingLead({ ...editingLead, first_name: e.target.value })}
                  className="w-full rounded-lg border-gray-300"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Last Name</label>
                <input
                  value={editingLead.last_name}
                  onChange={(e) => setEditingLead({ ...editingLead, last_name: e.target.value })}
                  className="w-full rounded-lg border-gray-300"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Email</label>
                <input
                  type="email"
                  value={editingLead.email}
                  onChange={(e) => setEditingLead({ ...editingLead, email: e.target.value })}
                  className="w-full rounded-lg border-gray-300"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Company Name</label>
                <input
                  value={editingLead.company_name}
                  onChange={(e) => setEditingLead({ ...editingLead, company_name: e.target.value })}
                  className="w-full rounded-lg border-gray-300"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Website</label>
                <input
                  value={editingLead.website}
                  onChange={(e) => setEditingLead({ ...editingLead, website: e.target.value })}
                  className="w-full rounded-lg border-gray-300"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Ph#</label>
                <input
                  value={editingLead.phone}
                  onChange={(e) => setEditingLead({ ...editingLead, phone: e.target.value })}
                  className="w-full rounded-lg border-gray-300"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Lead Status</label>
                <select
                  value={editingLead.lead_status}
                  onChange={(e) => setEditingLead({ ...editingLead, lead_status: e.target.value })}
                  className="w-full rounded-lg border-gray-300"
                >
                  {leadStatuses.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-gray-600 mb-1">Notes</label>
                <textarea
                  rows={3}
                  value={editingLead.notes}
                  onChange={(e) => setEditingLead({ ...editingLead, notes: e.target.value })}
                  className="w-full rounded-lg border-gray-300"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <button
                onClick={() => setEditingLead(null)}
                className="px-4 py-2 text-sm border rounded-lg hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveEdit}
                className="flex items-center gap-1.5 px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700"
              >
                <Save className="h-4 w-4" />
                <span>Save Changes</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {showDeleteConfirm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl p-6 max-w-md w-full space-y-4">
            <h3 className="text-lg font-semibold text-red-600">Confirm Deletion</h3>
            <p className="text-sm text-gray-600">
              Delete {selectedIds.length > 0 ? `${selectedIds.length} selected email leads` : 'ALL email leads'}? This cannot be undone.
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
