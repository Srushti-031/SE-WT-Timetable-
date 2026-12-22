import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

export default function Preferences({ user, onNavigate }) {
  const [preferences, setPreferences] = useState([]);
  const [form, setForm] = useState({ course_code: '', preferred_timeslot: '', room_type: '' });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function loadPrefs() {
    try {
      const data = await apiRequest('/api/preferences');
      setPreferences(data.preferences || []);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadPrefs();
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const data = await apiRequest('/api/preferences', {
        method: 'POST',
        body: JSON.stringify(form)
      });
      setPreferences(data.preferences || []);
      setSuccess(data.message);
      setForm({ course_code: '', preferred_timeslot: '', room_type: '' });
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(id) {
    if (!window.confirm('Withdraw this preference request?')) return;
    try {
      await apiRequest(`/api/preferences/${id}`, { method: 'DELETE' });
      await loadPrefs();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="dashboard-body">
      <header className="dashboard-header">
        <h2>KLE TECH | Preferences Portal</h2>
        <span style={{ fontSize: 14 }}>Logged in as: <strong>{user.name}</strong> ({user.role})</span>
      </header>

      <div className="page-container" style={{ maxWidth: 950 }}>
        <nav className="nav-bar">
          <div>
            <button className="link-btn" onClick={() => onNavigate('dashboard')}>&larr; Return to Dashboard</button>
            <button className="link-btn" onClick={() => onNavigate('bookings')}>Auditorium</button>
            <button className="link-btn" onClick={() => onNavigate('timetable')}>Master Timetable</button>
          </div>
        </nav>

        <div className="feature-card">
          <h2>Faculty Course &amp; Timing Preferences</h2>
          <p className="muted">Submit course preferences with timeslots adapted to break hours.</p>

          {error && <p className="error-box">{error}</p>}
          {success && <p className="success-box">{success}</p>}

          <form className="grid-1" onSubmit={handleSubmit}>
            <div>
              <label>Subject / Course</label>
              <select value={form.course_code} onChange={(e) => setForm({ ...form, course_code: e.target.value })} required>
                <option value="">-- Select Subject --</option>
                <option value="OSPP">Operating Systems Principles &amp; Programming (OSPP)</option>
                <option value="DAA">Design and Analysis of Algorithms (DAA)</option>
                <option value="WT">Web Technology (WT)</option>
                <option value="DMS">Discrete Mathematical Structures (DMS)</option>
                <option value="DBMS">Database Management Systems (DBMS)</option>
                <option value="SE">Software Engineering (SE)</option>
                <option value="AI">Artificial Intelligence (AI)</option>
                <option value="ML">Machine Learning (ML)</option>
                <option value="CN">Computer Networks (CN)</option>
              </select>
            </div>
            <div>
              <label>Preferred Timeslot</label>
              <select value={form.preferred_timeslot} onChange={(e) => setForm({ ...form, preferred_timeslot: e.target.value })} required>
                <option value="">-- Select Preferred Timeslot --</option>
                <option value="08:00 AM - 09:00 AM">08:00 AM - 09:00 AM</option>
                <option value="09:00 AM - 10:00 AM">09:00 AM - 10:00 AM</option>
                <option value="10:15 AM - 11:15 AM">10:15 AM - 11:15 AM</option>
                <option value="11:15 AM - 12:15 PM">11:15 AM - 12:15 PM</option>
                <option value="01:30 PM - 02:30 PM">01:30 PM - 02:30 PM</option>
                <option value="02:30 PM - 03:30 PM">02:30 PM - 03:30 PM</option>
                <option value="03:45 PM - 04:45 PM">03:45 PM - 04:45 PM</option>
                <option value="03:45 PM - 05:00 PM">03:45 PM - 05:00 PM</option>
              </select>
            </div>
            <div>
              <label>Required Venue</label>
              <select value={form.room_type} onChange={(e) => setForm({ ...form, room_type: e.target.value })} required>
                <option value="">-- Select Venue --</option>
                <option value="LHC 107 (Classroom)">LHC 107 (Classroom)</option>
                <option value="Lab 6 (Lab)">Lab 6 (Lab)</option>
              </select>
            </div>
            <button type="submit">Submit Preference</button>
          </form>

          <h3 style={{ marginTop: 32 }}>Saved Department Preferences</h3>
          <table className="data-table">
            <thead>
              <tr><th>Faculty Name</th><th>Course Code</th><th>Preferred Timeslot</th><th>Room Type</th><th>Action</th></tr>
            </thead>
            <tbody>
              {preferences.length === 0 ? (
                <tr><td colSpan={5} className="empty-cell">No preferences submitted yet.</td></tr>
              ) : preferences.map((p) => (
                <tr key={p.pref_id}>
                  <td><strong>{p.faculty_name}</strong></td>
                  <td>{p.course_code}</td>
                  <td>{p.preferred_timeslot}</td>
                  <td>{p.room_type}</td>
                  <td>
                    {user.role === 'admin' || user.user_id === p.user_id ? (
                      <button className="btn-sm btn-danger" onClick={() => handleDelete(p.pref_id)}>Delete</button>
                    ) : (
                      <span style={{ color: '#999', fontSize: 12 }}>Locked</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
