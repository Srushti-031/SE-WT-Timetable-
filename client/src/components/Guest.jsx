import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

function renderNotifStatus(n) {
  const pillBase = {
    display: 'inline-block',
    padding: '3px 9px',
    borderRadius: 12,
    fontSize: 11.5,
    fontWeight: 'bold'
  };

  if (n.status === 'action_required') {
    return (
      <span style={{ ...pillBase, background: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d' }}>
        WAITING FOR REPLY
      </span>
    );
  }
  if (n.status === 'rescheduled') {
    return (
      <span style={{ ...pillBase, background: '#dcfce7', color: '#166534', border: '1px solid #86efac' }}>
        RESCHEDULED → {n.proposed_day} ({n.proposed_slot})
      </span>
    );
  }
  if (n.status === 'cancelled') {
    return (
      <span style={{ ...pillBase, background: '#fee2e2', color: '#991b1b', border: '1px solid #fca5a5' }}>
        CANCELLED BY FACULTY
      </span>
    );
  }
  if (n.is_read) {
    return (
      <span style={{ ...pillBase, background: '#f1f5f9', color: '#334155', border: '1px solid #cbd5e1' }}>
        ACKNOWLEDGED
      </span>
    );
  }
  return (
    <span style={{ ...pillBase, background: '#dbeafe', color: '#1e40af', border: '1px solid #93c5fd' }}>
      SENT (UNREAD)
    </span>
  );
}

export default function Guest({ user, onNavigate }) {
  const isAdmin = user.role === 'admin';
  const [requests, setRequests] = useState([]);
  const [notificationLog, setNotificationLog] = useState([]);
  const [form, setForm] = useState({
    speaker_name: '',
    organization: '',
    topic: '',
    semester: '3rd Sem CS-AI (Div A)',
    academic_day: 'Monday',
    timeslot: '08:00 AM - 09:00 AM',
    room_name: 'LHC 107 (Classroom)'
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const isSat = form.academic_day === 'Saturday';

  function applyGuestData(data) {
    setRequests(data.requests || []);
    setNotificationLog(data.notificationLog || []);
  }

  async function loadRequests() {
    try {
      applyGuestData(await apiRequest('/api/guest'));
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadRequests();
  }, []);

  function handleDayChange(day) {
    const sat = day === 'Saturday';
    const satOnly = form.timeslot === '12:30 PM - 01:30 PM';
    const afternoon = ['01:30 PM - 02:30 PM', '02:30 PM - 03:30 PM', '03:45 PM - 04:45 PM'].includes(form.timeslot);
    const nextSlot = (sat && afternoon) || (!sat && satOnly) ? '08:00 AM - 09:00 AM' : form.timeslot;
    setForm({ ...form, academic_day: day, timeslot: nextSlot });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const endpoint = isAdmin ? '/api/guest/schedule' : '/api/guest/request';
      const data = await apiRequest(endpoint, { method: 'POST', body: JSON.stringify(form) });
      applyGuestData(data);
      setSuccess(data.message);
      setForm({ ...form, speaker_name: '', organization: '', topic: '' });
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleAction(id, action) {
    setError('');
    setSuccess('');
    try {
      const data = await apiRequest(`/api/guest/${action}/${id}`, { method: 'POST' });
      applyGuestData(data);
      setSuccess(data.message);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="dashboard-body">
      <header className="dashboard-header">
        <h2>KLE TECH | Guest Faculty Portal</h2>
        <span style={{ fontSize: 14 }}>Logged in as: <strong>{user.name}</strong> ({user.role})</span>
      </header>

      <div className="page-container" style={{ maxWidth: 980 }}>
        <nav className="nav-bar">
          <div>
            <button className="link-btn" onClick={() => onNavigate('dashboard')}>&larr; Return to Dashboard</button>
            <button className="link-btn" onClick={() => onNavigate('timetable')}>Master Timetable</button>
            <button className="link-btn" onClick={() => onNavigate('preferences')}>Preferences</button>
            <button className="link-btn" onClick={() => onNavigate('bookings')}>Auditorium</button>
          </div>
        </nav>

        <div className="feature-card">
          <h2>{isAdmin ? 'Guest Faculty Notification & Approval' : 'Request a Guest Faculty / Special Lecture'}</h2>
          <div className="info-note">
            <strong>Guest Lecture Override Policy:</strong> If a regular faculty member already has a class at this time, an official notice is sent to them naming the guest faculty and asking whether they want to <strong>reschedule</strong> their class to a free slot or simply <strong>cancel</strong> it. Admin is notified of their choice.
          </div>

          {error && <p className="error-box">{error}</p>}
          {success && <p className="success-box">{success}</p>}

          <form className="grid-2" onSubmit={handleSubmit}>
            <div>
              <label>Guest Speaker / Industrialist Name</label>
              <input placeholder="e.g. Dr. Rajesh Rao" value={form.speaker_name} onChange={(e) => setForm({ ...form, speaker_name: e.target.value })} required />
            </div>
            <div>
              <label>Organization / Company</label>
              <input placeholder="e.g. Infosys / Google Cloud" value={form.organization} onChange={(e) => setForm({ ...form, organization: e.target.value })} required />
            </div>
            <div style={{ gridColumn: 'span 2' }}>
              <label>Session Topic / Subject Matter</label>
              <input placeholder="e.g. Applied Microservices in Production Systems" value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} required />
            </div>
            <div>
              <label>Target Cohort / Semester</label>
              <select value={form.semester} onChange={(e) => setForm({ ...form, semester: e.target.value })} required>
                <option value="3rd Sem CS-AI (Div A)">3rd Sem CS-AI (Div A)</option>
                <option value="3rd Sem CS-AI (Div B)">3rd Sem CS-AI (Div B)</option>
                <option value="5th Sem CS-AI (Div A)">5th Sem CS-AI (Div A)</option>
                <option value="5th Sem CS-AI (Div B)">5th Sem CS-AI (Div B)</option>
              </select>
            </div>
            <div>
              <label>Academic Day (Saturday = Half Day up to 01:30 PM)</label>
              <select value={form.academic_day} onChange={(e) => handleDayChange(e.target.value)} required>
                <option value="Monday">Monday</option>
                <option value="Tuesday">Tuesday</option>
                <option value="Wednesday">Wednesday</option>
                <option value="Thursday">Thursday</option>
                <option value="Friday">Friday</option>
                <option value="Saturday">Saturday (Half Day: Up to 01:30 PM)</option>
              </select>
            </div>
            <div>
              <label>Timeslot</label>
              <select value={form.timeslot} onChange={(e) => setForm({ ...form, timeslot: e.target.value })} required>
                <option value="08:00 AM - 09:00 AM">08:00 AM - 09:00 AM</option>
                <option value="09:00 AM - 10:00 AM">09:00 AM - 10:00 AM</option>
                <option value="10:15 AM - 11:15 AM">10:15 AM - 11:15 AM</option>
                <option value="11:15 AM - 12:15 PM">11:15 AM - 12:15 PM</option>
                <option value="12:30 PM - 01:30 PM" disabled={!isSat}>12:30 PM - 01:30 PM (Saturday Only)</option>
                <option value="01:30 PM - 02:30 PM" disabled={isSat}>01:30 PM - 02:30 PM</option>
                <option value="02:30 PM - 03:30 PM" disabled={isSat}>02:30 PM - 03:30 PM</option>
                <option value="03:45 PM - 04:45 PM" disabled={isSat}>03:45 PM - 04:45 PM</option>
              </select>
            </div>
            <div>
              <label>Allocated Venue</label>
              <select value={form.room_name} onChange={(e) => setForm({ ...form, room_name: e.target.value })} required>
                <option value="LHC 107 (Classroom)">LHC 107 (Classroom)</option>
                <option value="Lab 6 (Lab)">Lab 6 (Lab)</option>
                <option value="MAIN-AUD">MAIN-AUD (Main Auditorium)</option>
              </select>
            </div>
            <button type="submit" className="btn-blue" style={{ gridColumn: 'span 2' }}>
              {isAdmin ? 'Notify Affected Faculty (Reschedule / Cancel Prompt)' : 'Submit Guest Lecture Request to Admin'}
            </button>
          </form>
        </div>

        <div className="feature-card">
          <h3>Guest Lecture Requests Log</h3>
          <table className="data-table">
            <thead>
              <tr><th>Requested By</th><th>Speaker &amp; Org</th><th>Topic</th><th>Cohort &amp; Slot</th><th>Status / Action</th></tr>
            </thead>
            <tbody>
              {requests.length === 0 ? (
                <tr><td colSpan={5} className="empty-cell">No guest lectures scheduled or requested yet.</td></tr>
              ) : requests.map((r) => (
                <tr key={r.request_id}>
                  <td>{r.requested_by_name}</td>
                  <td><strong>{r.speaker_name}</strong><br /><small style={{ color: '#666' }}>{r.organization}</small></td>
                  <td>{r.topic}</td>
                  <td>{r.semester}<br /><small>{r.academic_day} | {r.timeslot}</small></td>
                  <td>
                    {isAdmin && r.status === 'pending' ? (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button className="btn-sm btn-green" onClick={() => handleAction(r.request_id, 'approve')}>Approve &amp; Notify</button>
                        <button className="btn-sm btn-danger" onClick={() => handleAction(r.request_id, 'reject')}>Reject</button>
                      </div>
                    ) : (
                      <strong style={{ textTransform: 'uppercase', fontSize: 12 }}>
                        {r.status === 'approved' ? 'APPROVED (FACULTY NOTIFIED)' : r.status}
                      </strong>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="feature-card">
          <h3>Faculty Notifications &amp; Responses</h3>
          <table className="data-table">
            <thead>
              <tr><th>Faculty</th><th>Notice Details</th><th>Date</th><th>Response Status</th></tr>
            </thead>
            <tbody>
              {notificationLog.length === 0 ? (
                <tr><td colSpan={4} className="empty-cell">No guest lecture notifications sent yet.</td></tr>
              ) : notificationLog.map((n) => (
                <tr key={n.notif_id}>
                  <td><strong>{n.faculty_name}</strong></td>
                  <td style={{ fontSize: 12.5, lineHeight: 1.4 }}>{n.message}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{new Date(n.created_at).toLocaleDateString()}</td>
                  <td>{renderNotifStatus(n)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}