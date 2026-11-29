const { getDbClient, isSupabaseConfigured } = require('../config/supabase.js');
const { db, getSetting, decryptCallingLead, decryptCallLog } = require('../db.js');
const { encryptText } = require('../crypto.js');
const crypto = require('crypto');
const dotenv = require('dotenv');
const { VapiClient } = require('@vapi-ai/server-sdk');
const fetch = require('node-fetch');

function generateUUID() {
  return crypto.randomUUID();
}

dotenv.config();

function getVapiConfig() {
  const saved = getSetting('vapi', {});
  return {
    publicKey: saved.publicKey || saved.apiKey || process.env.VITE_VAPI_API_KEY || process.env.VAPI_API_KEY || '',
    privateKey: saved.privateKey || process.env.VITE_VAPI_PRIVATE_KEY || process.env.VAPI_PRIVATE_KEY || '',
    assistantId: saved.assistantId || process.env.VITE_VAPI_ASSISTANT_ID || process.env.VAPI_ASSISTANT_ID || '',
    phoneNumberId: saved.phoneNumberId || process.env.VITE_VAPI_PHONE_NUMBER_ID || process.env.VAPI_PHONE_NUMBER_ID || '',
  };
}

const initialVapi = getVapiConfig();
const VAPI_PUBLIC_KEY = initialVapi.publicKey;
const VAPI_PRIVATE_KEY = initialVapi.privateKey;
const VAPI_ASSISTANT_ID = initialVapi.assistantId;
const VAPI_PHONE_NUMBER_ID = initialVapi.phoneNumberId;

function getVapiClient() {
  const cfg = getVapiConfig();
  if (!cfg.privateKey) {
    throw new Error('VAPI private key is not configured. Add VAPI settings in Admin Settings or .env.');
  }
  return { client: new VapiClient({ apiKey: cfg.privateKey.trim() }), cfg };
}

// Track call statuses in memory for quick access
const callStatusMap = new Map();

function localTodayDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function updateSqliteCallLead(callId, leadId, fields = {}) {
  const now = new Date().toISOString();
  let targetLead = null;
  if (leadId) {
    targetLead = db.prepare('SELECT * FROM calling_leads WHERE id = ?').get(leadId);
  }
  if (!targetLead && callId) {
    targetLead = db.prepare('SELECT * FROM calling_leads WHERE vapi_call_id = ?').get(callId);
  }
  if (targetLead) {
    const decrypted = decryptCallingLead(targetLead);
    const nextNotes = fields.notes !== undefined
      ? (decrypted.notes ? `${decrypted.notes}\n${fields.notes}` : fields.notes)
      : decrypted.notes;
    db.prepare(`
      UPDATE calling_leads
      SET vapi_call_id = COALESCE(NULLIF(?, ''), vapi_call_id),
          call_status = COALESCE(NULLIF(?, ''), call_status),
          recording_url = COALESCE(NULLIF(?, ''), recording_url),
          transcript = COALESCE(NULLIF(?, ''), transcript),
          notes = ?,
          work_date = CASE WHEN work_date = '' THEN ? ELSE work_date END,
          updated_at = ?
      WHERE id = ?
    `).run(
      callId || '',
      fields.call_status || '',
      fields.recording_url || '',
      fields.transcript ? encryptText(fields.transcript) : '',
      encryptText(nextNotes || ''),
      localTodayDate(),
      now,
      targetLead.id
    );
  }
  return targetLead;
}

// Helper function to format phone numbers to E.164 standard
const formatPhoneNumber = (phoneNumber) => {
  if (!phoneNumber) return '';
  
  // Remove all non-digit characters
  const digitsOnly = phoneNumber.replace(/\D/g, '');
  
  // If the number already has a +, just return it with only digits
  if (phoneNumber.startsWith('+')) {
    return '+' + digitsOnly;
  }
  
  // If it starts with a 1 (US), add + prefix
  if (digitsOnly.startsWith('1') && digitsOnly.length === 11) {
    return '+' + digitsOnly;
  }
  
  // If it's a 10-digit number (assuming US), add +1 prefix
  if (digitsOnly.length === 10) {
    return '+1' + digitsOnly;
  }
  
  // For any other format, just add + prefix
  return '+' + digitsOnly;
};

/**
 * Makes a call using the VAPI API with fallback to direct API if the SDK fails
 */
