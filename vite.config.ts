import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';

// Define interface for environment variables
interface EnvVars {
  [key: string]: string;
}

function loadEnvFile(filename: string): EnvVars {
  try {
    const envPath = path.resolve(filename);
    if (!fs.existsSync(envPath)) return {};
    const envFile = fs.readFileSync(envPath, 'utf8');
    const envVars: EnvVars = {};

    envFile.split('\n').forEach(line => {
      if (!line || line.startsWith('#')) return;
      const [key, ...valueParts] = line.split('=');
      const value = valueParts.join('=').trim();
      if (key && value) {
        const cleanValue = value.split('#')[0].trim().replace(/^["']|["']$/g, '');
        envVars[key.trim()] = cleanValue;
      }
    });

    return envVars;
  } catch (error) {
    console.error(`Error loading ${filename} file:`, error);
    return {};
  }
}

function loadEnvFromFile(): EnvVars {
  return loadEnvFile('.env');
}

function loadEnvFromLocalFile(): EnvVars {
  return loadEnvFile('.env.local');
}

// Configure proxy for call API routes specifically
const configureCallsProxyHandler = (proxy: any) => {
  proxy.on('error', (err: any, req: any, res: any) => {
    console.error('Calls API proxy error:', err.message);
    if (req.method === 'OPTIONS') {
      res.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, Accept',
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Max-Age': '86400',
        'Content-Length': '0'
      });
      res.end();
    }
  });
};

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Load env files with different priorities
  const envFromVite = loadEnv(mode, process.cwd(), '');
  const envFromFile = loadEnvFromFile();
  const envFromLocalFile = loadEnvFromLocalFile();
  
  // Get NGROK_URL from all possible sources with priority
  const ngrokUrl = envFromLocalFile.VITE_NGROK_URL || 
                   envFromLocalFile.NGROK_URL || 
                   envFromFile.VITE_NGROK_URL || 
                   envFromFile.NGROK_URL || 
                   envFromVite.VITE_NGROK_URL || 
                   envFromVite.NGROK_URL;
                   
  // Get API_URL from environment with priority
  const apiUrl = envFromLocalFile.VITE_API_URL || 
                 envFromFile.VITE_API_URL || 
                 envFromVite.VITE_API_URL;
  
  // Default server port and host
  const serverPort = process.env.PORT || 8002;

  // Determine proxy target - use ngrokUrl, normalized apiUrl origin, or localhost
  const normalizedApiOrigin = apiUrl ? apiUrl.replace(/\/api\/v1\/?$/, '') : '';
  const proxyTarget = ngrokUrl || normalizedApiOrigin || `http://localhost:${serverPort}`;
  
  return {
    plugins: [react()],
    optimizeDeps: {
      exclude: ['lucide-react'],
    },
    define: {
      // Make environment variables available globally
      '__NGROK_URL__': JSON.stringify(ngrokUrl),
      '__API_URL__': JSON.stringify(apiUrl),
      // Ensure these are available in import.meta.env
      'import.meta.env.NGROK_URL': JSON.stringify(ngrokUrl),
      'import.meta.env.VITE_NGROK_URL': JSON.stringify(ngrokUrl),
      'import.meta.env.VITE_API_URL': JSON.stringify(apiUrl)
    },
    server: {
      port: 5173,
      strictPort: false,
      cors: {
        origin: '*',
        methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
        credentials: true,
        allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept']
      },
      proxy: {
        // Specific proxy for calls API
        '/api/v1/calls': {
          target: proxyTarget,
          changeOrigin: true,
          secure: false,
          ws: true,
          configure: configureCallsProxyHandler
        },
        // General proxy for other API requests
        '/api': {
          target: proxyTarget,
          changeOrigin: true,
          secure: false,
          ws: true,
          configure: (proxy, _options) => {
            proxy.on('error', (err, req, res) => {
              console.error('Proxy error:', err.message);
              if (req.method === 'OPTIONS') {
                res.writeHead(200, {
                  'Access-Control-Allow-Origin': '*',
                  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
                  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, Accept',
                  'Access-Control-Allow-Credentials': 'true',
                  'Access-Control-Max-Age': '86400',
                  'Content-Length': '0'
                });
                res.end();
              }
            });
          }
        }
      },
    }
  };
});