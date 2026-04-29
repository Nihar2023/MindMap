// ─────────────────────────────────────────────────────────────────────────────
//  src/main.jsx  —  Root entry point for MindFlow AI Studio
// ─────────────────────────────────────────────────────────────────────────────

import React, { useState } from 'react';
import ReactDOM from 'react-dom/client';
import axios from 'axios';

import AuthPages from './auth-pages';
import App       from './App';

const API_BASE = 'http://localhost:8000';

/* ── Session helpers ── */
function saveSession(user)  { localStorage.setItem('mf-session', JSON.stringify(user)); }
function clearSession()     { localStorage.removeItem('mf-session'); localStorage.removeItem('mf-user'); }
function loadSession() {
  try { return JSON.parse(localStorage.getItem('mf-session') || localStorage.getItem('mf-user') || 'null'); }
  catch { return null; }
}

/* ── Root ── */
function Root() {
  const [user, setUser] = useState(() => loadSession());

  const handleLogin = (userData = { name: 'User', email: '' }) => {
    saveSession(userData);
    setUser(userData);
  };

  const handleUserUpdate = (userData) => {
    const next = { ...user, ...userData };
    saveSession(next);
    setUser(next);
  };

  const handleLogout = () => {
    const token = user?.token;
    if (token) {
      axios.post(`${API_BASE}/auth/logout`, {}, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
    }
    clearSession();
    setUser(null);
  };

  if (user) return <App onLogout={handleLogout} user={user} onUserUpdate={handleUserUpdate} />;
  return <AuthPages onLogin={handleLogin} />;
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
