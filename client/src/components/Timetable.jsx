import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../api.js';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const COHORT_DEFS = [
  { key: '3rd Sem CS-AI (Div A)', sheetId: 'sheet-3A', roman: 'III', batches: ['A1', 'A2'], divLabel: 'Division: A (LHC 107) — Batches: A1 & A2' },
  { key: '3rd Sem CS-AI (Div B)', sheetId: 'sheet-3B', roman: 'III', batches: ['B1', 'B2'], divLabel: 'Division: B (LHC 201) — Batches: B1 & B2' },
  { key: '5th Sem CS-AI (Div A)', sheetId: 'sheet-5A', roman: 'V', batches: ['A1', 'A2'], divLabel: 'Division: A (CLH 308) — Batches: A1 & A2' },
  { key: '5th Sem CS-AI (Div B)', sheetId: 'sheet-5B', roman: 'V', batches: ['B1', 'B2'], divLabel: 'Division: B (LHC 202) — Batches: B1 & B2' }
];

function getSlotOptionsForDayAndDuration(day, durationHours = 1) {
  const dur = Math.min(Math.max(parseInt(durationHours, 10) || 1, 1), 3);
  if (day === 'Saturday') {
    if (dur === 1) return ['08:00 AM - 09:00 AM', '09:00 AM - 10:00 AM', '10:15 AM - 11:15 AM', '11:15 AM - 12:15 PM', '12:30 PM - 01:30 PM'];
    if (dur === 2) return ['08:00 AM - 10:00 AM', '10:15 AM - 12:15 PM', '11:15 AM - 01:30 PM'];
    return ['09:00 AM - 12:15 PM', '10:15 AM - 01:30 PM'];
  }
  if (dur === 1) return ['08:00 AM - 09:00 AM', '09:00 AM - 10:00 AM', '10:15 AM - 11:15 AM', '11:15 AM - 12:15 PM', '01:30 PM - 02:30 PM', '02:30 PM - 03:30 PM', '03:45 PM - 04:45 PM'];
  if (dur === 2) return ['08:00 AM - 10:00 AM', '10:15 AM - 12:15 PM', '01:30 PM - 03:30 PM'];
  return ['09:00 AM - 12:15 PM', '01:30 PM - 04:45 PM'];
}

function timeToMins(str) {
  const m = str.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const mer = m[3].toUpperCase();
  if (mer === 'PM' && h !== 12) h += 12;
  if (mer === 'AM' && h === 12) h = 0;
  return h * 60 + min;
}

function parseRange(slot) {
  if (!slot || !slot.includes('-')) return null;
  const [s, e] = slot.split('-');
  return { start: timeToMins(s), end: timeToMins(e) };
}

function overlap(a, b) {
  return Boolean(a && b && a.start < b.end && b.start < a.end);
}

function getShortCohortTag(semester = '') {
  const sem = semester.includes('5') ? '5th' : '3rd';
  const div = semester.includes('Div B') ? 'Div B' : 'Div A';
  return `${sem} ${div}`;
}

function formatOfficialCell(entry) {
  const sub = entry.subject_name || '';
  const codeMatch = sub.match(/\(([^)]+)\)/);
  const shortSub = codeMatch ? codeMatch[1].toUpperCase() : sub;
  const cleanFac = (entry.faculty_name || '').replace(/^(Prof\.|Mr\.|Ms\.|Mrs\.|Dr\.)\s*/i, '').trim();
  const initials = cleanFac.split(/\s+/).filter(Boolean).map((p) => p[0].toUpperCase()).join('');
  const roomShort = (entry.room_name || '').split('(')[0].trim();
  const batchTag = entry.batch && entry.batch !== 'ALL' ? entry.batch.toUpperCase() : '';
  const isLab = (entry.duration_hours || 1) > 1 || shortSub.includes('LAB') || batchTag !== '';

  if (isLab) {
    if (batchTag) return `${shortSub}(${initials})${batchTag} ${roomShort}`;
    const bothLabel = String(entry.semester || '').includes('Div B') ? 'B1 & B2' : 'A1 & A2';
    return `${shortSub}(${initials}) (${bothLabel}) ${roomShort}`;
  }
  return `${shortSub}(${initials}) ${roomShort}`;
}

function formatFacultyCell(entry) {
  const sub = entry.subject_name || '';
  const codeMatch = sub.match(/\(([^)]+)\)/);
  const shortSub = codeMatch ? codeMatch[1].toUpperCase() : sub;
  const roomShort = (entry.room_name || '').split('(')[0].trim();
  const cohortTag = getShortCohortTag(entry.semester);
  const batchTag = entry.batch && entry.batch !== 'ALL' ? ` - ${entry.batch.toUpperCase()}` : '';
  return `${shortSub} [${cohortTag}${batchTag}] ${roomShort}`;
}

function getStartColIndex(timeslotStr) {
  if (!timeslotStr) return -1;
  const startPart = timeslotStr.split('-')[0].trim();
  if (startPart.startsWith('08:00')) return 0;
  if (startPart.startsWith('09:00')) return 1;
  if (startPart.startsWith('10:15')) return 3;
  if (startPart.startsWith('11:15')) return 4;
  if (startPart.startsWith('12:30')) return 5;
  if (startPart.startsWith('01:30')) return 6;
  if (startPart.startsWith('02:30')) return 7;
  if (startPart.startsWith('03:45')) return 8;
  return -1;
}

function getColSpan(colIdx, durHours) {
  const d = parseInt(durHours, 10) || 1;
  if (colIdx === 0) return d === 2 ? 2 : d >= 3 ? 4 : 1;
  if (colIdx === 1) return d === 2 ? 3 : d >= 3 ? 4 : 1;
  if (colIdx === 3) return d === 2 ? 2 : d >= 3 ? 3 : 1;
  if (colIdx === 4) return d >= 2 ? 2 : 1;
  if (colIdx === 5) return 1;
  if (colIdx === 6) return d === 2 ? 2 : d >= 3 ? 3 : 1;
  if (colIdx === 7) return d >= 2 ? 2 : 1;
  return 1;
}

function isSameSubject(s1, s2) {
  if (!s1 || !s2) return false;
  const str1 = s1.trim().toLowerCase();
  const str2 = s2.trim().toLowerCase();
  if (str1 === str2) return true;
  const extract = (str) => {
    const m = str.match(/\(([^)]+)\)/);
    return m ? m[1].replace('lab', '').trim().toLowerCase() : str;
  };
  const c1 = extract(str1);
  const c2 = extract(str2);
  return c1 === c2 || str1.includes(c2) || str2.includes(c1);
}

