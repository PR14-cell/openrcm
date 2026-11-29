const nodemailer = require('nodemailer');
const dotenv = require('dotenv');
const { getSetting } = require('../db.js');

dotenv.config();

function getEffectiveSmtpConfig() {
  const saved = getSetting('smtp', {});
  return {
    host: saved.host || process.env.VITE_EMAIL_HOST || '',
    port: parseInt(saved.port || process.env.VITE_EMAIL_PORT || '587', 10),
    secure: saved.secure !== undefined ? Boolean(saved.secure) : process.env.VITE_EMAIL_SECURE === 'true',
    user: saved.user || process.env.VITE_EMAIL_USER || '',
    password: saved.password || process.env.VITE_EMAIL_PASSWORD || '',
    fromName: saved.fromName || 'Sales Team'
  };
}

function createTransporter() {
  const cfg = getEffectiveSmtpConfig();
  if (!cfg.host || cfg.host === 'smtp.example.com') {
    return null;
  }
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port || 587,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.password,
    },
    pool: true,
    maxConnections: 1,
    maxMessages: 50,
    connectionTimeout: 30000,
    greetingTimeout: 30000,
    socketTimeout: 60000,
    tls: {
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2'
    }
  });
}

let transporterInstance = createTransporter();

const transporter = {
  sendMail: async (mailOptions) => {
    const active = createTransporter();
    if (!active) {
      throw new Error('SMTP is not configured. Please configure Email Settings in Setup & Settings.');
    }
    transporterInstance = active;
    return active.sendMail(mailOptions);
  },
  verify: async () => {
    const active = createTransporter();
    if (!active) {
      throw new Error('SMTP is not configured. Please enter valid SMTP host and credentials.');
    }
    transporterInstance = active;
    return active.verify();
  }
};

const getEmailConfig = () => {
  const cfg = getEffectiveSmtpConfig();
  return {
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    user: cfg.user,
    fromName: cfg.fromName,
    configured: Boolean(cfg.host && cfg.host !== 'smtp.example.com' && cfg.user)
  };
};

module.exports = { transporter, getEmailConfig, getEffectiveSmtpConfig };
