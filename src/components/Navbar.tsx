import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Mail,
  Phone,
  ListChecks,
  BarChart3,
  Settings,
  LayoutDashboard,
  LogOut,
} from 'lucide-react';
import { useAuth } from '../lib/auth';

const Navbar = () => {
  const location = useLocation();
  const { user, isAdmin, logout } = useAuth();

  const adminNavItems = [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/email-leads', label: 'Email', icon: Mail },
    { to: '/cold-calling', label: 'Calling', icon: Phone },
    { to: '/sequences', label: 'Sequences', icon: ListChecks },
    { to: '/analytics', label: 'Production', icon: BarChart3 },
    { to: '/settings', label: 'Settings', icon: Settings },
  ];

  const userNavItems = [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/email-leads', label: 'Email', icon: Mail },
    { to: '/cold-calling', label: 'Calling', icon: Phone },
    { to: '/analytics', label: 'Production', icon: BarChart3 },
    { to: '/settings', label: 'Settings', icon: Settings },
  ];

  const navItems = isAdmin ? adminNavItems : userNavItems;

  return (
    <nav className="bg-white border-b border-gray-200 sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-4">
        <div className="flex items-center justify-between h-14 gap-4">
          <Link to="/" className="text-base font-semibold text-gray-900 shrink-0">
            CRM
          </Link>

          <div className="flex items-center space-x-1 overflow-x-auto">
            {navItems.map(({ to, label, icon: Icon }) => {
              const isActive = location.pathname === to;
              return (
                <Link
                  key={to}
                  to={to}
                  className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-sm font-medium whitespace-nowrap ${
                    isActive
                      ? 'bg-gray-100 text-gray-900'
                      : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </Link>
              );
            })}
          </div>

          {user && (
            <div className="flex items-center gap-3 shrink-0 text-sm">
              <span className="hidden sm:inline text-gray-600">
                {user.name} ({isAdmin ? 'Admin' : 'User'})
              </span>
              <button
                onClick={logout}
                className="flex items-center gap-1 px-2.5 py-1 text-xs text-gray-600 hover:text-gray-900 border border-gray-200 rounded-md"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Logout</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
};

export default Navbar;
