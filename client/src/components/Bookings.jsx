import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

export default function Bookings({ user, onNavigate }) {
  const [bookings, setBookings] = useState([]);
  const [form, setForm] = useState({
    room_id: 'MAIN-AUD',
    event_name: '',
    booking_date: '',
    timeslot: ''
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function loadBookings() {
    try {
      const data = await apiRequest('/api/bookings');
      setBookings(data.bookings || []);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadBookings();
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const data = await apiRequest('/api/bookings', {
        method: 'POST',
        body: JSON.stringify(form)
      });
      setBookings(data.bookings || []);
      setSuccess(data.message);
      setForm({ room_id: 'MAIN-AUD', event_name: '', booking_date: '', timeslot: '' });
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="dashboard-body">
      <header className="dashboard-header">
        <h2>KLE TECH | Auditorium Portal</h2>
        <span style={{ fontSize: 14 }}>Logged in as: <strong>{user.name}</strong></span>
      </header>

      <div className="page-container">
        <nav className="nav-bar">
          <div>
            <button className="link-btn" onClick={() => onNavigate('dashboard')}>&larr; Return to Dashboard</button>
            <button className="link-btn" onClick={() => onNavigate('preferences')}>Preferences</button>
            <button className="link-btn" onClick={() => onNavigate('timetable')}>Master Timetable</button>
          </div>
        </nav>

        <div className="feature-card">
          <h2>Auditorium Reservation (Conflict Prevention)</h2>
          <p className="muted">Book MAIN-AUD for guest lectures or university activities.</p>

          {error && <p className="error-box">{error}</p>}
          {success && <p className="success-box">{success}</p>}

          <form className="grid-1" onSubmit={handleSubmit}>
            <div>
              <label>Auditorium Venue</label>
              <select value={form.room_id} onChange={(e) => setForm({ ...form, room_id: e.target.value })} required>
                <option value="MAIN-AUD">MAIN-AUD (Main Auditorium)</option>
              </select>
            </div>
            <div>
              <label>Event / Guest Lecture Title</label>
              <input
                type="text"
                placeholder="e.g., Seminar on Parallel Computing"
                value={form.event_name}
                onChange={(e) => setForm({ ...form, event_name: e.target.value })}
                required
              />
            </div>
            <div>
              <label>Reservation Date</label>
              <input
                type="date"
                value={form.booking_date}
                onChange={(e) => setForm({ ...form, booking_date: e.target.value })}
                required
              />
            </div>
            <div>
              <label>Timeslot</label>
              <select value={form.timeslot} onChange={(e) => setForm({ ...form, timeslot: e.target.value })} required>
                <option value="">-- Select Timeslot --</option>
                <option value="08:00 AM - 10:00 AM">08:00 AM - 10:00 AM</option>
                <option value="10:15 AM - 12:15 PM">10:15 AM - 12:15 PM</option>
                <option value="01:30 PM - 03:30 PM">01:30 PM - 03:30 PM</option>
                <option value="03:45 PM - 05:00 PM">03:45 PM - 05:00 PM</option>
              </select>
            </div>
            <button type="submit">Verify Conflict &amp; Book Auditorium</button>
          </form>

          <h3 style={{ marginTop: 28 }}>Confirmed Reservations</h3>
          <table className="data-table">
            <thead>
              <tr><th>Room</th><th>Event</th><th>Date</th><th>Timeslot</th><th>Booked By</th></tr>
            </thead>
            <tbody>
              {bookings.length === 0 ? (
                <tr><td colSpan={5} className="empty-cell">No reservations booked yet.</td></tr>
              ) : bookings.map((b) => (
                <tr key={b.booking_id}>
                  <td><strong>{b.room_id}</strong></td>
                  <td>{b.event_name}</td>
                  <td>{String(b.booking_date).split('T')[0]}</td>
                  <td>{b.timeslot}</td>
                  <td>{b.booked_by_name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
