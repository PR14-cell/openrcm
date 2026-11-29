import React, { useEffect, useState } from 'react';
import { Upload, FileSpreadsheet, X, CheckCircle, AlertCircle, Download, FolderKanban } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  EMAIL_IMPORT_FIELDS,
  CALLING_IMPORT_FIELDS,
  parseSpreadsheetFile,
  autoMapHeaders,
  applyColumnMapping,
  downloadImportTemplate,
} from '../lib/spreadsheet';
import { crmApi } from '../lib/crmApi';
import { useAuth } from '../lib/auth';
import type { TeamMember } from '../types/crm';

interface BulkImportModalProps {
  mode: 'email' | 'calling';
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

const BulkImportModal: React.FC<BulkImportModalProps> = ({ mode, isOpen, onClose, onSuccess }) => {
  const { user, isAdmin } = useAuth();
  const fields = mode === 'email' ? EMAIL_IMPORT_FIELDS : CALLING_IMPORT_FIELDS;

  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, any>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [skipDuplicates, setSkipDuplicates] = useState(true);

  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [distributionMode, setDistributionMode] = useState<'single' | 'round_robin' | 'unassigned'>('single');
  const [assignBucketUserId, setAssignBucketUserId] = useState('');

  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ inserted: number; skipped: number; total: number } | null>(null);

  useEffect(() => {
    if (isOpen && isAdmin) {
      crmApi.getTeamMembers(true).then((members) => {
        setTeamMembers(members);
      }).catch((err) => {
        toast.error(err?.message || 'Failed to load team members');
      });
    }
  }, [isOpen, isAdmin]);

  if (!isOpen) return null;

  const resetState = () => {
    setFileName('');
    setHeaders([]);
    setRawRows([]);
    setMapping({});
    setDistributionMode('single');
    setAssignBucketUserId('');
    setError(null);
    setResult(null);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setResult(null);
    try {
      const parsed = await parseSpreadsheetFile(file);
      if (parsed.rows.length === 0) {
        setError('The uploaded file has no data rows.');
        return;
      }
      setFileName(file.name);
      setHeaders(parsed.headers);
      setRawRows(parsed.rows);
      setMapping(autoMapHeaders(parsed.headers, fields));
    } catch (err: any) {
      setError(err.message || 'Failed to parse spreadsheet');
    }
  };

