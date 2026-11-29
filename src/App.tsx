import React, { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import toast, { Toaster } from 'react-hot-toast';
import { AuthProvider, useAuth } from './lib/auth';
import { testApiConnection, testCorsConnection } from './lib/api';
import Navbar from './components/Navbar';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import EmailLeads from './pages/EmailLeads';
import Sequences from './pages/Sequences';
import ColdCalling from './pages/ColdCalling';
import Analytics from './pages/Analytics';
import Settings from './pages/Settings';
import AddLead from './pages/AddLead';
import NgrokChecker from './components/NgrokChecker';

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
    return <Login />;
  }

  return (
    <Router>
      <div className="min-h-screen bg-gray-50 text-gray-900">
        <Navbar />
        <main className="max-w-7xl mx-auto px-4 py-6">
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
    <NgrokChecker>
      <AuthProvider>
        <AppRoutes />
        <Toaster position="top-right" />
      </AuthProvider>
    </NgrokChecker>
  );
}

export default App;
