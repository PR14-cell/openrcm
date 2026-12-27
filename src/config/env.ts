const isClient = typeof window !== 'undefined';

export const getApiBaseUrl = (): string => {
  if (!isClient) {
    return '/api/v1';
  }
  const apiUrlFromLocalStorage = localStorage.getItem('api_url');
  const apiUrlFromEnv = import.meta.env?.VITE_API_URL;
  const apiUrlFromGlobal = (window as any).__API_URL__;

  return apiUrlFromLocalStorage || apiUrlFromEnv || apiUrlFromGlobal || '/api/v1';
};

export const setApiUrl = (url: string): void => {
  localStorage.setItem('api_url', url);
};
