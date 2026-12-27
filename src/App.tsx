import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import toast, { Toaster } from 'react-hot-toast';
import { AuthProvider, useAuth } from './lib/auth';
import { testApiConnection, testCorsConnection } from './lib/api';
import Navbar from './components/Navbar';

const Login = lazy(() => import('./pages/Login'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const EmailLeads = lazy(() => import('./pages/EmailLeads'));
const Sequences = lazy(() => import('./pages/Sequences'));
const ColdCalling = lazy(() => import('./pages/ColdCalling'));
const Analytics = lazy(() => import('./pages/Analytics'));
const Settings = lazy(() => import('./pages/Settings'));
const AddLead = lazy(() => import('./pages/AddLead'));

function PageFallback() {
  return (
    <div className="min-h-[40vh] flex items-center justify-center">
      <p className="text-sm text-gray-500">Loading...</p>
    </div>
  );
}

function AppRoutes() {
  const { user, loading, isAdmin } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <p className="text-sm text-gray-500">Loading...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <Suspense fallback={<PageFallback />}>
        <Login />
      </Suspense>
    );
  }

  return (
    <Router>
      <div className="min-h-screen bg-gray-50 text-gray-900">
        <Navbar />
        <main className="max-w-7xl mx-auto px-4 py-6">
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/email-leads" element={<EmailLeads />} />
              <Route path="/cold-calling" element={<ColdCalling />} />
              <Route path="/sequences" element={isAdmin ? <Sequences /> : <Navigate to="/" replace />} />
              <Route path="/analytics" element={<Analytics />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/add-lead" element={<AddLead />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </Router>
  );
}

function App() {
  useEffect(() => {
    // Run automatic background API & CORS verification once on app load
    let cancelled = false;
    (async () => {
      try {
        const [health, cors] = await Promise.all([testApiConnection(), testCorsConnection()]);
        if (!cancelled && (!health.success || !cors.success)) {
          toast.error('Server connection check failed. Please verify the backend is running.');
        }
      } catch {
        if (!cancelled) {
          toast.error('Unable to reach server.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <AuthProvider>
      <AppRoutes />
      <Toaster position="top-right" />
    </AuthProvider>
  );
}

export default App;
