import type { CallingLead, EmailLead, TeamProductionStat } from '../types/crm';

export interface FieldDefinition {
  key: string;
  label: string;
  aliases: string[];
}

export const EMAIL_IMPORT_FIELDS: FieldDefinition[] = [
  { key: 'dr', label: 'Dr.', aliases: ['dr', 'dr.', 'salutation', 'prefix', 'title', 'mr/ms'] },
  { key: 'first_name', label: 'First Name', aliases: ['first name', 'first_name', 'firstname', 'fname', 'first'] },
  { key: 'last_name', label: 'Last Name', aliases: ['last name', 'last_name', 'lastname', 'lname', 'last', 'surname'] },
  { key: 'email', label: 'Email', aliases: ['email', 'email address', 'e-mail', 'mail', 'work email'] },
  { key: 'company_name', label: 'Facility / Company Name', aliases: ['facility name', 'facility', 'company name', 'company_name', 'company', 'practice', 'organization', 'clinic'] },
  { key: 'website', label: 'Website', aliases: ['website', 'company website', 'company_website', 'url', 'web', 'domain'] },
  { key: 'address', label: 'Address', aliases: ['address', 'street', 'street address', 'location', 'office address'] },
  { key: 'phone', label: 'Ph#', aliases: ['ph#', 'ph', 'phone', 'phone number', 'mobile', 'mobile_phone1', 'mobile phone1', 'tel', 'telephone', 'contact'] },
  { key: 'lead_status', label: 'Lead Status', aliases: ['lead status', 'lead_status', 'status'] },
  { key: 'assigned_to', label: 'Assigned To', aliases: ['assigned to', 'assigned_to', 'owner', 'rep'] },
  { key: 'notes', label: 'Notes', aliases: ['notes', 'note', 'comments'] },
];

export const CALLING_IMPORT_FIELDS: FieldDefinition[] = [
  { key: 'dr', label: 'Dr.', aliases: ['dr', 'dr.', 'salutation', 'prefix', 'title', 'mr/ms'] },
  { key: 'first_name', label: 'First Name', aliases: ['first name', 'first_name', 'firstname', 'fname', 'first'] },
  { key: 'last_name', label: 'Last Name', aliases: ['last name', 'last_name', 'lastname', 'lname', 'last', 'surname'] },
  { key: 'email', label: 'Email', aliases: ['email', 'email address', 'e-mail', 'mail'] },
  { key: 'company_name', label: 'Facility / Company Name', aliases: ['facility name', 'facility', 'company name', 'company_name', 'company', 'practice', 'organization', 'clinic'] },
  { key: 'website', label: 'Website', aliases: ['website', 'company website', 'company_website', 'url', 'web', 'domain'] },
  { key: 'address', label: 'Address', aliases: ['address', 'street', 'street address', 'location', 'office address'] },
  { key: 'phone', label: 'Ph#', aliases: ['ph#', 'ph', 'phone', 'phone number', 'mobile', 'mobile_phone1', 'mobile phone1', 'tel', 'telephone', 'contact'] },
  { key: 'notes', label: 'Notes', aliases: ['notes', 'note', 'call notes', 'comments', 'remarks'] },
  { key: 'work_date', label: 'Work Date', aliases: ['work date', 'work_date', 'date worked', 'call date', 'worked date'] },
  { key: 'worked_by', label: 'Worked By', aliases: ['worked by', 'worked_by', 'rep', 'agent', 'user', 'caller', 'sales rep'] },
  { key: 'follow_up_date', label: 'Follow Up Date', aliases: ['follow up date', 'follow_up_date', 'followup date', 'next follow up', 'callback date'] },
  { key: 'call_status', label: 'Call Status', aliases: ['call status', 'call_status', 'status', 'disposition', 'outcome'] },
];

export async function parseSpreadsheetFile(file: File): Promise<{ headers: string[]; rows: Record<string, any>[] }> {
  const XLSX = await import('xlsx');
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(new Uint8Array(buffer), { type: 'array', cellDates: true });
  const sheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, any>>(worksheet, { defval: '', raw: false });

  const headerSet = new Set<string>();
  rows.forEach((row) => {
    Object.keys(row).forEach((k) => headerSet.add(k));
  });

  return {
    headers: Array.from(headerSet),
    rows,
  };
}

