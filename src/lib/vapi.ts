import { getApiBaseUrl } from '../config/env';

function callsApiRoot(): string {
  const base = getApiBaseUrl();
  if (base.startsWith('http')) {
    return `${base.replace(/\/api\/v1$/, '')}/api/v1/calls`;
  }
  return '/api/v1/calls';
}

export const placeCall = async (
  phoneNumber: string,
  leadOrId: string | Record<string, any>,
  script: any,
  _ngrokUrl?: string,
  leadSequenceId?: string,
  stepId?: string
) => {
  const baseUrl = callsApiRoot();
  const response = await fetch(baseUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    body: JSON.stringify({
      phone_number: phoneNumber,
      lead: leadOrId,
      script,
      lead_sequence_id: leadSequenceId,
      step_id: stepId,
    }),
    credentials: 'include',
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || `Failed to place call (${response.status})`);
  }

  return response.json();
};

export const getCallStatus = async (callId: string) => {
  const response = await fetch(`${callsApiRoot()}/status/${callId}`, {
    method: 'GET',
    headers: { 'Accept': 'application/json' },
    credentials: 'include',
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to get call status');
  }

  return response.json();
};

export const getCallHistory = async (leadId: string) => {
  const response = await fetch(`${callsApiRoot()}/history/${leadId}`, {
    method: 'GET',
    headers: { 'Accept': 'application/json' },
    credentials: 'include',
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to get call history');
  }

  return response.json();
};

export const getCallRecordings = async (callId: string) => {
  const response = await fetch(`${callsApiRoot()}/recordings/${callId}`, {
    method: 'GET',
    headers: { 'Accept': 'application/json' },
    credentials: 'include',
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to get call recordings');
  }

  return response.json();
};

export const defaultCallScript = {
  greeting: 'Hello, this is {{firstName}} from {{company}}.',
  introduction: "I'm calling today to discuss how our solution can help businesses like {{company}} improve their sales processes and customer relationships.",
  talking_points: [
    'Our platform helps businesses increase revenue by 30% on average.',
    'We have worked with several practices in your specialty with strong results.',
    'Our solution integrates cleanly with existing workflows.',
  ],
  questions: [
    'Is now a good time to talk about how we could help {{company}}?',
    'What challenges is {{company}} currently facing with outreach or follow-ups?',
  ],
  closing: 'Thank you for your time. I would be happy to schedule a brief follow-up meeting.',
  ai_model: 'gpt-4',
  voice: 'shimmer',
};
