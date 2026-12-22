import { useState } from 'react';
import { apiRequest } from '../api.js';

export default function Login({ onLoginSuccess }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    setIsError(false);

    try {
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, rememberMe })
      });
      setMessage(data.message || 'Login successful!');
      await onLoginSuccess();
    } catch (err) {
      setIsError(true);
      setMessage(err.message);
      setBusy(false);
    }
  }

  return (
    <main className="login-container">
      <section className="login-left">
        <div className="brand">
          <div className="brand-logo">K</div>
          <span>KLE TECH</span>
        </div>

        <div className="welcome-text">
          <p className="small-heading">UNIVERSITY MANAGEMENT SYSTEM</p>
          <h1>Plan better.<br />Work smarter.</h1>
          <p>
            A centralized platform for managing academic timetables,
            classrooms and auditorium bookings.
          </p>
        </div>

        <div className="left-footer">KLE Technological University</div>
      </section>

      <section className="login-right">
        <div className="login-card">
          <p className="login-label">WELCOME BACK</p>
          <h2>Sign in to your account</h2>
          <p className="login-description">Enter your credentials to continue.</p>

          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label htmlFor="email">Email address</label>
              <input
                type="email"
                id="email"
                placeholder="name@kletech.ac.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="password">Password</label>
              <input
                type="password"
                id="password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            <div className="form-options">
              <label className="remember">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                Remember me
              </label>
            </div>

            <button type="submit" disabled={busy}>
              {busy ? 'Signing in...' : 'Sign In'}
            </button>

            {message && (
              <p className="login-msg" style={{ color: isError ? '#d93025' : '#188038' }}>
                {message}
              </p>
            )}
          </form>

          <div className="login-footer">© 2026 KLE Technological University</div>
        </div>
      </section>
    </main>
  );
}
