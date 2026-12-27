const express = require('express');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const cors = require('cors');
const dotenv = require('dotenv');
const emailRoutes = require('./routes/email.js');
const callRoutes = require('./routes/calls.js');
const crmRoutes = require('./routes/crm.js');
const { authRouter, requireAuth } = require('./auth.js');
const { processWorkflowSteps } = require('./services/workflowService.js');
const { isSupabaseConfigured } = require('./config/supabase.js');
const { db } = require('./db.js'); // Ensure SQLite database & encryption initialize on boot

dotenv.config();

const app = express();
app.set('trust proxy', 1);

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Enhanced CORS setup for local, LAN, Docker, and reverse-proxy deployments
const extraOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const corsOptionsDelegate = (req, callback) => {
  const origin = req.headers.origin;
  if (!origin) {
    return callback(null, { origin: true, credentials: true });
  }

  const forwardedHost = req.headers['x-forwarded-host'] || req.headers.host;
  try {
    const parsedOrigin = new URL(origin);
    if (forwardedHost && parsedOrigin.host === forwardedHost) {
      return callback(null, {
        origin: true,
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
        allowedHeaders: ['Content-Type', 'Authorization', 'Content-Length', 'X-Requested-With', 'Accept', 'Origin'],
        credentials: true,
        optionsSuccessStatus: 204
      });
    }
  } catch (_) {}

  const allowedOrigins = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:8002',
    'http://127.0.0.1:8002',
    process.env.VITE_APP_URL,
    process.env.APP_URL,
    ...extraOrigins,
    /^https:\/\/.*\.ngrok-free\.app$/
  ].filter(Boolean);

  const isAllowedExact = allowedOrigins.some((allowedOrigin) =>
    typeof allowedOrigin === 'string' ? allowedOrigin === origin : allowedOrigin.test(origin)
  );

  const isPrivateNetwork = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/.test(origin);

  if (isAllowedExact || isPrivateNetwork || process.env.ALLOW_ALL_ORIGINS === 'true') {
    return callback(null, {
      origin: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
      allowedHeaders: ['Content-Type', 'Authorization', 'Content-Length', 'X-Requested-With', 'Accept', 'Origin'],
      credentials: true,
      optionsSuccessStatus: 204
    });
  }

  console.log(`[CORS] Rejecting request from origin: ${origin}`);
  callback(new Error(`Origin ${origin} not allowed by CORS policy`));
};

app.use(cors(corsOptionsDelegate));
app.options('*', cors(corsOptionsDelegate));

app.use(express.json({ limit: '25mb' }));

// Lightweight gzip compression for JSON payloads > 1 KB without extra dependencies
app.use((req, res, next) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip')) return next();

  const origJson = res.json.bind(res);
  res.json = (body) => {
    const raw = JSON.stringify(body);
    if (Buffer.byteLength(raw) < 1024) {
      return origJson(body);
    }
    zlib.gzip(raw, (err, compressed) => {
      if (err || res.headersSent) {
        return origJson(body);
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', compressed.length);
      res.end(compressed);
    });
    return res;
  };
  next();
});

// Public auth routes
app.use('/api/v1/auth', authRouter);

// Protected CRM API routes
app.use('/api/v1/crm', crmRoutes);

// Email routes (keep pixel/click tracking public, protect sending/config)
app.use('/api/v1/email', (req, res, next) => {
  if (req.path.startsWith('/open/') || req.path.startsWith('/click/') || req.path === '/test-tracking') {
    return next();
  }
  return requireAuth(req, res, next);
}, emailRoutes);

// Call routes (keep VAPI/Twilio webhooks public, protect CRM call actions)
app.use('/api/v1/calls', (req, res, next) => {
  if (
    req.path.startsWith('/vapi-webhook') ||
    req.path.startsWith('/vapi-bridge') ||
    req.path.startsWith('/twiml') ||
    req.path.startsWith('/status-callback') ||
    req.path.startsWith('/recording')
  ) {
    return next();
  }
  return requireAuth(req, res, next);
}, callRoutes);

app.get('/api/cors-test', (req, res) => {
  res.json({
    success: true,
    message: 'CORS is working correctly!',
    timestamp: new Date().toISOString()
  });
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'up',
    message: 'API server is running',
    timestamp: new Date().toISOString(),
    version: '2.1.0'
  });
});

const distPath = path.resolve(__dirname, '..', 'dist');
if (fs.existsSync(distPath)) {
  app.use('/assets', express.static(path.join(distPath, 'assets'), { maxAge: '7d', immutable: true }));
  app.use(express.static(distPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

app.use((err, req, res, next) => {
  console.error('Global error handler caught:', err);
  res.status(err.status || 500).json({
    success: false,
    error: err.message || 'Something went wrong',
    stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
  });
});

const workflowTimer = isSupabaseConfigured ? setInterval(processWorkflowSteps, 60000) : null;
if (isSupabaseConfigured) {
  processWorkflowSteps();
}

const PORT = process.env.PORT || 8002;
const HOST = process.env.HOST || '0.0.0.0';

const server = app.listen(PORT, HOST, () => {
  console.log(`Server running on http://${HOST}:${PORT}`);
  console.log(`CRM API available at http://localhost:${PORT}/api/v1/crm`);
});

function shutdown(signal) {
  console.log(`Received ${signal}, shutting down cleanly...`);
  if (workflowTimer) clearInterval(workflowTimer);
  server.close(() => {
    try { db.close(); } catch (_) {}
    process.exit(0);
  });
  setTimeout(() => {
    try { db.close(); } catch (_) {}
    process.exit(0);
  }, 3000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