const makeVapiCall = async (phoneNumber, leadId, callScript = null, options = {}) => {
  try {
    const { client, cfg } = getVapiClient();
    if (!cfg.phoneNumberId || !cfg.assistantId) {
      throw new Error('VAPI assistantId and phoneNumberId are required.');
    }

    let formattedPhoneNumber = formatPhoneNumber(phoneNumber);
    const callPayload = {
      phoneNumberId: cfg.phoneNumberId,
      assistantId: cfg.assistantId,
      customer: {
        number: formattedPhoneNumber
      },
      metadata: {
        lead_id: leadId,
        test: options.isTest || false,
        timestamp: new Date().toISOString()
      }
    };

    let call;
    try {
      call = await client.calls.create(callPayload);
    } catch (sdkError) {
      const apiResponse = await fetch('https://api.vapi.ai/call/', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${cfg.privateKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(callPayload)
      });
      if (!apiResponse.ok) {
        const errorText = await apiResponse.text();
        throw new Error(`API call failed with status ${apiResponse.status}: ${errorText}`);
      }
      call = await apiResponse.json();
    }

    callStatusMap.set(call.id, {
      call_id: call.id,
      lead_id: leadId,
      status: call.status || 'queued',
      updated_at: new Date().toISOString()
    });

    if (isSupabaseConfigured) {
      await getDbClient()
        .from('call_tracking')
        .update({ call_id: call.id, status: call.status })
        .eq('lead_id', leadId)
        .is('call_id', null);
    } else if (leadId) {
      updateSqliteCallLead(call.id, leadId, { call_status: 'Attempted / No Answer' });
    }

    return call;
  } catch (error) {
    console.error('Error making VAPI call:', error);
    throw error;
  }
};

/**
 * Place an outbound call using VAPI (Voice AI API)
 */
const placeCall = async (phone_number, lead, script) => {
  try {
    const leadId = typeof lead === 'object' ? lead.id : lead;

    if (isSupabaseConfigured) {
      try {
        await getDbClient()
          .from('call_tracking')
          .insert({
            lead_id: leadId,
            status: 'pending',
            tracking_id: generateUUID()
          });
      } catch (error) {
        console.warn('Error creating call tracking record:', error.message);
      }
    }

    const callData = await makeVapiCall(phone_number, leadId, script);

    return {
      success: true,
      call_id: callData.id,
      status: callData.status,
      customer: callData.customer,
      assistant_id: callData.assistantId,
      phone_number_id: callData.phoneNumberId,
      metadata: callData.metadata
    };
  } catch (vapiError) {
    console.error('Error placing VAPI call:', vapiError);
    throw vapiError;
  }
};

/**
 * Handle call webhook from VAPI (conversation updates)
 */
