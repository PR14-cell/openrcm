const express = require('express');
const path = require('path');
const fs = require('fs');
const cors = require('cors');
const dotenv = require('dotenv');
const emailRoutes = require('./routes/email.js');
const callRoutes = require('./routes/calls.js');
const crmRoutes = require('./routes/crm.js');
const { authRouter, requireAuth } = require('./auth.js');
const { processWorkflowSteps } = require('./services/workflowService.js');
require('./db.js'); // Ensure SQLite database & encryption initialize on boot

dotenv.config();

const app = express();

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Enhanced CORS setup for all routes
const corsOptions = {
  origin: function (origin, callback) {
    if (!origin) {
      return callback(null, true);
    }

    const allowedOrigins = [
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://localhost:8002',
      'http://127.0.0.1:8002',
      'https://fastcrm.netlify.app',
      /^https:\/\/.*\.ngrok-free\.app$/
    ];

    const isAllowedExact = allowedOrigins.some(allowedOrigin => {
      if (typeof allowedOrigin === 'string') {
        return allowedOrigin === origin;
      } else if (allowedOrigin instanceof RegExp) {
        return allowedOrigin.test(origin);
      }
      return false;
    });

    if (isAllowedExact || process.env.ALLOW_ALL_ORIGINS === 'true') {
      return callback(null, true);
    }

    if (/^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/.test(origin)) {
      return callback(null, true);
    }

    console.log(`[CORS] Rejecting request from origin: ${origin}`);
    callback(new Error(`Origin ${origin} not allowed by CORS policy`));
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Content-Length', 'X-Requested-With', 'Accept', 'Origin'],
  credentials: true,
  preflightContinue: false,
  optionsSuccessStatus: 204
};

app.use(cors(corsOptions));

app.options('*', (req, res) => {
  res.header('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, Content-Length, X-Requested-With, Accept, Origin');
  res.header('Access-Control-Allow-Credentials', 'true');
  res.sendStatus(204);
});

app.use(express.json({ limit: '25mb' }));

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

setInterval(processWorkflowSteps, 60000);
processWorkflowSteps();

const PORT = process.env.PORT || 8002;
const HOST = process.env.HOST || '0.0.0.0';

app.listen(PORT, HOST, () => {
  console.log(`Server running on http://${HOST}:${PORT}`);
  console.log(`CRM API available at http://localhost:${PORT}/api/v1/crm`);
});