function buildDropdownItems(cohort, courses) {
  let matched = courses.filter((c) => c.semester === cohort);
  if (!matched.length) {
    const baseSem = cohort.includes('3') ? '3rd Sem CS-AI' : '5th Sem CS-AI';
    matched = courses.filter((c) => c.semester?.startsWith(baseSem));
  }
  const isDivB = cohort.includes('Div B');
  const b1 = isDivB ? 'B1' : 'A1';
  const b2 = isDivB ? 'B2' : 'A2';
  const items = [];

  matched.forEach((c) => {
    const rawName = c.course_name || '';
    const match = rawName.match(/\(([^)]+)\)/);
    const shortCode = match ? match[1].toUpperCase() : c.course_code.toUpperCase();
    const baseName = rawName.replace(/\s*\([^)]+\)/, '').trim();

    if ((c.theory_sessions ?? 3) > 0) {
      items.push({
        label: `${baseName} (${shortCode}) — Theory [1 hr, Batch ALL]`,
        value: `${baseName} (${shortCode})`,
        duration: 1,
        batch: 'ALL',
        faculty: c.faculty_name || '',
        roomType: 'Classroom'
      });
    }
    if ((c.lab_sessions ?? 0) > 0) {
      const lDur = c.lab_duration_hours || 2;
      const isSeLab = shortCode === 'SE' || c.course_code.toUpperCase().includes('206');
      items.push({
        label: isSeLab
          ? `${baseName} Lab (${shortCode} LAB) — Lab [${lDur} hrs, Both Batches ${b1} & ${b2}]`
          : `${baseName} Lab (${shortCode} LAB) — Lab [${lDur} hrs, Batch ${b1}/${b2}]`,
        value: `${baseName} Lab (${shortCode} LAB)`,
        duration: lDur,
        batch: isSeLab ? 'ALL' : b1,
        faculty: c.faculty_name || '',
        roomType: 'Lab'
      });
    }
  });
  return items;
}