const handleVapiWebhook = async (webhookData) => {
  try {
    if (!webhookData || !webhookData.message) {
      return { error: 'Invalid webhook data format' };
    }

    const { message } = webhookData;
    const { type, call } = message;

    if (!call || !call.id) {
      return { error: 'Missing call information' };
    }

    const leadId = call.metadata?.lead_id || null;

    if (!isSupabaseConfigured) {
      const existingStatus = callStatusMap.get(call.id) || {};
      if (type === 'status-update') {
        const st = message.status || call.status || 'unknown';
        callStatusMap.set(call.id, { ...existingStatus, call_id: call.id, lead_id: leadId, status: st, updated_at: new Date().toISOString() });
      } else if (type === 'end-of-call-report') {
        const recordingUrl = message.recordingUrl || message.artifact?.recordingUrl || '';
        const transcript = message.transcript || message.artifact?.transcript || '';
        const summary = message.summary || '';
        const duration = Number(message.durationSeconds || 0);
        callStatusMap.set(call.id, {
          ...existingStatus,
          call_id: call.id,
          lead_id: leadId,
          status: 'completed',
          recording_url: recordingUrl,
          summary,
          ended_reason: message.endedReason || '',
          updated_at: new Date().toISOString()
        });
        const target = updateSqliteCallLead(call.id, leadId, {
          recording_url: recordingUrl,
          transcript,
          notes: summary ? `AI Summary: ${summary}` : undefined
        });
        if (target) {
          const today = localTodayDate();
          const alreadyToday = db.prepare('SELECT id FROM call_logs WHERE calling_lead_id = ? AND work_date = ? LIMIT 1').get(target.id, today);
          db.prepare(`
            INSERT INTO call_logs (id, calling_lead_id, worked_by, work_date, follow_up_date, call_status, notes, counted_as_production, source, duration, recording_url, transcript, created_at)
            VALUES (?, ?, ?, ?, '', ?, ?, ?, 'vapi', ?, ?, ?, ?)
          `).run(
            generateUUID(),
            target.id,
            'AI Dialer',
            today,
            'Attempted / No Answer',
            encryptText(summary || 'AI call completed'),
            alreadyToday ? 0 : 1,
            duration,
            recordingUrl,
            encryptText(transcript),
            new Date().toISOString()
          );
        }
      } else if (type === 'hang') {
        updateSqliteCallLead(call.id, leadId, { notes: 'AI hang detected during call' });
      }
      return { success: true };
    }

    // First, find the call tracking record to associate with a lead
    const { data: trackingData, error: trackingError } = await getDbClient()
      .from('call_tracking')
      .select('*')
      .eq('call_id', call.id)
      .single();

    if (trackingError) {
      const resolvedLeadId = call.metadata?.lead_id;
      if (!resolvedLeadId) {
        return { error: 'Could not determine lead ID for call' };
      }
      const { error: newError } = await getDbClient()
        .from('call_tracking')
        .insert({
          call_id: call.id,
          lead_id: resolvedLeadId,
          status: call.status,
          created_at: new Date().toISOString(),
          started_at: call.startedAt || null,
          completed_at: null
        });
      if (newError) {
        return { error: 'Failed to track call' };
      }
    }

    const { data: currentTracking } = await getDbClient()
      .from('call_tracking')
      .select('*')
      .eq('call_id', call.id)
      .single();

    const resolvedLead = currentTracking?.lead_id || call.metadata?.lead_id;
    if (!resolvedLead) {
      return { error: 'Could not determine lead ID for call' };
    }

    switch (type) {
      case 'status-update':
        await handleStatusUpdate(message, currentTracking, resolvedLead);
        break;
      case 'end-of-call-report':
        await handleEndOfCallReport(message, currentTracking, resolvedLead);
        break;
      case 'hang':
        await handleHangNotification(message, currentTracking, resolvedLead);
        break;
      default:
        break;
    }

    return { success: true };
  } catch (error) {
    console.error('Error processing webhook:', error);
    return { error: error.message };
  }
};

// Handle status updates (in-progress, forwarding, ended)
const handleStatusUpdate = async (message, tracking, leadId) => {
  const { status, call } = message;
  
  // Update the call tracking record with the new status
  const { error } = await getDbClient()
    .from('call_tracking')
    .update({
      status: status,
      updated_at: new Date().toISOString(),
      ...(status === 'in-progress' && { started_at: new Date().toISOString() }),
      ...(status === 'ended' && { completed_at: new Date().toISOString() })
    })
    .eq('id', tracking.id);
    
  if (error) {
    console.error('Error updating call status:', error);
  }
  
  console.log(`Call ${call.id} status updated to ${status}`);
};

// Handle end-of-call report with transcript, recording URL, and summary
const handleEndOfCallReport = async (message, tracking, leadId) => {
  const { endedReason, recordingUrl, summary, transcript, messages, call } = message;
  
  // Update the call tracking record with end of call information
  const { error: trackingError } = await getDbClient()
    .from('call_tracking')
    .update({
      status: 'completed',
      completed_at: new Date().toISOString(),
      recording_url: recordingUrl || null,
      summary: summary || null,
      ended_reason: endedReason || null
    })
    .eq('id', tracking.id);
    
  if (trackingError) {
    console.error('Error updating call completion info:', trackingError);
  }
  
  // Store the transcript if available
  if (transcript) {
    const { error: transcriptError } = await getDbClient()
      .from('call_conversations')
      .insert({
        call_tracking_id: tracking.id,
        transcript: transcript,
        messages: messages || null,
        created_at: new Date().toISOString()
      });
      
    if (transcriptError) {
      console.error('Error storing call transcript:', transcriptError);
    }
  }
  
  // Mark the lead as called
  const result = await markLeadAsCalled(leadId, {
    callId: call.id,
    notes: summary || 'Call completed',
    success: true,
    recording: recordingUrl
  });
  
  console.log(`Call ${call.id} completed, lead ${leadId} marked as called:`, result);
};

// Handle hang notifications (AI failed to respond)
const handleHangNotification = async (message, tracking, leadId) => {
  const { call } = message;
  
  // Update the call tracking record with hang information
  const { error } = await getDbClient()
    .from('call_tracking')
    .update({
      notes: (tracking.notes ? tracking.notes + '\n' : '') + 'AI hang detected during call',
      updated_at: new Date().toISOString()
    })
    .eq('id', tracking.id);
    
  if (error) {
    console.error('Error updating call with hang notification:', error);
  }
  
  console.log(`Hang notification for call ${call.id}`);
};

