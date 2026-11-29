import React from 'react';
import { useAuth } from '../lib/auth';
import AdminSettings from '../components/settings/AdminSettings';
import UserSettings from '../components/settings/UserSettings';

export default function Settings() {
  const { isAdmin } = useAuth();
  return isAdmin ? <AdminSettings /> : <UserSettings />;
}