export function autoMapHeaders(headers: string[], fields: FieldDefinition[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  const normalizedHeaders = headers.map((h) => ({
    raw: h,
    norm: h.toLowerCase().replace(/[^a-z0-9#]+/g, ' ').trim(),
  }));

  for (const field of fields) {
    const exactMatch = normalizedHeaders.find((h) =>
      field.aliases.some((alias) => h.norm === alias.toLowerCase())
    );
    if (exactMatch) {
      mapping[field.key] = exactMatch.raw;
      continue;
    }
    const partialMatch = normalizedHeaders.find((h) =>
      field.aliases.some((alias) => h.norm.includes(alias.toLowerCase()))
    );
    if (partialMatch && !Object.values(mapping).includes(partialMatch.raw)) {
      mapping[field.key] = partialMatch.raw;
    }
  }
  return mapping;
}

export function applyColumnMapping(
  rows: Record<string, any>[],
  mapping: Record<string, string>
): Record<string, string>[] {
  return rows.map((row) => {
    const out: Record<string, string> = {};
    Object.entries(mapping).forEach(([fieldKey, sourceCol]) => {
      if (sourceCol && row[sourceCol] !== undefined && row[sourceCol] !== null) {
        out[fieldKey] = String(row[sourceCol]).trim();
      }
    });
    return out;
  });
}

async function downloadWorkbook(data: Record<string, any>[], filename: string, format: 'xlsx' | 'csv') {
  const XLSX = await import('xlsx');
  const worksheet = XLSX.utils.json_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Data');
  if (format === 'csv') {
    XLSX.writeFile(workbook, `${filename}.csv`, { bookType: 'csv' });
  } else {
    XLSX.writeFile(workbook, `${filename}.xlsx`, { bookType: 'xlsx' });
  }
}

export function exportEmailLeads(leads: EmailLead[], format: 'xlsx' | 'csv' = 'xlsx') {
  const rows = leads.map((l) => ({
    'Dr.': l.dr || '',
    'First Name': l.first_name || '',
    'Last Name': l.last_name || '',
    'Email': l.email || '',
    'Company Name': l.company_name || '',
    'Address': l.address || '',
    'Website': l.website || '',
    'Ph#': l.phone || '',
    'Lead Status': l.lead_status || 'New',
    'Assigned To': l.assigned_to || '',
    'Notes': l.notes || '',
  }));
  const dateTag = new Date().toISOString().split('T')[0];
  downloadWorkbook(rows, `email_leads_${dateTag}`, format);
}

export function exportCallingLeads(leads: CallingLead[], format: 'xlsx' | 'csv' = 'xlsx') {
  const rows = leads.map((l) => ({
    'Dr.': l.dr || '',
    'First Name': l.first_name || '',
    'Last Name': l.last_name || '',
    'Email': l.email || '',
    'Company Name': l.company_name || '',
    'Address': l.address || '',
    'Website': l.website || '',
    'Ph#': l.phone || '',
    'Notes': l.notes || '',
    'Work Date': l.work_date || '',
    'Worked By': l.worked_by || '',
    'Follow Up Date': l.follow_up_date || '',
    'Call Status': l.call_status || 'Not Called',
  }));
  const dateTag = new Date().toISOString().split('T')[0];
  downloadWorkbook(rows, `cold_calling_leads_${dateTag}`, format);
}

export function exportTeamProductionReport(stats: TeamProductionStat[], format: 'xlsx' | 'csv' = 'xlsx') {
  const rows = stats.map((s) => ({
    'Team Member': s.name,
    'Role': s.role,
    'Daily Target': s.daily_call_target,
    'Worked Today': s.worked_today,
    'Total Leads Worked': s.total_worked,
    'Total Call Logs': s.calls_logged,
    'Interested / Booked': s.interested_or_booked,
    'Callbacks Scheduled': s.callbacks_scheduled,
    'Not Interested / DNC': s.not_interested,
    'Conversion %': `${s.conversion_rate}%`,
  }));
  const dateTag = new Date().toISOString().split('T')[0];
  downloadWorkbook(rows, `team_production_report_${dateTag}`, format);
}

export function downloadImportTemplate(type: 'email' | 'calling') {
  if (type === 'email') {
    const sample = [
      {
        'Dr.': 'Dr.',
        'First Name': 'Jane',
        'Last Name': 'Doe',
        'Email': 'jane.doe@exampleclinic.com',
        'Company Name': 'Example Dental Clinic',
        'Address': '123 Main St, Austin TX',
        'Website': 'https://exampleclinic.com',
        'Ph#': '+1-555-234-5678',
      },
    ];
    void downloadWorkbook(sample, 'email_leads_template', 'xlsx');
  } else {
    const sample = [
      {
        'Dr.': 'Dr.',
        'First Name': 'John',
        'Last Name': 'Smith',
        'Email': 'john.smith@smithcare.com',
        'Company Name': 'Smith Medical Care',
        'Address': '200 Oak Ave, Austin TX',
        'Website': 'https://smithcare.com',
        'Ph#': '+1-555-876-5432',
        'Notes': 'Spoke with front desk, requested callback next week',
        'Work Date': new Date().toISOString().split('T')[0],
        'Worked By': 'Team Admin',
        'Follow Up Date': '',
        'Call Status': 'Callback Scheduled',
      },
    ];
    void downloadWorkbook(sample, 'cold_calling_leads_template', 'xlsx');
  }
}
