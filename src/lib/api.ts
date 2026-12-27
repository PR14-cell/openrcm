import { getApiBaseUrl } from '../config/env';

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

function resolveHealthEndpoint(path: string): string {
  const apiBaseUrl = getApiBaseUrl();
  if (apiBaseUrl.startsWith('http')) {
    return `${apiBaseUrl.replace(/\/api\/v1$/, path)}`;
  }
  return path;
}

export const testApiConnection = async (): Promise<ApiResponse<any>> => {
  try {
    const response = await fetch(resolveHealthEndpoint('/api/health'), {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      mode: 'cors',
      credentials: 'include',
    });
    if (!response.ok) {
      throw new Error(`Health check failed with status: ${response.status}`);
    }
    return { success: true, data: await response.json() };
  } catch (error: any) {
    return { success: false, error: error.message || 'Failed to connect to API server' };
  }
};

export const testCorsConnection = async (): Promise<ApiResponse<any>> => {
  try {
    const response = await fetch(resolveHealthEndpoint('/api/cors-test'), {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      mode: 'cors',
      credentials: 'include',
    });
    if (!response.ok) {
      throw new Error(`CORS test failed with status: ${response.status}`);
    }
    return { success: true, data: await response.json() };
  } catch (error: any) {
    return { success: false, error: error.message || 'Failed to connect to API server' };
  }
};
