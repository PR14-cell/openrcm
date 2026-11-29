const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;
const supabaseServiceKey = process.env.VITE_SUPABASE_SERVICE_ROLE_KEY;

const isConfigured = Boolean(
  supabaseUrl &&
  supabaseKey &&
  !supabaseUrl.includes('dummy') &&
  !supabaseUrl.includes('your_supabase')
);

let supabase = null;
let supabaseServiceClient = null;

if (isConfigured) {
  try {
    supabase = createClient(supabaseUrl, supabaseKey);
    if (supabaseServiceKey && !supabaseServiceKey.includes('dummy')) {
      supabaseServiceClient = createClient(supabaseUrl, supabaseServiceKey);
      console.log('Supabase service client initialized for bypassing RLS');
    }
  } catch (error) {
    console.error('Error initializing Supabase client:', error.message);
  }
} else {
  console.log('Supabase external credentials not configured — using local SQLite CRM database.');
}

// Graceful stub when Supabase is not configured so legacy routes do not crash
const noopQuery = {
  select: () => noopQuery,
  insert: () => noopQuery,
  update: () => noopQuery,
  delete: () => noopQuery,
  upsert: () => noopQuery,
  eq: () => noopQuery,
  in: () => noopQuery,
  lte: () => noopQuery,
  is: () => noopQuery,
  order: () => noopQuery,
  limit: () => noopQuery,
  single: () => Promise.resolve({ data: null, error: { message: 'Supabase not configured' } }),
  then: (resolve) => resolve({ data: [], error: null })
};

const safeClient = supabase || {
  from: () => noopQuery,
  rpc: () => Promise.resolve({ data: null, error: { message: 'Supabase not configured' } }),
  auth: {
    getSession: () => Promise.resolve({ data: { session: null }, error: null })
  }
};

const getDbClient = () => {
  return supabaseServiceClient || safeClient;
};

module.exports = {
  supabase: safeClient,
  supabaseServiceClient,
  getDbClient,
  isSupabaseConfigured: isConfigured
};
