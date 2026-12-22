import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

export default function Resources({ user, onNavigate }) {
  const [facultyList, setFacultyList] = useState([]);
  const [courses, setCourses] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [edits, setEdits] = useState({});
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [courseForm, setCourseForm] = useState({
    course_code: '',
    course_name: '',
    semester: '3rd Sem CS-AI (Div A)',
    faculty_id: '',
    theory_sessions: 3,
    lab_sessions: 1,
    self_study_credits: 0,
    lab_duration_hours: 2
  });

  const [roomForm, setRoomForm] = useState({
    room_name: '',
    room_type: 'Classroom',
    capacity: 60,
    facilities: ''
  });

  function syncData(data) {
    setFacultyList(data.facultyList || []);
    setCourses(data.courses || []);
    setRooms(data.rooms || []);
    const nextEdits = {};
    (data.courses || []).forEach((c) => {
      nextEdits[c.course_id] = {
        theory_sessions: c.theory_sessions ?? 3,
        lab_sessions: c.lab_sessions ?? 0,
        self_study_credits: c.self_study_credits ?? 0,
        lab_duration_hours: c.lab_duration_hours ?? 2
      };
    });
    setEdits(nextEdits);
    if (data.facultyList?.length) {
      setCourseForm((prev) =>
        prev.faculty_id ? prev : { ...prev, faculty_id: String(data.facultyList[0].user_id) }
      );
    }
  }

  async function loadResources() {
    try {
      syncData(await apiRequest('/api/resources'));
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadResources();
  }, []);

  async function handleAddCourse(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const data = await apiRequest('/api/resources/courses', {
        method: 'POST',
        body: JSON.stringify(courseForm)
      });
      syncData(data);
      setSuccess(data.message);
      setCourseForm((prev) => ({ ...prev, course_code: '', course_name: '' }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleUpdateCourse(id) {
    setError('');
    setSuccess('');
    try {
      const data = await apiRequest(`/api/resources/courses/${id}`, {
        method: 'PUT',
        body: JSON.stringify(edits[id])
      });
      syncData(data);
      setSuccess(data.message);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteCourse(id) {
    if (!window.confirm('Delete this course?')) return;
    try {
      syncData(await apiRequest(`/api/resources/courses/${id}`, { method: 'DELETE' }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleAddRoom(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const data = await apiRequest('/api/resources/rooms', {
        method: 'POST',
        body: JSON.stringify(roomForm)
      });
      syncData(data);
      setSuccess(data.message);
      setRoomForm({ room_name: '', room_type: 'Classroom', capacity: 60, facilities: '' });
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteRoom(id) {
    try {
      syncData(await apiRequest(`/api/resources/rooms/${id}`, { method: 'DELETE' }));
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="dashboard-body">
      <header className="dashboard-header">
        <h2>KLE TECH | Course Credits (T-L-S) &amp; Room Inventory</h2>
        <span style={{ fontSize: 14 }}>Logged in as: <strong>{user.name}</strong></span>
      </header>

      <div className="page-container" style={{ maxWidth: 1220 }}>
        <nav className="nav-bar">
          <div>
            <button className="link-btn" onClick={() => onNavigate('dashboard')}>&larr; Return to Dashboard</button>
            <button className="link-btn" onClick={() => onNavigate('timetable')}>Timetable Generator</button>
            <button className="link-btn" onClick={() => onNavigate('guest')}>Guest Faculty</button>
            <button className="link-btn" onClick={() => onNavigate('bookings')}>Auditorium</button>
          </div>
        </nav>

        {error && <p className="error-box">{error}</p>}
        {success && <p className="success-box">{success}</p>}

        <div className="feature-card">
          <h2>Course Credit &amp; Weekly Session Configuration</h2>
          <div className="info-note">
            <strong>Theory Classes / Week:</strong> 1-hr classroom sessions &nbsp;|&nbsp;
            <strong>Lab Classes / Week:</strong> Lab blocks of specified duration &nbsp;|&nbsp;
            <strong>Self-Study Credits:</strong> Recorded in <code>T-L-S</code> legend only (not scheduled).
          </div>

          <form className="grid-4" onSubmit={handleAddCourse}>
            <div>
              <label>Course Code</label>
              <input placeholder="e.g. 26ECAC205" value={courseForm.course_code} onChange={(e) => setCourseForm({ ...courseForm, course_code: e.target.value })} required />
            </div>
            <div>
              <label>Course Name (with Short Code)</label>
              <input placeholder="e.g. Operating Systems (OSPP)" value={courseForm.course_name} onChange={(e) => setCourseForm({ ...courseForm, course_name: e.target.value })} required />
            </div>
            <div>
              <label>Semester Cohort</label>
              <select value={courseForm.semester} onChange={(e) => setCourseForm({ ...courseForm, semester: e.target.value })} required>
                <option value="3rd Sem CS-AI (Div A)">3rd Sem CS-AI (Div A)</option>
                <option value="3rd Sem CS-AI (Div B)">3rd Sem CS-AI (Div B)</option>
                <option value="5th Sem CS-AI (Div A)">5th Sem CS-AI (Div A)</option>
                <option value="5th Sem CS-AI (Div B)">5th Sem CS-AI (Div B)</option>
              </select>
            </div>
            <div>
              <label>Assigned Faculty</label>
              <select value={courseForm.faculty_id} onChange={(e) => setCourseForm({ ...courseForm, faculty_id: e.target.value })} required>
                {facultyList.map((f) => <option key={f.user_id} value={f.user_id}>{f.name}</option>)}
              </select>
            </div>

            <div className="credit-box">
              <label>1. Theory Classes</label>
              <input type="number" min={0} max={6} value={courseForm.theory_sessions} onChange={(e) => setCourseForm({ ...courseForm, theory_sessions: Number(e.target.value) })} required />
            </div>
            <div className="credit-box lab-box">
              <label>2. Lab Classes</label>
              <input type="number" min={0} max={4} value={courseForm.lab_sessions} onChange={(e) => setCourseForm({ ...courseForm, lab_sessions: Number(e.target.value) })} required />
            </div>
            <div className="credit-box ss-box">
              <label>3. Self-Study Credits</label>
              <input type="number" min={0} max={4} value={courseForm.self_study_credits} onChange={(e) => setCourseForm({ ...courseForm, self_study_credits: Number(e.target.value) })} required />
            </div>
            <div className="credit-box lab-box">
              <label>Lab Duration (Hours)</label>
              <input type="number" min={1} max={3} value={courseForm.lab_duration_hours} onChange={(e) => setCourseForm({ ...courseForm, lab_duration_hours: Number(e.target.value) })} required />
            </div>

            <button type="submit" style={{ gridColumn: 'span 4' }}>+ Save Course &amp; Credit Distribution</button>
          </form>

          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Semester</th><th>Code</th><th>Course Title</th><th>Faculty</th>
                  <th>Theory</th><th>Lab</th><th>Self-Study</th><th>Lab Dur.</th><th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {courses.map((c) => {
                  const row = edits[c.course_id] || {};
                  const setField = (k, v) =>
                    setEdits((prev) => ({ ...prev, [c.course_id]: { ...prev[c.course_id], [k]: Number(v) } }));
                  return (
                    <tr key={c.course_id}>
                      <td>{c.semester}</td>
                      <td><strong>{c.course_code}</strong></td>
                      <td>{c.course_name}</td>
                      <td>{c.faculty_name}</td>
                      <td><input className="mini-input" type="number" min={0} max={6} value={row.theory_sessions ?? 3} onChange={(e) => setField('theory_sessions', e.target.value)} /></td>
                      <td><input className="mini-input" type="number" min={0} max={4} value={row.lab_sessions ?? 0} onChange={(e) => setField('lab_sessions', e.target.value)} /></td>
                      <td><input className="mini-input" type="number" min={0} max={4} value={row.self_study_credits ?? 0} onChange={(e) => setField('self_study_credits', e.target.value)} /></td>
                      <td><input className="mini-input" type="number" min={1} max={3} value={row.lab_duration_hours ?? 2} onChange={(e) => setField('lab_duration_hours', e.target.value)} /></td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button className="btn-sm btn-green" onClick={() => handleUpdateCourse(c.course_id)}>Update</button>
                          <button className="btn-sm btn-danger" onClick={() => handleDeleteCourse(c.course_id)}>Delete</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="feature-card">
          <h2>Classroom &amp; Laboratory Inventory</h2>
          <form className="grid-3" onSubmit={handleAddRoom}>
            <div>
              <label>Room / Lab Name</label>
              <input placeholder="e.g. Lab 5 (Lab)" value={roomForm.room_name} onChange={(e) => setRoomForm({ ...roomForm, room_name: e.target.value })} required />
            </div>
            <div>
              <label>Venue Type</label>
              <select value={roomForm.room_type} onChange={(e) => setRoomForm({ ...roomForm, room_type: e.target.value })} required>
                <option value="Classroom">Classroom</option>
                <option value="Lab">Lab</option>
                <option value="Auditorium">Auditorium</option>
              </select>
            </div>
            <div>
              <label>Seating Capacity</label>
              <input type="number" min={10} max={500} value={roomForm.capacity} onChange={(e) => setRoomForm({ ...roomForm, capacity: Number(e.target.value) })} required />
            </div>
            <div style={{ gridColumn: 'span 3' }}>
              <label>Available Facilities</label>
              <input placeholder="e.g. Smart Board, 35 Linux Workstations, Projector" value={roomForm.facilities} onChange={(e) => setRoomForm({ ...roomForm, facilities: e.target.value })} />
            </div>
            <button type="submit" style={{ gridColumn: 'span 3' }}>+ Add Room / Lab</button>
          </form>

          <table className="data-table">
            <thead>
              <tr><th>Room Name</th><th>Type</th><th>Capacity</th><th>Facilities</th><th>Action</th></tr>
            </thead>
            <tbody>
              {rooms.map((r) => (
                <tr key={r.room_id}>
                  <td><strong>{r.room_name}</strong></td>
                  <td>{r.room_type}</td>
                  <td>{r.capacity} Seats</td>
                  <td>{r.facilities}</td>
                  <td><button className="btn-sm btn-danger" onClick={() => handleDeleteRoom(r.room_id)}>Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
