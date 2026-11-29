/**
 * Centralized access to environment variables
 * This ensures consistent access across the application
 */

// Check if we are in the client (browser) or server environment
const isClient = typeof window !== 'undefined';

// Default local fallback URLs for development
const HARD_CODED_NGROK_URL = "http://localhost:8002";
const HARD_CODED_API_URL = "http://localhost:8002/api/v1";

// Get ngrok URL with proper priority:
// 1. localStorage (user override)
// 2. Environment variables from Vite
// 3. Global variable from vite.config.ts
// 4. Default fallback
export const getNgrokUrl = (): string => {
  if (isClient) {
    // Client-side environment
    const fromLocalStorage = localStorage.getItem('ngrok_url');
    // Try to access environment variables defined by Vite
    const fromViteEnv = import.meta.env?.VITE_NGROK_URL || import.meta.env?.NGROK_URL;
    // Use global variable defined in vite.config.ts
    const fromGlobal = (window as any).__NGROK_URL__;
    
    // Log all sources for debugging
    console.log('[env.ts] NGROK sources:', {
      localStorage: fromLocalStorage,
      hardCoded: HARD_CODED_NGROK_URL,
      viteEnv: fromViteEnv,
      global: fromGlobal
    });
    
    return fromLocalStorage || fromViteEnv || fromGlobal || HARD_CODED_NGROK_URL || '';
  } else {
    // Server-side environment (should never be executed in browser)
    return process.env.NGROK_URL || HARD_CODED_NGROK_URL;
  }
};

// Get API base URL based on environment
export const getApiBaseUrl = (): string => {
  if (!isClient) {
    return '/api/v1';
  }
  const apiUrlFromLocalStorage = localStorage.getItem('api_url');
  const apiUrlFromEnv = import.meta.env?.VITE_API_URL;
  const apiUrlFromGlobal = (window as any).__API_URL__;

  if (apiUrlFromLocalStorage) return apiUrlFromLocalStorage;
  if (apiUrlFromEnv) return apiUrlFromEnv;
  if (apiUrlFromGlobal) return apiUrlFromGlobal;

  return '/api/v1';
};

// Set API URL in localStorage
export const setApiUrl = (url: string): void => {
  localStorage.setItem('api_url', url);
  console.log(`Set API URL to ${url}`);
};

// Set ngrok URL in localStorage
export const setNgrokUrl = (url: string): void => {
  localStorage.setItem('ngrok_url', url);
  console.log(`Set ngrok URL to ${url}`);
  
  // Also set the API URL based on this ngrok URL
  const apiUrl = `${url}/api/v1`;
  setApiUrl(apiUrl);
};

// Clear ngrok URL from localStorage
export const clearNgrokUrl = (): void => {
  localStorage.removeItem('ngrok_url');
  localStorage.removeItem('api_url');
  localStorage.removeItem('ngrok_prompt_shown');
  console.log('Cleared ngrok URL settings');
}; 