export default function Timetable({ user, onNavigate, onNotifChange }) {
  const isAdmin = user.role === 'admin';
  const [data, setData] = useState({
    timetable: [],
    allOccupancy: [],
    facultyList: [],
    courseList: [],
    roomList: [],
    facultyAssignments: {},
    notifications: [],
    recentDecisions: [],
    draftCohorts: [],
    cohortStatuses: {}
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [cohort, setCohort] = useState('3rd Sem CS-AI (Div A)');
  const [batchFilters, setBatchFilters] = useState({});
  const [facultySemFilter, setFacultySemFilter] = useState('ALL');
  const [finder, setFinder] = useState({ day: 'Monday', slot: '09:00 AM - 10:00 AM', type: 'ALL' });
  const [modalMsg, setModalMsg] = useState('');

  // Guest lecture Reschedule / Cancel controls
  const [activeReschedId, setActiveReschedId] = useState(null);
  const [freeSlots, setFreeSlots] = useState([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [reschedForm, setReschedForm] = useState({ new_day: 'Monday', new_slot: '', new_room: '' });

  const [manual, setManual] = useState({
    academic_day: '',
    timeslot: '',
    duration_hours: 1,
    batch: 'ALL',
    subject_name: '',
    faculty_id: '',
    room_name: ''
  });

  function applyPayload(res) {
    setData({
      timetable: res.timetable || [],
      allOccupancy: res.allOccupancy || [],
      facultyList: res.facultyList || [],
      courseList: res.courseList || [],
      roomList: res.roomList || [],
      facultyAssignments: res.facultyAssignments || {},
      notifications: res.notifications || [],
      recentDecisions: res.recentDecisions || [],
      draftCohorts: res.draftCohorts || [],
      cohortStatuses: res.cohortStatuses || {}
    });
  }

  async function loadTimetable() {
    try {
      applyPayload(await apiRequest('/api/timetable'));
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadTimetable();
  }, []);

  const dropdownItems = useMemo(() => buildDropdownItems(cohort, data.courseList), [cohort, data.courseList]);
  const isSatManual = manual.academic_day === 'Saturday';
  const baseSem = cohort.includes('3') ? '3rd Sem CS-AI' : '5th Sem CS-AI';
  const [activeB1, activeB2] = cohort.includes('Div B') ? ['B1', 'B2'] : ['A1', 'A2'];

  const freeRoomsInfo = useMemo(() => {
    const qRange = parseRange(finder.slot);
    if (finder.day === 'Saturday' && qRange && qRange.end > 810) {
      return { closed: true, free: [], busy: [] };
    }
    const filtered = data.roomList.filter((r) => finder.type === 'ALL' || r.room_type === finder.type);
    const dayBusy = data.allOccupancy.filter((e) => e.academic_day === finder.day && overlap(qRange, parseRange(e.timeslot)));
    const free = [];
    const busy = [];
    filtered.forEach((room) => {
      const occ = dayBusy.find((e) => e.room_name === room.room_name);
      if (occ) busy.push({ room, occ });
      else free.push(room);
    });
    return { closed: false, free, busy };
  }, [finder, data.roomList, data.allOccupancy]);

  async function postTimetableAction(endpoint, body = {}) {
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest(endpoint, { method: 'POST', body: JSON.stringify(body) });
      applyPayload(res);
      if (res.message) setSuccess(res.message);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleAck(id) {
    try {
      await apiRequest(`/api/timetable/notifications/ack/${id}`, { method: 'POST' });
      await loadTimetable();
      if (onNotifChange) await onNotifChange();
    } catch (err) {
      setError(err.message);
    }
  }

  async function openReschedule(notif) {
    setError('');
    setSuccess('');
    if (activeReschedId === notif.notif_id) {
      setActiveReschedId(null);
      return;
    }
    setActiveReschedId(notif.notif_id);
    setLoadingSlots(true);
    setFreeSlots([]);

    const dur = notif.entry_duration || 1;
    const defaultSlots = getSlotOptionsForDayAndDuration('Monday', dur);
    const isLab = dur > 1 || String(notif.entry_subject || '').toUpperCase().includes('LAB');
    const matchingRooms = data.roomList.filter((r) => r.room_type === (isLab ? 'Lab' : 'Classroom'));
    const fallbackRoom = notif.entry_room || matchingRooms[0]?.room_name || data.roomList[0]?.room_name || '';

    try {
      const res = await apiRequest(`/api/timetable/notifications/${notif.notif_id}/free-slots`);
      const list = res.freeSlots || [];
      setFreeSlots(list);
      if (list.length > 0) {
        setReschedForm({ new_day: list[0].day, new_slot: list[0].timeslot, new_room: list[0].room_name });
      } else {
        setReschedForm({ new_day: 'Monday', new_slot: defaultSlots[0] || '', new_room: fallbackRoom });
      }
    } catch (err) {
      setError(err.message);
      setReschedForm({ new_day: 'Monday', new_slot: defaultSlots[0] || '', new_room: fallbackRoom });
    } finally {
      setLoadingSlots(false);
    }
  }

  async function handleReschedSubmit(e, notifId) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest(`/api/timetable/notifications/${notifId}/reschedule`, {
        method: 'POST',
        body: JSON.stringify(reschedForm)
      });
      applyPayload(res);
      setActiveReschedId(null);
      setSuccess(res.message);
      if (onNotifChange) await onNotifChange();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleCancelClass(notifId) {
    if (!window.confirm('Cancel this class for the guest lecture session? (No reschedule will be made.)')) return;
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest(`/api/timetable/notifications/${notifId}/cancel`, { method: 'POST' });
      applyPayload(res);
      if (activeReschedId === notifId) setActiveReschedId(null);
      setSuccess(res.message);
      if (onNotifChange) await onNotifChange();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteEntry(id) {
    if (!window.confirm('Remove this slot?')) return;
    setError('');
    setSuccess('');
    try {
      applyPayload(await apiRequest(`/api/timetable/${id}`, { method: 'DELETE' }));
    } catch (err) {
      setError(err.message);
    }
  }

  function handleSubjectChange(value) {
    const opt = dropdownItems.find((i) => i.value === value);
    if (!opt) {
      setManual((prev) => ({ ...prev, subject_name: value }));
      return;
    }
    const facMatch = data.facultyList.find((f) => {
      const key = opt.faculty.split(' ')[1]?.toLowerCase() || opt.faculty.toLowerCase();
      return key && f.name.toLowerCase().includes(key);
    });
    const roomMatch = data.roomList.find((r) => r.room_name.toLowerCase().includes(opt.roomType.toLowerCase()));

    setManual((prev) => ({
      ...prev,
      subject_name: opt.value,
      duration_hours: opt.duration,
      batch: opt.batch,
      faculty_id: facMatch ? String(facMatch.user_id) : prev.faculty_id,
      room_name: roomMatch ? roomMatch.room_name : prev.room_name
    }));
  }

  async function submitManualAllocation() {
    setModalMsg('');
    await postTimetableAction('/api/timetable', { ...manual, semester: cohort });
  }

  function handleManualSubmit(e) {
    e.preventDefault();
    const existingSubjects = data.facultyAssignments[manual.faculty_id] || [];
    if (existingSubjects.length > 0 && !existingSubjects.some((s) => isSameSubject(s, manual.subject_name))) {
      const facName = data.facultyList.find((f) => String(f.user_id) === String(manual.faculty_id))?.name || 'Faculty';
      setModalMsg(`Faculty ${facName} is already assigned to ${existingSubjects.join(', ')}. Assign another subject (${manual.subject_name}) for this faculty?`);
      return;
    }
    submitManualAllocation();
  }

  function exportCSV(sheetId, cohortTitle) {
    const sheet = document.getElementById(sheetId);
    if (!sheet) return;
    const rows = [
      ['KLE TECHNOLOGICAL UNIVERSITY - Department of Computer Science and Engineering (AI)'],
      [`Timetable: ${cohortTitle}`, 'Academic Year: 2026-27', 'Doc: FMTM 0208T/1.0'],
      []
    ];
    sheet.querySelectorAll('.kle-matrix-table tr').forEach((tr) => {
      const rowData = [];
      tr.querySelectorAll('th, td').forEach((cell) => {
        const clone = cell.cloneNode(true);
        clone.querySelectorAll('.no-print, .cell-del-btn, .cell-draft-tag').forEach((el) => el.remove());
        const text = clone.innerText.replace(/\s+/g, ' ').trim();
        const span = parseInt(cell.getAttribute('colspan') || '1', 10);
        rowData.push(text);
        for (let i = 1; i < span; i++) rowData.push('');
      });
      rows.push(rowData);
    });
    rows.push([], ['Course & Faculty Details']);
    sheet.querySelectorAll('.kle-legend-table tr').forEach((tr) => {
      rows.push([...tr.querySelectorAll('th, td')].map((c) => c.innerText.replace(/\s+/g, ' ').trim()));
    });

    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `KLE_Tech_${cohortTitle.replace(/[^a-zA-Z0-9]+/g, '_')}_Timetable.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Unified Faculty Timetable Data (3rd Sem Div A & B + 5th Sem Div A & B)
  const facultyEntries = useMemo(() => {
    if (isAdmin) return [];
    return data.timetable.filter((e) => {
      if (facultySemFilter === '3RD') return (e.semester || '').startsWith('3rd');
      if (facultySemFilter === '5TH') return (e.semester || '').startsWith('5th');
      return true;
    });
  }, [isAdmin, data.timetable, facultySemFilter]);

  const facultyCourses = useMemo(() => {
    if (isAdmin) return [];
    return data.courseList.filter((c) => {
      if (String(c.faculty_id) !== String(user.user_id)) return false;
      if (facultySemFilter === '3RD') return (c.semester || '').startsWith('3rd');
      if (facultySemFilter === '5TH') return (c.semester || '').startsWith('5th');
      return true;
    });
  }, [isAdmin, data.courseList, user.user_id, facultySemFilter]);

  const unpublishedForFaculty = useMemo(() => {
    if (isAdmin) return [];
    const myCohorts = [...new Set(
      data.courseList
        .filter((c) => String(c.faculty_id) === String(user.user_id))
        .map((c) => c.semester)
    )];
    return myCohorts.filter((c) => data.cohortStatuses[c] !== 'published');
  }, [isAdmin, data.courseList, data.cohortStatuses, user.user_id]);

  const facultyHoursSummary = useMemo(() => {
    let sem3 = 0;
    let sem5 = 0;
    facultyEntries.forEach((e) => {
      const hrs = parseInt(e.duration_hours, 10) || 1;
      if ((e.semester || '').startsWith('5th')) sem5 += hrs;
      else sem3 += hrs;
    });
    return { sem3, sem5, total: sem3 + sem5 };
  }, [facultyEntries]);

  return (
    <div className="dashboard-body">
      <header className="dashboard-header no-print">
        <h2>KLE TECH | Department of CS &amp; AI Timetable Portal</h2>
        <span style={{ fontSize: 14 }}>Logged in as: <strong>{user.name}</strong> ({user.role})</span>
      </header>

      <div className="page-container" style={{ maxWidth: 1340 }}>
        <nav className="nav-bar no-print">
          <div>
            <button className="link-btn" onClick={() => onNavigate('dashboard')}>&larr; Return to Dashboard</button>
            <button className="link-btn" onClick={() => onNavigate('preferences')}>Preferences</button>
            <button className="link-btn" onClick={() => onNavigate('bookings')}>Auditorium</button>
            <button className="link-btn" onClick={() => onNavigate('guest')}>Guest Faculty</button>
            {isAdmin && <button className="link-btn" onClick={() => onNavigate('resources')}>Courses (T-L-S) &amp; Rooms</button>}
          </div>
          <button type="button" className="btn-print" onClick={() => window.print()}>🖨️ Print Timetable</button>
        </nav>

        {/* GUEST LECTURE NOTIFICATIONS (WITH RESCHEDULE OR CANCEL OPTIONS) */}
        {data.notifications.length > 0 && (
          <div className="no-print" style={{ marginBottom: 16 }}>
            {data.notifications.map((n) => {
              const needsDecision = n.status === 'action_required' && n.entry_id;
              const isOpen = activeReschedId === n.notif_id;
              const dur = n.entry_duration || 1;
              const isLab = dur > 1 || String(n.entry_subject || '').toUpperCase().includes('LAB');
              const matchingRooms = data.roomList.filter((r) => r.room_type === (isLab ? 'Lab' : 'Classroom'));
              const roomOptions = matchingRooms.length > 0 ? matchingRooms : data.roomList;
              const slotOptions = getSlotOptionsForDayAndDuration(reschedForm.new_day, dur);

              return (
                <div
                  key={n.notif_id}
                  style={{
                    background: needsDecision ? '#fffbeb' : '#eff6ff',
                    border: `1px solid ${needsDecision ? '#fcd34d' : '#bfdbfe'}`,
                    borderLeft: `6px solid ${needsDecision ? '#d97706' : '#2563eb'}`,
                    color: needsDecision ? '#78350f' : '#1e3a8a',
                    padding: '14px 16px',
                    borderRadius: 6,
                    marginBottom: 10
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 13.5, lineHeight: 1.5, flex: '1 1 360px' }}>
                      <strong>{needsDecision ? '⚠️ Action Required:' : '🔔 Notice:'}</strong> {n.message}
                    </span>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <small style={{ opacity: 0.8 }}>{new Date(n.created_at).toLocaleDateString()}</small>
                      {needsDecision ? (
                        <>
                          <button type="button" className="btn-sm btn-blue" onClick={() => openReschedule(n)}>
                            {isOpen ? 'Close' : '📅 Reschedule Class'}
                          </button>
                          <button type="button" className="btn-sm btn-danger" onClick={() => handleCancelClass(n.notif_id)}>
                            ✖ Cancel Class
                          </button>
                        </>
                      ) : (
                        <button type="button" className="btn-sm btn-blue" onClick={() => handleAck(n.notif_id)}>
                          ✓ Acknowledge
                        </button>
                      )}
                    </div>
                  </div>

                  {needsDecision && isOpen && (
                    <div
                      style={{
                        marginTop: 12,
                        paddingTop: 12,
                        borderTop: '1px dashed #fbbf24',
                        background: '#ffffff',
                        padding: 14,
                        borderRadius: 6,
                        color: '#1e293b'
                      }}
                    >
                      <div style={{ marginBottom: 10, fontSize: 13 }}>
                        <strong>Reschedule:</strong> {n.entry_subject} ({n.entry_semester}, {dur} hr{dur > 1 ? 's' : ''})
                      </div>

                      {loadingSlots ? (
                        <p style={{ fontSize: 12.5, color: '#64748b' }}>Checking free conflict-free slots...</p>
                      ) : freeSlots.length > 0 && (
                        <div style={{ marginBottom: 12 }}>
                          <div style={{ fontSize: 12, fontWeight: 'bold', color: '#334155', marginBottom: 6 }}>
                            Suggested Free Slots (click to select):
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {freeSlots.map((s, idx) => {
                              const active = reschedForm.new_day === s.day &&
                                reschedForm.new_slot === s.timeslot &&
                                reschedForm.new_room === s.room_name;
                              return (
                                <button
                                  key={`${s.day}-${s.timeslot}-${s.room_name}-${idx}`}
                                  type="button"
                                  className="btn-sm"
                                  style={{
                                    background: active ? '#15803d' : '#ecfdf5',
                                    color: active ? '#fff' : '#065f46',
                                    border: `1px solid ${active ? '#15803d' : '#6ee7b7'}`
                                  }}
                                  onClick={() => setReschedForm({
                                    new_day: s.day,
                                    new_slot: s.timeslot,
                                    new_room: s.room_name
                                  })}
                                >
                                  {s.day} | {s.timeslot} | {s.room_name.split('(')[0].trim()}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <form className="grid-4" style={{ alignItems: 'end' }} onSubmit={(e) => handleReschedSubmit(e, n.notif_id)}>
                        <div>
                          <label>New Day</label>
                          <select
                            value={reschedForm.new_day}
                            onChange={(e) => {
                              const nextDay = e.target.value;
                              const nextOpts = getSlotOptionsForDayAndDuration(nextDay, dur);
                              setReschedForm((prev) => ({
                                ...prev,
                                new_day: nextDay,
                                new_slot: nextOpts.includes(prev.new_slot) ? prev.new_slot : (nextOpts[0] || '')
                              }));
                            }}
                            required
                          >
                            {DAYS.map((d) => (
                              <option key={d} value={d}>{d === 'Saturday' ? 'Saturday (Half Day)' : d}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label>New Timeslot ({dur} hr{dur > 1 ? 's' : ''})</label>
                          <select
                            value={reschedForm.new_slot}
                            onChange={(e) => setReschedForm((prev) => ({ ...prev, new_slot: e.target.value }))}
                            required
                          >
                            <option value="">-- Select Slot --</option>
                            {slotOptions.map((sl) => <option key={sl} value={sl}>{sl}</option>)}
                          </select>
                        </div>

                        <div>
                          <label>Room / Venue</label>
                          <select
                            value={reschedForm.new_room}
                            onChange={(e) => setReschedForm((prev) => ({ ...prev, new_room: e.target.value }))}
                            required
                          >
                            <option value="">-- Select Room --</option>
                            {roomOptions.map((r) => <option key={r.room_id} value={r.room_name}>{r.room_name}</option>)}
                          </select>
                        </div>

                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="submit" className="btn-sm btn-green" style={{ width: '100%' }}>
                            Confirm Reschedule
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Recent Faculty Responses (Rescheduled / Cancelled) */}
        {!isAdmin && data.recentDecisions?.length > 0 && (
          <div className="no-print" style={{ marginBottom: 16, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {data.recentDecisions.map((d) => (
              <span
                key={d.notif_id}
                className={d.status === 'rescheduled' ? 'tls-chip-ok' : 'tls-chip-warn'}
                style={{ fontSize: 12 }}
              >
                {d.status === 'rescheduled'
                  ? `✓ Rescheduled: ${d.entry_subject || 'Class'} (${d.entry_semester || ''}) → ${d.proposed_day} ${d.proposed_slot}`
                  : `✖ Cancelled for Guest Lecture: ${d.entry_subject || 'Class'} (${d.entry_semester || ''})`}
              </span>
            ))}
          </div>
        )}

        {error && <p className="error-box no-print">{error}</p>}
        {success && <p className="success-box no-print">{success}</p>}

        {/* Free Room Finder */}
        <div className="feature-card no-print" style={{ borderLeft: '5px solid #0284c7' }}>
          <h3 style={{ color: '#0369a1' }}>🔍 Find Free Classroom / Lab</h3>
          <div className="grid-3" style={{ marginTop: 10 }}>
            <select value={finder.day} onChange={(e) => setFinder({ ...finder, day: e.target.value })}>
              {DAYS.map((d) => <option key={d} value={d}>{d === 'Saturday' ? 'Saturday (Half Day)' : d}</option>)}
            </select>
            <select value={finder.slot} onChange={(e) => setFinder({ ...finder, slot: e.target.value })}>
              <option value="08:00 AM - 09:00 AM">08:00 AM - 09:00 AM</option>
              <option value="09:00 AM - 10:00 AM">09:00 AM - 10:00 AM</option>
              <option value="10:15 AM - 11:15 AM">10:15 AM - 11:15 AM</option>
              <option value="11:15 AM - 12:15 PM">11:15 AM - 12:15 PM</option>
              <option value="12:30 PM - 01:30 PM">12:30 PM - 01:30 PM (Saturday)</option>
              <option value="01:30 PM - 02:30 PM">01:30 PM - 02:30 PM</option>
              <option value="02:30 PM - 03:30 PM">02:30 PM - 03:30 PM</option>
              <option value="03:45 PM - 04:45 PM">03:45 PM - 04:45 PM</option>
            </select>
            <select value={finder.type} onChange={(e) => setFinder({ ...finder, type: e.target.value })}>
              <option value="ALL">All Venues (Classrooms &amp; Labs)</option>
              <option value="Classroom">Classrooms Only</option>
              <option value="Lab">Laboratories Only</option>
            </select>
          </div>
          <div className="free-rooms-output">
            {freeRoomsInfo.closed ? (
              <strong>Saturday Half-Day Policy: Afternoon slots after 01:30 PM are closed on Saturday.</strong>
            ) : (
              <>
                <div>
                  <strong>Available Venues on {finder.day} ({finder.slot}):</strong><br />
                  {freeRoomsInfo.free.length ? freeRoomsInfo.free.map((r) => (
                    <span className="room-chip-free" key={r.room_id}>✓ {r.room_name} [Cap: {r.capacity}]</span>
                  )) : <em>No free rooms matching filter.</em>}
                </div>
                {freeRoomsInfo.busy.length > 0 && (
                  <div style={{ marginTop: 6 }}>
                    <strong style={{ color: '#7f1d1d' }}>Occupied Venues:</strong><br />
                    {freeRoomsInfo.busy.map(({ room, occ }) => (
                      <span className="room-chip-busy" key={room.room_id}>✗ {room.room_name} ({occ.semester}: {occ.subject_name})</span>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* ================= FACULTY UNIFIED PERSONAL TIMETABLE (ALL 3RD & 5TH SEM) ================= */}
        {!isAdmin && (
          <div className="official-sheet-wrapper" id="sheet-faculty">
            {unpublishedForFaculty.length > 0 && (
              <div className="info-note no-print" style={{ marginTop: 0 }}>
                <strong>Pending Publication:</strong> Admin has not published these assigned cohorts yet:{' '}
                <strong>{unpublishedForFaculty.join(', ')}</strong>. Once published, those classes will appear in this grid.
              </div>
            )}

            <div className="sheet-toolbar no-print">
              <div className="pill-row">
                <span style={{ fontSize: 12, fontWeight: 'bold', color: '#475569' }}>Semester Filter:</span>
                {[
                  { id: 'ALL', label: 'All Classes (3rd & 5th Sem, Div A & B)' },
                  { id: '3RD', label: '3rd Sem Only (Div A & B)' },
                  { id: '5TH', label: '5th Sem Only (Div A & B)' }
                ].map((tab) => (
                  <button
                    type="button"
                    key={tab.id}
                    className={`batch-pill ${facultySemFilter === tab.id ? 'active' : ''}`}
                    onClick={() => setFacultySemFilter(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <button type="button" className="btn-sm btn-green" onClick={() => exportCSV('sheet-faculty', `${user.name}_Faculty_Timetable`)}>
                📥 Download Excel (.csv)
              </button>
            </div>

            <div className="uni-banner">
              <div className="uni-title">KLE TECHNOLOGICAL UNIVERSITY</div>
              <div className="dept-title">Department of Computer Science and Engineering (AI)</div>
            </div>
            <div className="sheet-meta-center">
              Individual Faculty Time Table — Academic Year 2026-27 <span className="doc-code">FMTM 0208T/1.0</span>
            </div>
            <div className="sheet-meta-grid">
              <div>Faculty: {user.name} &nbsp;|&nbsp; Scope: 3rd &amp; 5th Sem (Div A &amp; Div B)</div>
              <div>From: 07-09-2026 to 29-12-2026</div>
            </div>

            <table className="kle-matrix-table">
              <thead>
                <tr>
                  <th className="col-day">DAY/TIME</th>
                  <th>08:00 - 09:00</th>
                  <th>09:00 - 10:00</th>
                  <th className="col-break">10.00 -<br />10.15</th>
                  <th>10:15 -<br />11:15</th>
                  <th>11:15 -<br />12:15</th>
                  <th className="col-lunch">12.30 - 1.30</th>
                  <th>01:30 -<br />02:30</th>
                  <th>02:30 -<br />03:30</th>
                  <th>03:45 -<br />04:45</th>
                </tr>
              </thead>
              <tbody>
                {DAYS.map((dayName) => {
                  const dayEntries = facultyEntries.filter((e) => e.academic_day === dayName);
                  const isSat = dayName === 'Saturday';
                  const maxCols = isSat ? 6 : 9;
                  const cells = [];
                  let c = 0;

                  while (c < maxCols) {
                    const matching = dayEntries.filter((e) => getStartColIndex(e.timeslot) === c);
                    if (matching.length > 0) {
                      const maxDur = Math.max(...matching.map((m) => parseInt(m.duration_hours, 10) || 1));
                      const span = Math.min(getColSpan(c, maxDur), maxCols - c);

                      cells.push(
                        <td colSpan={span} key={`${dayName}-${c}`}>
                          <div className="cell-entry">
                            {matching.map((m, idx) => (
                              <div key={m.entry_id}>
                                {formatFacultyCell(m)}
                                {idx < matching.length - 1 && <span> / </span>}
                              </div>
                            ))}
                          </div>
                        </td>
                      );
                      c += span;
                    } else if (c === 2) {
                      cells.push(<td className="col-break" key={`${dayName}-${c}`} />);
                      c += 1;
                    } else if (c === 5 && !isSat) {
                      cells.push(<td className="col-lunch" key={`${dayName}-${c}`} />);
                      c += 1;
                    } else {
                      cells.push(<td key={`${dayName}-${c}`} />);
                      c += 1;
                    }
                  }

                  if (isSat) {
                    cells.push(<td colSpan={3} className="col-halfday" key="sat-half">HALF DAY (Ends at 1:30 PM)</td>);
                  }

                  return (
                    <tr key={dayName}>
                      <td className="col-day">{dayName}</td>
                      {cells}
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {facultyCourses.length > 0 && (
              <table className="kle-legend-table">
                <thead>
                  <tr>
                    <th>Semester &amp; Division</th>
                    <th>Course Code</th>
                    <th>Course Name</th>
                    <th>T-L-S</th>
                  </tr>
                </thead>
                <tbody>
                  {facultyCourses.map((c) => (
                    <tr key={c.course_id}>
                      <td><strong>{c.semester}</strong></td>
                      <td>{c.course_code}</td>
                      <td>{c.course_name}</td>
                      <td>{`${c.theory_sessions ?? 3}-${c.lab_sessions ?? 0}-${c.self_study_credits ?? 0}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <div className="tls-summary-panel no-print">
              <h4>📊 Weekly Teaching Workload Summary — {user.name}</h4>
              <div className="tls-chips" style={{ marginBottom: 0 }}>
                <span className="fac-load-chip"><strong>3rd Sem (Div A &amp; B):</strong> {facultyHoursSummary.sem3} hrs/wk</span>
                <span className="fac-load-chip"><strong>5th Sem (Div A &amp; B):</strong> {facultyHoursSummary.sem5} hrs/wk</span>
                <span className="tls-chip-ok"><strong>Total Weekly Load:</strong> {facultyHoursSummary.total} hrs/wk</span>
              </div>
            </div>

            <div className="sheet-footer">
              <div>Date: 01-09-2026</div>
              <div>Prepared by: Mr Mallikarjun Akki</div>
              <div style={{ textAlign: 'right' }}>Dr. Narayan D.G.<br />Head - CSE(AI)</div>
            </div>
          </div>
        )}

        {/* ================= ADMIN GENERATOR, MANUAL ALLOCATION & 4 DIVISION SHEETS ================= */}
        {isAdmin && (
          <>
            <div className="feature-card no-print">
              {data.draftCohorts.length > 1 && (
                <div className="draft-review-banner" style={{ borderColor: '#15803d', background: '#dcfce7' }}>
                  <div>
                    <h3 style={{ color: '#14532d' }}>📋 {data.draftCohorts.length} Draft Timetables Ready</h3>
                    <p style={{ color: '#166534' }}>Publish all generated 3rd &amp; 5th Sem timetables so faculty see their complete schedule.</p>
                  </div>
                  <button className="btn-sm btn-green" onClick={() => postTimetableAction('/api/timetable/publish-all')}>
                    ✅ Publish All Drafts
                  </button>
                </div>
              )}

              {data.draftCohorts.map((dCohort) => (
                <div className="draft-review-banner" key={dCohort}>
                  <div>
                    <h3>📋 Generated Timetable Preview: {dCohort}</h3>
                    <p>Review the formatted schedule sheet below before publishing.</p>
                  </div>
                  <div className="draft-actions">
                    <button className="btn-sm btn-green" onClick={() => postTimetableAction('/api/timetable/publish', { semester: dCohort })}>✅ Publish {dCohort}</button>
                    <button className="btn-sm btn-blue" onClick={() => postTimetableAction('/api/timetable/regenerate', { semester: dCohort })}>🔄 Generate Once More</button>
                    <button className="btn-sm btn-slate" onClick={() => postTimetableAction('/api/timetable/discard-draft', { semester: dCohort })}>✖ Discard</button>
                  </div>
                </div>
              ))}

              <div className="semester-switcher-box">
                <div>
                  <h4 style={{ color: '#a7192d', marginBottom: 6 }}>Step 1: Select Semester &amp; Division</h4>
                  <div className="pill-row">
                    {COHORT_DEFS.map((c) => (
                      <button
                        type="button"
                        key={c.key}
                        className={`sem-pill ${cohort === c.key ? 'active' : ''}`}
                        onClick={() => {
                          setCohort(c.key);
                          setManual((prev) => ({ ...prev, subject_name: '', batch: 'ALL' }));
                        }}
                      >
                        {`Sem ${c.roman} — ${c.key.includes('Div B') ? 'Div B (B1, B2)' : 'Div A (A1, A2)'}`}
                      </button>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button type="button" className="btn-sm btn-blue" onClick={() => postTimetableAction('/api/timetable/generate', { semester: cohort })}>
                    ⚡ Auto-Generate Selected Div
                  </button>
                  <button type="button" className="btn-sm btn-teal" onClick={() => postTimetableAction('/api/timetable/generate-both', { base_semester: baseSem })}>
                    ⚡⚡ Auto-Generate Both Div A &amp; B ({cohort.includes('3') ? '3rd Sem' : '5th Sem'})
                  </button>
                  <button type="button" className="btn-sm btn-green" onClick={() => postTimetableAction('/api/timetable/generate-all')}>
                    ⚡⚡⚡ Generate All (3rd &amp; 5th Sem)
                  </button>
                </div>
              </div>

              <form className="grid-4" style={{ marginTop: 14 }} onSubmit={handleManualSubmit}>
                <h3 style={{ gridColumn: 'span 4' }}>Step 2: Manual Slot Allocation for {cohort}</h3>
                <div>
                  <label>Academic Day</label>
                  <select
                    value={manual.academic_day}
                    onChange={(e) => {
                      const day = e.target.value;
                      const sat = day === 'Saturday';
                      const slot = manual.timeslot;
                      const nextSlot = (sat && ['01:30 PM - 02:30 PM', '02:30 PM - 03:30 PM', '03:45 PM - 04:45 PM'].includes(slot))
                        || (!sat && slot === '12:30 PM - 01:30 PM') ? '' : slot;
                      setManual({ ...manual, academic_day: day, timeslot: nextSlot });
                    }}
                    required
                  >
                    <option value="">-- Select Day --</option>
                    {DAYS.map((d) => <option key={d} value={d}>{d === 'Saturday' ? 'Saturday (Half Day: Up to 01:30 PM)' : d}</option>)}
                  </select>
                </div>
                <div>
                  <label>Start Timeslot</label>
                  <select value={manual.timeslot} onChange={(e) => setManual({ ...manual, timeslot: e.target.value })} required>
                    <option value="">-- Select Start Slot --</option>
                    <option value="08:00 AM - 09:00 AM">08:00 AM - 09:00 AM</option>
                    <option value="09:00 AM - 10:00 AM">09:00 AM - 10:00 AM</option>
                    <option value="10:15 AM - 11:15 AM">10:15 AM - 11:15 AM</option>
                    <option value="11:15 AM - 12:15 PM">11:15 AM - 12:15 PM</option>
                    <option value="12:30 PM - 01:30 PM" disabled={!isSatManual}>12:30 PM - 01:30 PM (Saturday Only)</option>
                    <option value="01:30 PM - 02:30 PM" disabled={isSatManual}>01:30 PM - 02:30 PM</option>
                    <option value="02:30 PM - 03:30 PM" disabled={isSatManual}>02:30 PM - 03:30 PM</option>
                    <option value="03:45 PM - 04:45 PM" disabled={isSatManual}>03:45 PM - 04:45 PM</option>
                  </select>
                </div>
                <div>
                  <label>Duration (Hours: 1–3)</label>
                  <input type="number" min={1} max={3} value={manual.duration_hours} onChange={(e) => setManual({ ...manual, duration_hours: Number(e.target.value) })} required />
                </div>
                <div>
                  <label>Target Batch</label>
                  <select value={manual.batch} onChange={(e) => setManual({ ...manual, batch: e.target.value })} required>
                    <option value="ALL">ALL (Both Batches — Theory / SE Lab)</option>
                    <option value={activeB1}>Batch {activeB1} (Lab)</option>
                    <option value={activeB2}>Batch {activeB2} (Lab)</option>
                  </select>
                </div>
                <div style={{ gridColumn: 'span 2' }}>
                  <label>Course / Lab Subject</label>
                  <select value={manual.subject_name} onChange={(e) => handleSubjectChange(e.target.value)} required>
                    <option value="">-- Select Theory or Lab Session --</option>
                    {dropdownItems.map((i) => <option key={i.value} value={i.value}>{i.label}</option>)}
                  </select>
                </div>
                <div>
                  <label>Assigned Faculty</label>
                  <select value={manual.faculty_id} onChange={(e) => setManual({ ...manual, faculty_id: e.target.value })} required>
                    <option value="">-- Select Faculty --</option>
                    {data.facultyList.map((f) => <option key={f.user_id} value={f.user_id}>{f.name}</option>)}
                  </select>
                </div>
                <div>
                  <label>Room / Venue</label>
                  <select value={manual.room_name} onChange={(e) => setManual({ ...manual, room_name: e.target.value })} required>
                    <option value="">-- Select Venue --</option>
                    {data.roomList.map((r) => <option key={r.room_id} value={r.room_name}>{r.room_name}</option>)}
                  </select>
                </div>
                <button type="submit" style={{ gridColumn: 'span 4' }}>Check Clashes &amp; Add to Timetable</button>
              </form>
            </div>

            {COHORT_DEFS.map((semBlock) => {
              const semEntries = data.timetable.filter((t) => t.semester === semBlock.key);
              const semCourses = data.courseList.filter((c) => c.semester === semBlock.key);
              const activeBatch = batchFilters[semBlock.sheetId] || 'ALL';
              const half = Math.ceil(semCourses.length / 2);
              const left = semCourses.slice(0, half);
              const right = semCourses.slice(half);
              const maxRows = Math.max(left.length, right.length);

              const facHoursMap = {};
              semEntries.forEach((e) => {
                const fn = e.faculty_name || 'Faculty';
                facHoursMap[fn] = (facHoursMap[fn] || 0) + (parseInt(e.duration_hours, 10) || 1);
              });

              return (
                <div className="official-sheet-wrapper" id={semBlock.sheetId} key={semBlock.key}>
                  <div className="sheet-toolbar no-print">
                    <div className="pill-row">
                      <span style={{ fontSize: 12, fontWeight: 'bold', color: '#475569' }}>View Filter:</span>
                      {['ALL', semBlock.batches[0], semBlock.batches[1]].map((b) => (
                        <button
                          type="button"
                          key={b}
                          className={`batch-pill ${activeBatch === b ? 'active' : ''}`}
                          onClick={() => setBatchFilters((prev) => ({ ...prev, [semBlock.sheetId]: b }))}
                        >
                          {b === 'ALL' ? `Full Division (${semBlock.batches[0]} + ${semBlock.batches[1]})` : `Batch ${b} Only`}
                        </button>
                      ))}
                    </div>
                    <button type="button" className="btn-sm btn-green" onClick={() => exportCSV(semBlock.sheetId, semBlock.key)}>
                      📥 Download Excel (.csv)
                    </button>
                  </div>

                  <div className="uni-banner">
                    <div className="uni-title">KLE TECHNOLOGICAL UNIVERSITY</div>
                    <div className="dept-title">Department of Computer Science and Engineering (AI)</div>
                  </div>
                  <div className="sheet-meta-center">Time Table for the Academic year 2026-27 <span className="doc-code">FMTM 0208T/1.0</span></div>
                  <div className="sheet-meta-grid">
                    <div>Semester: {semBlock.roman} &nbsp;&nbsp;&nbsp; {semBlock.divLabel}</div>
                    <div>From: 07-09-2026 to 29-12-2026</div>
                  </div>

                  <table className="kle-matrix-table">
                    <thead>
                      <tr>
                        <th className="col-day">DAY/TIME</th>
                        <th>08:00 - 09:00</th>
                        <th>09:00 - 10:00</th>
                        <th className="col-break">10.00 -<br />10.15</th>
                        <th>10:15 -<br />11:15</th>
                        <th>11:15 -<br />12:15</th>
                        <th className="col-lunch">12.30 - 1.30</th>
                        <th>01:30 -<br />02:30</th>
                        <th>02:30 -<br />03:30</th>
                        <th>03:45 -<br />04:45</th>
                      </tr>
                    </thead>
                    <tbody>
                      {DAYS.map((dayName) => {
                        const dayEntries = semEntries.filter((e) => e.academic_day === dayName);
                        const isSat = dayName === 'Saturday';
                        const maxCols = isSat ? 6 : 9;
                        const cells = [];
                        let c = 0;

                        while (c < maxCols) {
                          const matching = dayEntries.filter((e) => getStartColIndex(e.timeslot) === c);
                          if (matching.length > 0) {
                            const maxDur = Math.max(...matching.map((m) => parseInt(m.duration_hours, 10) || 1));
                            const span = Math.min(getColSpan(c, maxDur), maxCols - c);
                            const visible = matching.filter((m) => activeBatch === 'ALL' || (m.batch || 'ALL').toUpperCase() === 'ALL' || (m.batch || '').toUpperCase() === activeBatch);
                            const hidden = matching.filter((m) => !visible.includes(m));

                            cells.push(
                              <td colSpan={span} key={`${dayName}-${c}`}>
                                <div className="cell-entry">
                                  {visible.map((m, idx) => (
                                    <div key={m.entry_id}>
                                      <span>
                                        {formatOfficialCell(m)}
                                        {m.status === 'draft' && <span className="cell-draft-tag">DRAFT</span>}
                                      </span>
                                      <button className="cell-del-btn no-print" onClick={() => handleDeleteEntry(m.entry_id)}>✕</button>
                                      {activeBatch === 'ALL' && idx < visible.length - 1 && <span> / </span>}
                                    </div>
                                  ))}
                                  {activeBatch !== 'ALL' && visible.length === 0 && hidden.length > 0 && (
                                    <span className="batch-free-tag">
                                      FREE ({hidden.map((h) => formatOfficialCell(h)).join(', ')})
                                    </span>
                                  )}
                                </div>
                              </td>
                            );
                            c += span;
                          } else if (c === 2) {
                            cells.push(<td className="col-break" key={`${dayName}-${c}`} />);
                            c += 1;
                          } else if (c === 5 && !isSat) {
                            cells.push(<td className="col-lunch" key={`${dayName}-${c}`} />);
                            c += 1;
                          } else {
                            cells.push(<td key={`${dayName}-${c}`} />);
                            c += 1;
                          }
                        }

                        if (isSat) {
                          cells.push(<td colSpan={3} className="col-halfday" key="sat-half">HALF DAY (Ends at 1:30 PM)</td>);
                        }

                        return (
                          <tr key={dayName}>
                            <td className="col-day">{dayName}</td>
                            {cells}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  {maxRows > 0 && (
                    <table className="kle-legend-table">
                      <thead>
                        <tr>
                          <th>Course</th><th>Code</th><th>T-L-S</th><th>Name of the Faculty</th>
                          <th>Course</th><th>Code</th><th>T-L-S</th><th>Name of the Faculty</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Array.from({ length: maxRows }).map((_, r) => {
                          const lc = left[r];
                          const rc = right[r];
                          return (
                            <tr key={r}>
                              <td>{lc ? lc.course_name.replace(/\s*\([^)]+\)/, '') : ''}</td>
                              <td><strong>{lc ? lc.course_code : ''}</strong></td>
                              <td>{lc ? `${lc.theory_sessions ?? 3}-${lc.lab_sessions ?? 0}-${lc.self_study_credits ?? 0}` : ''}</td>
                              <td>{lc ? lc.faculty_name : ''}</td>
                              <td>{rc ? rc.course_name.replace(/\s*\([^)]+\)/, '') : ''}</td>
                              <td><strong>{rc ? rc.course_code : ''}</strong></td>
                              <td>{rc ? `${rc.theory_sessions ?? 3}-${rc.lab_sessions ?? 0}-${rc.self_study_credits ?? 0}` : ''}</td>
                              <td>{rc ? rc.faculty_name : ''}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}

                  {semCourses.length > 0 && semEntries.length > 0 && (
                    <div className="tls-summary-panel no-print">
                      <h4>📊 T-L-S Credit Fulfillment &amp; Weekly Faculty Workload ({semBlock.key})</h4>
                      <div className="tls-chips">
                        {semCourses.map((c) => {
                          const match = (c.course_name || '').match(/\(([^)]+)\)/);
                          const shortCode = match ? match[1].toUpperCase() : c.course_code.toUpperCase();
                          const actualT = semEntries.filter((e) => (e.duration_hours || 1) === 1 && (e.subject_name || '').toUpperCase().includes(`(${shortCode})`)).length;
                          const actualL = semEntries.filter((e) => (e.duration_hours || 1) > 1 && (e.subject_name || '').toUpperCase().includes(`${shortCode} LAB`) && (e.batch === semBlock.batches[0] || e.batch === 'ALL')).length;
                          const ok = actualT === (c.theory_sessions ?? 3) && actualL === (c.lab_sessions ?? 0);
                          return (
                            <span className={ok ? 'tls-chip-ok' : 'tls-chip-warn'} key={c.course_id}>
                              {ok ? '✓' : '•'} {shortCode}: {actualT}/{c.theory_sessions ?? 3} Theory, {actualL}/{c.lab_sessions ?? 0} Lab (SS: {c.self_study_credits ?? 0})
                            </span>
                          );
                        })}
                      </div>
                      <div className="tls-chips" style={{ marginBottom: 0 }}>
                        <strong>Weekly Contact Hours:</strong>
                        {Object.entries(facHoursMap).map(([fname, hrs]) => (
                          <span className="fac-load-chip" key={fname}><strong>{fname}:</strong> {hrs} hrs/wk</span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="sheet-footer">
                    <div>Date: 01-09-2026</div>
                    <div>Prepared by: Mr Mallikarjun Akki</div>
                    <div style={{ textAlign: 'right' }}>Dr. Narayan D.G.<br />Head - CSE(AI)</div>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>

      {modalMsg && (
        <div className="modal-overlay">
          <div className="modal-card">
            <h3 style={{ color: '#a7192d' }}>Confirm Additional Course Assignment</h3>
            <p style={{ margin: '14px 0 20px', lineHeight: 1.5 }}>{modalMsg}</p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button className="btn-sm btn-slate" onClick={() => setModalMsg('')}>No, Cancel</button>
              <button className="btn-sm btn-green" onClick={submitManualAllocation}>Yes, Assign Subject</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}