  const handleImport = async () => {
    if (rawRows.length === 0) return;
    setImporting(true);
    setError(null);
    try {
      const mappedRows = applyColumnMapping(rawRows, mapping);
      const bucketId = isAdmin ? (distributionMode === 'single' ? assignBucketUserId : '') : (user?.id || '');
      const modeToSend = isAdmin ? distributionMode : 'single';

      const res =
        mode === 'email'
          ? await crmApi.bulkImportEmailLeads(mappedRows, skipDuplicates, bucketId, modeToSend)
          : await crmApi.bulkImportCallingLeads(mappedRows, skipDuplicates, bucketId, modeToSend);
      setResult(res);
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  const previewRows = rawRows.slice(0, 3);

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl shadow-xl max-w-4xl w-full max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b">
          <div className="flex items-center gap-3">
            <FileSpreadsheet className="h-6 w-6 text-blue-600" />
            <div>
              <h2 className="text-lg font-semibold text-gray-900">
                Import {mode === 'email' ? 'Email Leads' : 'Calling Leads'}
              </h2>
              <p className="text-xs text-gray-500">
                Upload CSV or Excel file
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              resetState();
              onClose();
            }}
            className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {error && (
            <div className="flex items-center gap-2 p-3 bg-red-50 text-red-700 rounded-lg text-sm">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {result && (
            <div className="flex items-center gap-3 p-4 bg-green-50 border border-green-200 text-green-800 rounded-lg">
              <CheckCircle className="h-5 w-5 text-green-600 shrink-0" />
              <div className="text-sm">
                <p className="font-semibold">Import Complete!</p>
                <p>
                  Imported <strong>{result.inserted}</strong> new records (skipped <strong>{result.skipped}</strong> duplicates out of {result.total} rows).
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 bg-gray-50 border border-dashed border-gray-300 rounded-lg p-4">
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg cursor-pointer hover:bg-blue-700">
                <Upload className="h-4 w-4" />
                <span>{fileName ? 'Choose Another File' : 'Select CSV / Excel File'}</span>
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  className="hidden"
                  onChange={handleFileChange}
                />
              </label>
              {fileName && (
                <span className="text-sm text-gray-700 font-medium">
                  {fileName} ({rawRows.length} rows)
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => downloadImportTemplate(mode)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg font-medium"
            >
              <Download className="h-4 w-4" />
              <span>Download {mode === 'email' ? 'Email' : 'Calling'} Template</span>
            </button>
          </div>

          {/* Production Bucket Assignment */}
          <div className="bg-indigo-50/60 border border-indigo-200 rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-indigo-900">
              <FolderKanban className="h-4 w-4 text-indigo-600" />
              <span>Production Bucket Assignment</span>
            </div>
            {isAdmin ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <label className="block text-xs font-medium text-indigo-900 mb-1">Assignment Mode</label>
                  <select
                    value={distributionMode}
                    onChange={(e) => setDistributionMode(e.target.value as any)}
                    className="w-full rounded-lg border-indigo-200 bg-white text-sm"
                  >
                    <option value="single">Assign to Specific User Bucket (or Unassigned)</option>
                    <option value="round_robin">Distribute Evenly (Round-Robin across Active Team)</option>
                    <option value="unassigned">Leave Unassigned / Use File Column</option>
                  </select>
                </div>
                {distributionMode === 'single' && (
                  <div>
                    <label className="block text-xs font-medium text-indigo-900 mb-1">Target User Bucket</label>
                    <select
                      value={assignBucketUserId}
                      onChange={(e) => setAssignBucketUserId(e.target.value)}
                      className="w-full rounded-lg border-indigo-200 bg-white text-sm"
                    >
                      <option value="">-- Unassigned / From Spreadsheet --</option>
                      {teamMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.role === 'admin' ? 'Admin' : 'Sales Rep'})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-indigo-800">
                Imported leads will be automatically assigned to your personal Production Bucket (<strong>{user?.name}</strong>).
              </p>
            )}
          </div>

          {headers.length > 0 && (
            <>
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-gray-800">Column Mapping</h3>
                  <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={skipDuplicates}
                      onChange={(e) => setSkipDuplicates(e.target.checked)}
                      className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>Skip duplicates (matches Facility + Ph#, Address + Ph#, Website + Ph#, etc.)</span>
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {fields.map((field) => (
                    <div key={field.key} className="bg-gray-50 p-2.5 rounded-lg border">
                      <label className="block text-xs font-semibold text-gray-600 mb-1">
                        {field.label}
                      </label>
                      <select
                        value={mapping[field.key] || ''}
                        onChange={(e) =>
                          setMapping((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        className="w-full text-sm border-gray-300 rounded-md shadow-sm focus:border-blue-500 focus:ring-blue-500"
                      >
                        <option value="">-- Ignore --</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              {previewRows.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-gray-800 mb-2">
                    Preview (First {previewRows.length} rows)
                  </h3>
                  <div className="overflow-x-auto border rounded-lg">
                    <table className="min-w-full text-xs">
                      <thead className="bg-gray-50">
                        <tr>
                          {fields
                            .filter((f) => mapping[f.key])
                            .map((f) => (
                              <th key={f.key} className="px-3 py-2 text-left font-medium text-gray-600">
                                {f.label}
                              </th>
                            ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {previewRows.map((r, idx) => (
                          <tr key={idx}>
                            {fields
                              .filter((f) => mapping[f.key])
                              .map((f) => (
                                <td key={f.key} className="px-3 py-2 text-gray-700 whitespace-nowrap max-w-[180px] truncate">
                                  {String(r[mapping[f.key]] ?? '')}
                                </td>
                              ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t bg-gray-50 rounded-b-xl">
          <button
            type="button"
            onClick={() => {
              resetState();
              onClose();
            }}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border rounded-lg hover:bg-gray-100"
          >
            {result ? 'Close' : 'Cancel'}
          </button>
          {!result && (
            <button
              type="button"
              onClick={handleImport}
              disabled={rawRows.length === 0 || importing}
              className="px-5 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
            >
              {importing ? 'Importing...' : `Import ${rawRows.length} Rows`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default BulkImportModal;