/**
 * Get the status of a call
 * @param {string} callId - The ID of the call
 */
const getCallStatus = async (callId) => {
  if (callStatusMap.has(callId)) {
    return callStatusMap.get(callId);
  }
  if (!isSupabaseConfigured) {
    const leadRow = db.prepare('SELECT * FROM calling_leads WHERE vapi_call_id = ?').get(callId);
    if (!leadRow) return null;
    const dec = decryptCallingLead(leadRow);
    return {
      call_id: callId,
      lead_id: dec.id,
      status: dec.call_status,
      recording_url: dec.recording_url,
      updated_at: dec.updated_at
    };
  }
  try {
    const { data, error } = await getDbClient()
      .from('call_tracking')
      .select('*')
      .eq('call_id', callId)
      .single();
    if (error) return null;
    return data;
  } catch (error) {
    console.error('Error in getCallStatus:', error);
    return null;
  }
};

/**
 * Test VAPI configuration with a simpler call
 * @param {string} phoneNumber - Phone number to test call
 * @returns {object} - Test result
 */
const testVapiConfiguration = async (phoneNumber) => {
  try {
    // Format the phone number
    const formattedPhoneNumber = formatPhoneNumber(phoneNumber);
    
    // Log the keys being used
    console.log('Testing VAPI configuration with:');
    console.log('- Private key (first 8 chars):', VAPI_PRIVATE_KEY.substring(0, 8) + '...');
    console.log('- Public key (first 8 chars):', VAPI_PUBLIC_KEY.substring(0, 8) + '...');
    console.log('- Assistant ID:', VAPI_ASSISTANT_ID);
    console.log('- Phone Number ID:', VAPI_PHONE_NUMBER_ID);
    
    // Create minimal payload for the test call
    const simplePayload = {
      name: "VAPI Test Call",
      phoneNumberId: VAPI_PHONE_NUMBER_ID,
      assistantId: VAPI_ASSISTANT_ID,
      customer: {
        number: formattedPhoneNumber,
        name: "Test User"
      }
    };
    
    console.log('Call payload:', JSON.stringify(simplePayload, null, 2));
    
    try {
      // Make the call using our helper function
      const result = await makeVapiCall(formattedPhoneNumber, null, null, { isTest: true });
      console.log('VAPI test call successful:', result);
      return { success: true, call_id: result.id, message: 'Test call successful!' };
    } catch (error) {
      console.error('VAPI test call failed:', error);
      return { 
        success: false, 
        error: error.message || JSON.stringify(error),
        details: error
      };
    }
  } catch (error) {
    console.error('Error testing VAPI configuration:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Get the call history for a lead
 * @param {string} leadId - The ID of the lead
 * @returns {object} - Call history information
 */
const getLeadCallStatus = async (leadId) => {
  try {
    if (!isSupabaseConfigured) {
      const logs = db
        .prepare('SELECT * FROM call_logs WHERE calling_lead_id = ? ORDER BY created_at DESC')
        .all(leadId)
        .map(decryptCallLog);
      if (!logs || logs.length === 0) {
        return { has_been_called: false };
      }
      const last = logs[0];
      return {
        has_been_called: true,
        last_call: {
          id: last.id,
          status: last.call_status || 'completed',
          timestamp: last.created_at,
          recording_url: last.recording_url || null,
          transcript: last.transcript || null,
          notes: last.notes || null,
          success: true
        },
        all_calls: logs.map((c) => ({
          id: c.id,
          status: c.call_status || 'completed',
          timestamp: c.created_at,
          recording_url: c.recording_url || null,
          success: true
        }))
      };
    }

    // Find any call tracking records for this lead
    const { data: callData, error } = await getDbClient()
      .from('call_tracking')
      .select(`
        *,
        call_conversations (
          transcript,
          messages
        )
      `)
      .eq('lead_id', leadId)
      .order('created_at', { ascending: false });
    
    if (error) {
      console.error('Error fetching lead call status:', error);
      return { error: 'Failed to fetch call status' };
    }
    
    // If no calls found, return not called
    if (!callData || callData.length === 0) {
      return { has_been_called: false };
    }
    
    // Return the latest call details
    const lastCall = callData[0];
    const lastCallConversation = lastCall.call_conversations && lastCall.call_conversations.length > 0 
      ? lastCall.call_conversations[0] 
      : null;
    
    return {
      has_been_called: true,
      last_call: {
        id: lastCall.call_id,
        status: lastCall.status,
        timestamp: lastCall.created_at,
        recording_url: lastCall.recording_url,
        error_message: lastCall.error_message,
        transcript: lastCallConversation?.transcript,
        summary: lastCall.summary || null,
        ended_reason: lastCall.ended_reason || null,
        notes: lastCall.notes || null,
        interest_status: lastCall.interest_status || null,
        success: lastCall.status === 'completed' || lastCall.status === 'ended'
      },
      all_calls: callData.map(call => ({
        id: call.call_id,
        status: call.status,
        timestamp: call.created_at,
        recording_url: call.recording_url || null,
        interest_status: call.interest_status || null,
        success: call.status === 'completed' || call.status === 'ended'
      }))
    };
  } catch (error) {
    console.error('Error in getLeadCallStatus:', error);
    return { error: error.message };
  }
};

/**
 * Manually mark a lead as called
 * @param {string} leadId - The ID of the lead
 * @param {object} callDetails - Optional details about the manual call
 * @returns {object} - Updated call status
 */
const markLeadAsCalled = async (leadId, callDetails = {}) => {
  try {
    if (!isSupabaseConfigured) {
      const now = new Date().toISOString();
      const today = localTodayDate();
      if (callDetails.reset) {
        db.prepare("DELETE FROM call_logs WHERE calling_lead_id = ? AND source = 'manual'").run(leadId);
        db.prepare("UPDATE calling_leads SET call_status = 'Not Called', work_date = '', updated_at = ? WHERE id = ?").run(now, leadId);
        return { success: true, called: false, reset: true };
      }
      const existing = db.prepare('SELECT * FROM calling_leads WHERE id = ?').get(leadId);
      if (!existing) {
        return { error: 'Lead not found' };
      }
      const notes = callDetails.notes || 'Manually marked as called';
      const alreadyToday = db.prepare('SELECT id FROM call_logs WHERE calling_lead_id = ? AND work_date = ? LIMIT 1').get(leadId, today);
      const logId = generateUUID();
      db.prepare(`
        UPDATE calling_leads
        SET call_status = ?, work_date = ?, notes = ?, updated_at = ?
        WHERE id = ?
      `).run('Attempted / No Answer', today, encryptText(notes), now, leadId);
      db.prepare(`
        INSERT INTO call_logs (id, calling_lead_id, worked_by, work_date, follow_up_date, call_status, notes, counted_as_production, source, transcript, created_at)
        VALUES (?, ?, ?, ?, '', ?, ?, ?, 'manual', ?, ?)
      `).run(
        logId,
        leadId,
        callDetails.workedBy || 'Team',
        today,
        'Attempted / No Answer',
        encryptText(notes),
        alreadyToday ? 0 : 1,
        encryptText(callDetails.conversationNotes || ''),
        now
      );
      return {
        success: true,
        called: true,
        lastCall: {
          id: logId,
          status: 'completed',
          calledAt: now,
          completedAt: now,
          manual: true,
          notes
        }
      };
    }

    console.log(`Marking lead ${leadId} as called with details:`, callDetails);
    
    // Check if this is a reset operation
    if (callDetails.reset) {
      console.log(`Resetting call status for lead ${leadId}`);
      // Delete the call tracking records for this lead to reset its status
      const { error: deleteError } = await getDbClient()
        .from('call_tracking')
        .delete()
        .match({ lead_id: leadId, manual_entry: true });
      
      if (deleteError) {
        console.error('Error resetting call status:', deleteError);
        return { error: 'Failed to reset call status' };
      }
      
      return {
        success: true,
        called: false,
        reset: true
      };
    }
    
    const now = new Date().toISOString();
    
    // Get the auth user id if possible
    let userId = null;
    try {
      const { data: authData } = await getDbClient().auth.getUser();
      userId = authData?.user?.id;
      console.log(`Got user ID for call tracking: ${userId || 'none'}`);
    } catch (authError) {
      console.log('Could not get auth user:', authError);
    }

    // Create a call tracking record for the manual call
    console.log(`Creating call tracking record for lead ${leadId}`);
    const { data: tracking, error } = await getDbClient()
      .from('call_tracking')
      .insert({
        lead_id: leadId,
        status: 'completed',
        call_id: `manual_${Date.now()}`,
        created_at: now,
        started_at: callDetails.calledAt || now,
        completed_at: now,
        notes: callDetails.notes || 'Manually marked as called',
        manual_entry: true,
        user_id: userId,
        tracking_id: generateUUID()
      })
      .select()
      .single();

    if (error) {
      console.error('Error creating manual call record:', error);
      return { error: `Failed to mark lead as called: ${error.message}` };
    }

    // If call details include conversation notes, store them
    if (callDetails.conversationNotes) {
      console.log(`Storing conversation notes for call tracking ID ${tracking.id}`);
      const { error: convError } = await getDbClient()
        .from('call_conversations')
        .insert({
          call_tracking_id: tracking.id,
          transcript: callDetails.conversationNotes,
          created_at: now
        });

      if (convError) {
        console.error('Error storing conversation notes:', convError);
      }
    }

    return {
      success: true,
      called: true,
      lastCall: {
        id: tracking.call_id,
        status: 'completed',
        calledAt: tracking.started_at,
        completedAt: tracking.completed_at,
        manual: true,
        notes: tracking.notes
      }
    };
  } catch (error) {
    console.error('Error in markLeadAsCalled:', error);
    return { error: error.message };
  }
};

// Handle call status webhook
const handleCallStatus = async (webhookData) => {
  try {
    const { CallSid, CallStatus } = webhookData;

    if (!CallSid) {
      return { error: 'Missing required data' };
    }

    if (!isSupabaseConfigured) {
      const normalized = String(CallStatus || '').toLowerCase();
      callStatusMap.set(CallSid, { call_id: CallSid, status: normalized, updated_at: new Date().toISOString() });
      updateSqliteCallLead(CallSid, null, {
        call_status: normalized === 'failed' || normalized === 'busy' || normalized === 'no-answer'
          ? 'Attempted / No Answer'
          : undefined
      });
      return { success: true };
    }

    // Update the call tracking record with the new status
    const { data, error } = await getDbClient()
      .from('call_tracking')
      .update({
        status: CallStatus.toLowerCase(),
        updated_at: new Date().toISOString(),
        ...(CallStatus === 'completed' && { completed_at: new Date().toISOString() })
      })
      .eq('call_id', CallSid);
      
    if (error) {
      console.error('Error updating call status:', error);
      return { error: 'Database update failed' };
    }
    
    console.log(`Call ${CallSid} status updated to ${CallStatus}`);
    return { success: true };
  } catch (error) {
    console.error('Error in handleCallStatus:', error);
    return { error: error.message };
  }
};

// Handle recording webhook
const handleRecording = async (webhookData) => {
  try {
    const { CallSid, RecordingUrl } = webhookData;

    if (!CallSid || !RecordingUrl) {
      return { error: 'Missing required data' };
    }

    if (!isSupabaseConfigured) {
      updateSqliteCallLead(CallSid, null, { recording_url: RecordingUrl });
      return { success: true };
    }

    // Update the call tracking record with the recording URL
    const { data, error } = await getDbClient()
      .from('call_tracking')
      .update({
        recording_url: RecordingUrl,
        updated_at: new Date().toISOString()
      })
      .eq('call_id', CallSid);
      
    if (error) {
      console.error('Error updating call recording:', error);
      return { error: 'Database update failed' };
    }
    
    console.log(`Recording URL for call ${CallSid} updated: ${RecordingUrl}`);
    return { success: true };
  } catch (error) {
    console.error('Error in handleRecording:', error);
    return { error: error.message };
  }
};

// Create TwiML for a specific tracking ID
const getTwiMlForTracking = async (trackingId) => {
  console.log(`Generating TwiML for tracking ID: ${trackingId}`);
  
  // This is a placeholder implementation - would normally generate TwiML for Twilio
  return `
    <Response>
      <Say>This is a placeholder response for tracking ID ${trackingId}.</Say>
    </Response>
  `;
};

// Create a bridge to VAPI for a specific tracking ID
const createVapiBridge = async (trackingId) => {
  console.log(`Creating VAPI bridge for tracking ID: ${trackingId}`);
  
  // This is a placeholder implementation
  return {
    success: true,
    twiml: `
      <Response>
        <Say>This is a placeholder VAPI bridge for tracking ID ${trackingId}.</Say>
      </Response>
    `
  };
};

// Export all functions using CommonJS syntax
module.exports = {
  placeCall,
  handleVapiWebhook,
  getCallStatus,
  testVapiConfiguration,
  getLeadCallStatus,
  markLeadAsCalled,
  handleCallStatus,
  handleRecording,
  getTwiMlForTracking,
  createVapiBridge,
  VAPI_PUBLIC_KEY,
  VAPI_PRIVATE_KEY
}; 