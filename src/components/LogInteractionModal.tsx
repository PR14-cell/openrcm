import React, { useEffect, useState } from 'react';
import { X, Phone, Calendar, Clock, Save, Search, History, Edit2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { crmApi } from '../lib/crmApi';
import { useAuth } from '../lib/auth';
import { getLocalTodayDate } from '../lib/utils';
import type { CallLog, CallingLead, TeamMember } from '../types/crm';

interface LogInteractionModalProps {
  isOpen: boolean;
  lead?: CallingLead | null;
  leadsList?: CallingLead[];
  onClose: () => void;
  onSaved: (updatedLead: CallingLead) => void;
}

const QUICK_STATUSES = [
  'Attempted / No Answer',
  'Voicemail',
  'Callback Scheduled',
  'Interested',
  'Meeting Booked',
  'Not Interested',
];

function addDaysToToday(days: number): string {
  return getLocalTodayDate(days);
}

const LogInteractionModal: React.FC<LogInteractionModalProps> = ({
  isOpen,
  lead: initialLead = null,
  leadsList = [],
  onClose,
  onSaved,
}) => {
  const { user, isAdmin } = useAuth();
  const today = getLocalTodayDate();

  const [selectedLead, setSelectedLead] = useState<CallingLead | null>(initialLead);
  const [searchQuery, setSearchQuery] = useState('');
  const [allLeads, setAllLeads] = useState<CallingLead[]>(leadsList);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [callStatuses, setCallStatuses] = useState<string[]>(QUICK_STATUSES);
  const [logs, setLogs] = useState<CallLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [saving, setSaving] = useState(false);

  // Interaction fields
  const [callStatus, setCallStatus] = useState('Callback Scheduled');
  const [workDate, setWorkDate] = useState(today);
  const [workedBy, setWorkedBy] = useState(user?.name || '');
  const [followUpDate, setFollowUpDate] = useState('');
  const [notes, setNotes] = useState('');

  // Optional inline contact edit
  const [editingContact, setEditingContact] = useState(false);
  const [contactPatch, setContactPatch] = useState<Partial<CallingLead>>({});

  const quickNotes = user?.preferences?.quickNotes || [
    'Left voicemail',
    'Spoke with front desk',
    'Requested callback',
    'Interested - follow up',
  ];

  useEffect(() => {
    if (!isOpen) return;
    setSelectedLead(initialLead);
    setEditingContact(false);
    setNotes('');
    setSearchQuery('');

    Promise.all([
      crmApi.getSettings(),
      isAdmin ? crmApi.getTeamMembers(true) : Promise.resolve([]),
      leadsList.length > 0 ? Promise.resolve(leadsList) : crmApi.getCallingLeads(),
    ])
      .then(([settings, members, fetchedLeads]) => {
        if (settings.call_statuses?.length) setCallStatuses(settings.call_statuses);
        setTeamMembers(members);
        setAllLeads(fetchedLeads);
      })
      .catch((err) => {
        toast.error(err?.message || 'Failed to load interaction options');
      });
  }, [isOpen, initialLead, isAdmin, leadsList]);

  const selectedLeadId = selectedLead?.id || '';

  useEffect(() => {
    if (!isOpen || !selectedLeadId || !selectedLead) {
      setLogs([]);
      return;
    }
    const defaultDays = user?.preferences?.defaultFollowUpDays;
    setCallStatus(
      selectedLead.call_status && selectedLead.call_status !== 'Not Called'
        ? selectedLead.call_status
        : 'Attempted / No Answer'
    );
    setWorkDate(today);
    setWorkedBy(isAdmin ? (selectedLead.worked_by || user?.name || '') : (user?.name || ''));
    setFollowUpDate(selectedLead.follow_up_date || (defaultDays ? addDaysToToday(defaultDays) : ''));
    setNotes('');
    setContactPatch({
      dr: selectedLead.dr,
      first_name: selectedLead.first_name,
      last_name: selectedLead.last_name,
      email: selectedLead.email,
      company_name: selectedLead.company_name,
      website: selectedLead.website,
      address: selectedLead.address || '',
      phone: selectedLead.phone,
    });

    setLoadingLogs(true);
    crmApi
      .getCallingLeadLogs(selectedLeadId)
      .then((res) => setLogs(res))
      .catch((err) => {
        setLogs([]);
        toast.error(err?.message || 'Failed to load previous call notes');
      })
      .finally(() => setLoadingLogs(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, selectedLeadId, isAdmin, user?.name, user?.preferences?.defaultFollowUpDays, today]);

  if (!isOpen) return null;

  const alreadyWorkedOnSelectedDate = Boolean(
    selectedLead &&
      (logs.some((l) => l.work_date === workDate) ||
        (selectedLead.work_date === workDate && selectedLead.call_status !== 'Not Called'))
  );

  const filteredLeads = allLeads.filter((l) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return [l.dr, l.first_name, l.last_name, l.company_name, l.phone, l.email, l.address]
      .some((v) => String(v || '').toLowerCase().includes(q));
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLead) return;
    setSaving(true);
    try {
      if (editingContact) {
        await crmApi.updateCallingLead(selectedLead.id, contactPatch);
      }
      const res = await crmApi.logCallActivity(selectedLead.id, {
        worked_by: workedBy || user?.name || '',
        work_date: workDate || today,
        follow_up_date: followUpDate || '',
        call_status: callStatus,
        notes: notes.trim(),
        source: 'manual',
      });
      setSelectedLead(res.data);
      setLogs(res.logs);
      setNotes('');
      setEditingContact(false);
      onSaved(res.data);
      toast.success(
        res.counted_as_production
          ? 'Interaction saved (+1 production)'
          : 'Interaction saved (same-day repeat — not added to production)'
      );
    } catch (err: any) {
      toast.error(err.message || 'Failed to save interaction');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-3.5 border-b">
          <h2 className="text-base font-semibold text-gray-900">
            {selectedLead ? 'Log Call Interaction' : 'Select Lead to Log Interaction'}
          </h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {!selectedLead ? (
            <div className="space-y-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input
                  type="text"
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by name, facility, phone, or address..."
                  className="w-full pl-9"
                />
              </div>
              <div className="border rounded-md divide-y max-h-80 overflow-y-auto">
                {filteredLeads.slice(0, 30).map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setSelectedLead(l)}
                    className="w-full text-left px-4 py-2.5 hover:bg-gray-50 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-sm font-medium text-gray-900">
                        {l.dr} {l.first_name} {l.last_name}{' '}
                        <span className="text-gray-500 font-normal">• {l.company_name || 'No facility'}</span>
                      </div>
                      <div className="text-xs text-gray-500">
                        {l.phone || 'No phone'} {l.address ? `• ${l.address}` : ''}
                      </div>
                    </div>
                    <span className="text-xs px-2 py-0.5 rounded bg-gray-100 text-gray-700 shrink-0">
                      {l.call_status}
                    </span>
                  </button>
                ))}
                {filteredLeads.length === 0 && (
                  <div className="p-6 text-center text-sm text-gray-500">No matching leads found.</div>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Lead Info Header */}
              <div className="bg-gray-50 border rounded-md p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-base font-semibold text-gray-900">
                      {selectedLead.dr} {selectedLead.first_name} {selectedLead.last_name}
                    </div>
                    <div className="text-xs text-gray-600">
                      {selectedLead.company_name || 'No facility'}
                      {selectedLead.address ? ` • ${selectedLead.address}` : ''}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 mt-1 text-xs">
                      {selectedLead.phone && (
                        <a href={`tel:${selectedLead.phone}`} className="inline-flex items-center gap-1 text-blue-600 font-medium hover:underline">
                          <Phone className="h-3 w-3" />
                          {selectedLead.phone}
                        </a>
                      )}
                      {selectedLead.email && <span className="text-gray-600">{selectedLead.email}</span>}
                      {selectedLead.website && <span className="text-gray-500">{selectedLead.website}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!initialLead && (
                      <button
                        type="button"
                        onClick={() => setSelectedLead(null)}
                        className="text-xs text-blue-600 hover:underline"
                      >
                        Change Lead
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setEditingContact(!editingContact)}
                      className="inline-flex items-center gap-1 text-xs px-2 py-1 border rounded bg-white hover:bg-gray-100"
                    >
                      <Edit2 className="h-3 w-3" />
                      <span>{editingContact ? 'Hide Edit' : 'Edit Contact'}</span>
                    </button>
                  </div>
                </div>

                {editingContact && (
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t text-xs">
                    <input
                      placeholder="First Name"
                      value={contactPatch.first_name || ''}
                      onChange={(e) => setContactPatch({ ...contactPatch, first_name: e.target.value })}
                    />
                    <input
                      placeholder="Last Name"
                      value={contactPatch.last_name || ''}
                      onChange={(e) => setContactPatch({ ...contactPatch, last_name: e.target.value })}
                    />
                    <input
                      placeholder="Facility / Company"
                      value={contactPatch.company_name || ''}
                      onChange={(e) => setContactPatch({ ...contactPatch, company_name: e.target.value })}
                    />
                    <input
                      placeholder="Ph#"
                      value={contactPatch.phone || ''}
                      onChange={(e) => setContactPatch({ ...contactPatch, phone: e.target.value })}
                    />
                    <input
                      placeholder="Email"
                      value={contactPatch.email || ''}
                      onChange={(e) => setContactPatch({ ...contactPatch, email: e.target.value })}
                    />
                    <input
                      placeholder="Website"
                      value={contactPatch.website || ''}
                      onChange={(e) => setContactPatch({ ...contactPatch, website: e.target.value })}
                    />
                    <input
                      className="col-span-2"
                      placeholder="Address"
                      value={contactPatch.address || ''}
                      onChange={(e) => setContactPatch({ ...contactPatch, address: e.target.value })}
                    />
                  </div>
                )}
              </div>

              {/* Previous Notes & Earlier Calls */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-600 flex items-center gap-1.5">
                    <History className="h-3.5 w-3.5" />
                    <span>Previous Call Notes & History ({logs.length})</span>
                  </h3>
                  {selectedLead.work_date && (
                    <span className="text-xs text-gray-500">
                      Last worked: {selectedLead.work_date}
                    </span>
                  )}
                </div>

                <div className="border rounded-md bg-gray-50 max-h-44 overflow-y-auto divide-y">
                  {loadingLogs ? (
                    <div className="p-3 text-xs text-gray-500">Loading history...</div>
                  ) : logs.length === 0 ? (
                    selectedLead.notes ? (
                      <div className="p-3 text-xs space-y-1">
                        <div className="font-medium text-gray-700">Initial Note</div>
                        <p className="text-gray-800 whitespace-pre-wrap">{selectedLead.notes}</p>
                      </div>
                    ) : (
                      <div className="p-3 text-xs text-gray-500">No previous interactions logged yet.</div>
                    )
                  ) : (
                    logs.map((log) => (
                      <div key={log.id} className="p-3 text-xs space-y-1 bg-white">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-gray-900">{log.call_status}</span>
                            <span className="text-gray-500">by {log.worked_by || 'Unknown'}</span>
                          </div>
                          <span className="text-gray-500 flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {log.work_date || new Date(log.created_at).toLocaleDateString()}
                            {log.follow_up_date ? ` • Follow-up: ${log.follow_up_date}` : ''}
                          </span>
                        </div>
                        {log.notes && (
                          <p className="text-gray-700 whitespace-pre-wrap bg-gray-50 p-2 rounded border">
                            {log.notes}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Same-Day Production Notice */}
              {alreadyWorkedOnSelectedDate && (
                <div className="px-3 py-2 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-800">
                  Already worked on {workDate}. Saving this interaction will record your notes and status, and will not add extra production for the same day.
                </div>
              )}

              {/* New Interaction Form */}
              <form onSubmit={handleSubmit} className="space-y-4 border-t pt-4">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1.5">Call Status</label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {QUICK_STATUSES.map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setCallStatus(st)}
                        className={`px-2.5 py-1 text-xs rounded-md border ${
                          callStatus === st
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                  <select
                    value={callStatus}
                    onChange={(e) => setCallStatus(e.target.value)}
                    className="w-full"
                  >
                    {callStatuses.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    New Call Notes (What happened on this call?)
                  </label>
                  <div className="flex flex-wrap gap-1.5 mb-1.5">
                    {quickNotes.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => setNotes((prev) => (prev ? `${prev}\n${chip}` : chip))}
                        className="text-xs px-2 py-0.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded"
                      >
                        + {chip}
                      </button>
                    ))}
                  </div>
                  <textarea
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Write what happened on this call..."
                    className="w-full"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">Work Date</label>
                    <input
                      type="date"
                      value={workDate}
                      onChange={(e) => setWorkDate(e.target.value)}
                      className="w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">Follow-Up Date</label>
                    <input
                      type="date"
                      value={followUpDate}
                      onChange={(e) => setFollowUpDate(e.target.value)}
                      className="w-full"
                    />
                    <div className="flex gap-1 mt-1">
                      {[1, 2, 3, 7].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setFollowUpDate(addDaysToToday(d))}
                          className="text-[11px] px-1.5 py-0.5 border rounded bg-gray-50 hover:bg-gray-100"
                        >
                          +{d === 7 ? '1w' : `${d}d`}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">Worked By</label>
                    {isAdmin ? (
                      <select
                        value={workedBy}
                        onChange={(e) => setWorkedBy(e.target.value)}
                        className="w-full"
                      >
                        <option value="">-- Select User --</option>
                        {teamMembers.map((m) => (
                          <option key={m.id} value={m.name}>{m.name}</option>
                        ))}
                      </select>
                    ) : (
                      <input type="text" readOnly value={user?.name || ''} className="w-full bg-gray-50" />
                    )}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-sm border rounded-md hover:bg-gray-50"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Save className="h-4 w-4" />
                    <span>{saving ? 'Saving...' : 'Save Interaction'}</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default LogInteractionModal;
