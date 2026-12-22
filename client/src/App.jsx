import { useEffect, useState, useCallback } from 'react';
import { apiRequest } from './api.js';
import Login from './components/Login.jsx';
import Dashboard from './components/Dashboard.jsx';
import Timetable from './components/Timetable.jsx';
import Preferences from './components/Preferences.jsx';
import Bookings from './components/Bookings.jsx';
import Guest from './components/Guest.jsx';
import Resources from './components/Resources.jsx';

export default function App() {
  const [user, setUser] = useState(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [page, setPage] = useState('dashboard');
  const [checking, setChecking] = useState(true);

  const loadSession = useCallback(async () => {
    try {
      const data = await apiRequest('/api/auth/me');
      setUser(data.user);
      setUnreadNotifications(data.unreadNotifications || 0);
    } catch {
      setUser(null);
      setUnreadNotifications(0);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    setUser(null);
    setUnreadNotifications(0);
    setPage('dashboard');
  }

  if (checking) {
    return <div className="loading-screen">Loading KLE Tech Portal...</div>;
  }

  if (!user) {
    return (
      <Login
        onLoginSuccess={async () => {
          await loadSession();
          setPage('dashboard');
        }}
      />
    );
  }

  const navProps = { user, onNavigate: setPage, onLogout: handleLogout };

  if (page === 'timetable') {
    return <Timetable {...navProps} onNotifChange={loadSession} />;
  }
  if (page === 'preferences') {
    return <Preferences {...navProps} />;
  }
  if (page === 'bookings') {
    return <Bookings {...navProps} />;
  }
  if (page === 'guest') {
    return <Guest {...navProps} />;
  }
  if (page === 'resources' && user.role === 'admin') {
    return <Resources {...navProps} />;
  }

  return (
    <Dashboard
      {...navProps}
      unreadNotifications={unreadNotifications}
    />
  );
}
