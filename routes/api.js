const express = require('express');
const router = express.Router();
const db = require('../config/db');
const timetableRoutes = require('./timetable');
const {
    isHalfDayViolation,
    getWindowsForDay,
    parseTimeslotRange,
    rangesOverlap,
    buildTimeslotForDuration,
    suggestAlternativeSlots
} = require('../utils/timeHelper');

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ALL_COHORTS = [
    '3rd Sem CS-AI (Div A)',
    '3rd Sem CS-AI (Div B)',
    '5th Sem CS-AI (Div A)',
    '5th Sem CS-AI (Div B)'
];

function apiRequireLogin(req, res, next) {
    if (req.session && req.session.user) return next();
    return res.status(401).json({ message: 'Not logged in.' });
}

function apiRequireAdmin(req, res, next) {
    if (req.session && req.session.user && req.session.user.role === 'admin') return next();
    return res.status(403).json({ message: 'Forbidden: Admin privileges required.' });
}

function batchesConflict(batchA, batchB) {
    const a = (batchA || 'ALL').toUpperCase();
    const b = (batchB || 'ALL').toUpperCase();
    if (a === 'ALL' || b === 'ALL') return true;
    return a === b;
}

function getBatchesForCohort(cohortLabel) {
    return String(cohortLabel || '').includes('Div B') ? ['B1', 'B2'] : ['A1', 'A2'];
}

function isLabEntry(entry) {
    return (parseInt(entry.duration_hours, 10) || 1) > 1 ||
        String(entry.subject_name || '').toUpperCase().includes('LAB');
}

async function notifyAllAdmins(pDb, message) {
    const [admins] = await pDb.query("SELECT user_id FROM users WHERE role = 'admin'");
    for (const admin of admins || []) {
        await pDb.query(
            'INSERT INTO notifications (user_id, message, status, is_read) VALUES (?, ?, "info", 0)',
            [admin.user_id, message]
        );
    }
}

router.use(apiRequireLogin);

/* ---------------- BOOKINGS ---------------- */
const BOOKINGS_SQL = `
    SELECT ab.*, u.name AS booked_by_name
    FROM auditorium_bookings ab
    JOIN users u ON ab.booked_by_id = u.user_id
    ORDER BY ab.booking_date ASC, ab.timeslot ASC
`;

router.get('/bookings', async (req, res) => {
    try {
        const [bookings] = await db.promise().query(BOOKINGS_SQL);
        res.json({ bookings });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.post('/bookings', async (req, res) => {
    const { room_id, event_name, booking_date, timeslot } = req.body;
    const pDb = db.promise();
    try {
        const [existing] = await pDb.query(
            'SELECT * FROM auditorium_bookings WHERE room_id = ? AND booking_date = ? AND timeslot = ?',
            [room_id, booking_date, timeslot]
        );
        if (existing.length > 0) {
            return res.status(409).json({
                message: `Double-booking blocked! ${room_id} is already reserved on ${booking_date} for${timeslot}.`
            });
        }
        await pDb.query(
            'INSERT INTO auditorium_bookings (room_id, event_name, booking_date, timeslot, booked_by_id) VALUES (?, ?, ?, ?, ?)',
            [room_id, event_name, booking_date, timeslot, req.session.user.user_id]
        );
        const [bookings] = await pDb.query(BOOKINGS_SQL);
        res.json({ message: `Auditorium successfully booked for "${event_name}"!`, bookings });
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                message: `Double-booking blocked! ${room_id} is already reserved on ${booking_date} for${timeslot}.`
            });
        }
        res.status(500).json({ message: err.message });
    }
});

/* ---------------- PREFERENCES ---------------- */
const PREFS_SQL = `
    SELECT fp.pref_id, fp.user_id, fp.course_code, fp.preferred_timeslot, fp.room_type, u.name AS faculty_name
    FROM faculty_preferences fp
    JOIN users u ON fp.user_id = u.user_id
    ORDER BY fp.pref_id DESC
`;

router.get('/preferences', async (req, res) => {
    try {
        const [preferences] = await db.promise().query(PREFS_SQL);
        res.json({ preferences });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.post('/preferences', async (req, res) => {
    const { course_code, preferred_timeslot, room_type } = req.body;
    const pDb = db.promise();
    try {
        await pDb.query(
            'INSERT INTO faculty_preferences (user_id, course_code, preferred_timeslot, room_type) VALUES (?, ?, ?, ?)',
            [req.session.user.user_id, course_code, preferred_timeslot, room_type]
        );
        const [preferences] = await pDb.query(PREFS_SQL);
        res.json({ message: 'Preference saved.', preferences });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.delete('/preferences/:id', async (req, res) => {
    const user = req.session.user;
    let sql = 'DELETE FROM faculty_preferences WHERE pref_id = ?';
    const params = [req.params.id];
    if (user.role !== 'admin') {
        sql += ' AND user_id = ?';
        params.push(user.user_id);
    }
    try {
        await db.promise().query(sql, params);
        res.json({ message: 'Preference deleted.' });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

/* ---------------- GUEST LECTURES ---------------- */
const GUEST_SQL = `
    SELECT gr.*, u.name AS requested_by_name
    FROM guest_requests gr
    JOIN users u ON gr.requested_by_id = u.user_id
    ORDER BY gr.request_id DESC
`;

const GUEST_NOTIF_LOG_SQL_ADMIN = `
    SELECT n.notif_id, n.message, n.status, n.is_read, n.proposed_day, n.proposed_slot, n.created_at,
           u.name AS faculty_name
    FROM notifications n
    JOIN users u ON n.user_id = u.user_id
    WHERE n.message LIKE 'GUEST LECTURE NOTICE:%'
    ORDER BY n.notif_id DESC
    LIMIT 30
`;

const GUEST_NOTIF_LOG_SQL_FACULTY = `
    SELECT n.notif_id, n.message, n.status, n.is_read, n.proposed_day, n.proposed_slot, n.created_at,
           u.name AS faculty_name
    FROM notifications n
    JOIN users u ON n.user_id = u.user_id
    WHERE n.user_id = ? AND n.message LIKE 'GUEST LECTURE NOTICE:%'
    ORDER BY n.notif_id DESC
    LIMIT 30
`;

async function fetchGuestData(user) {
    const pDb = db.promise();
    const [[requests], [notificationLog]] = await Promise.all([
        pDb.query(GUEST_SQL),
        user.role === 'admin'
            ? pDb.query(GUEST_NOTIF_LOG_SQL_ADMIN)
            : pDb.query(GUEST_NOTIF_LOG_SQL_FACULTY, [user.user_id])
    ]);
    return { requests: requests || [], notificationLog: notificationLog || [] };
}

async function notifyFaculty(payload, approvedRequestId = null) {
    const pDb = db.promise();
    const { speaker_name, organization, topic, semester, academic_day, timeslot, room_name } = payload;
    const targetSem = semester || '3rd Sem CS-AI (Div A)';
    const guestRange = parseTimeslotRange(timeslot);

    if (isHalfDayViolation(academic_day, guestRange)) {
        const err = new Error('Saturday Half-Day Policy! Saturday sessions must end at or before 01:30 PM.');
        err.status = 400;
        throw err;
    }

    const [dayEntries] = await pDb.query(
        `SELECT te.*, u.name AS faculty_name
         FROM timetable_entries te
         JOIN users u ON te.faculty_id = u.user_id
         WHERE te.academic_day = ?
           AND te.subject_name NOT LIKE '[Guest Lecture]%'
           AND (te.status = 'published' OR te.status IS NULL)`,
        [academic_day]
    );

    const affected = (dayEntries || []).filter((entry) => {
        if (!rangesOverlap(guestRange, parseTimeslotRange(entry.timeslot))) return false;
        return entry.semester === targetSem || entry.room_name === room_name;
    });

    const notifiedMap = new Map();
    affected.forEach((cls) => {
        if (!notifiedMap.has(cls.faculty_id)) {
            notifiedMap.set(cls.faculty_id, cls);
        }
    });

    const notifiedNames = [];

    if (notifiedMap.size > 0) {
        for (const [facId, cls] of notifiedMap.entries()) {
            notifiedNames.push(`${cls.faculty_name} (${cls.subject_name})`);
            const msg = `GUEST LECTURE NOTICE: Guest faculty ${speaker_name} (${organization}) is taking your${cls.subject_name} class for ${cls.semester} on${academic_day} (${cls.timeslot}) in${room_name} on the topic "${topic}". If you want to reschedule your class, you can reschedule it to a free slot — otherwise, it's okay, we will cancel this class.`;
            await pDb.query(
                'INSERT INTO notifications (user_id, message, entry_id, status, is_read) VALUES (?, ?, ?, "action_required", 0)',
                [facId, msg, cls.entry_id]
            );
        }
    } else if (payload.requested_by_id) {
        notifiedNames.push(`${payload.requested_by_name || 'Faculty'} (No class conflict)`);
        const msg = `GUEST LECTURE NOTICE: Guest faculty ${speaker_name} (${organization}) is scheduled for ${targetSem} on${academic_day} (${timeslot}) in${room_name} on the topic "${topic}". No regular class clashed with this slot.`;
        await pDb.query(
            'INSERT INTO notifications (user_id, message, entry_id, status, is_read) VALUES (?, ?, NULL, "info", 0)',
            [payload.requested_by_id, msg]
        );
    }

    if (approvedRequestId) {
        await pDb.query("UPDATE guest_requests SET status = 'approved' WHERE request_id = ?", [approvedRequestId]);
    }

    return notifiedNames.length > 0
        ? `Reschedule/Cancel prompt sent to affected faculty: ${notifiedNames.join(', ')}.`
        : 'Guest lecture logged — no regular class overlapped this slot.';
}

router.get('/guest', async (req, res) => {
    try {
        res.json(await fetchGuestData(req.session.user));
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.post('/guest/request', async (req, res) => {
    const { speaker_name, organization, topic, semester, academic_day, timeslot, room_name } = req.body;
    if (isHalfDayViolation(academic_day, parseTimeslotRange(timeslot))) {
        return res.status(400).json({
            message: 'Saturday Half-Day Policy! Guest lectures on Saturday must end at or before 01:30 PM.'
        });
    }
    try {
        await db.promise().query(
            `INSERT INTO guest_requests (requested_by_id, speaker_name, organization, topic, semester, academic_day, timeslot, room_name)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [req.session.user.user_id, speaker_name, organization, topic, semester, academic_day, timeslot, room_name]
        );
        res.json({
            message: 'Guest lecture request submitted to Admin.',
            ...(await fetchGuestData(req.session.user))
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.post('/guest/schedule', apiRequireAdmin, async (req, res) => {
    try {
        const { speaker_name, organization, topic, semester, academic_day, timeslot, room_name } = req.body;
        const message = await notifyFaculty(req.body, null);

        // Log Admin-scheduled lecture into guest_requests so the log table updates immediately
        await db.promise().query(
            `INSERT INTO guest_requests (requested_by_id, speaker_name, organization, topic, semester, academic_day, timeslot, room_name, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved')`,
            [
                req.session.user.user_id,
                speaker_name,
                organization,
                topic,
                semester || '3rd Sem CS-AI (Div A)',
                academic_day,
                timeslot,
                room_name
            ]
        );

        res.json({ message, ...(await fetchGuestData(req.session.user)) });
    } catch (err) {
        res.status(err.status || 500).json({ message: err.message });
    }
});

router.post('/guest/approve/:id', apiRequireAdmin, async (req, res) => {
    const pDb = db.promise();
    try {
        const [rows] = await pDb.query(
            `SELECT gr.*, u.name AS requested_by_name
             FROM guest_requests gr
             JOIN users u ON gr.requested_by_id = u.user_id
             WHERE gr.request_id = ?`,
            [req.params.id]
        );
        if (!rows.length) return res.status(404).json({ message: 'Request not found.' });
        const message = await notifyFaculty(rows[0], req.params.id);
        res.json({ message, ...(await fetchGuestData(req.session.user)) });
    } catch (err) {
        res.status(err.status || 500).json({ message: err.message });
    }
});

router.post('/guest/reject/:id', apiRequireAdmin, async (req, res) => {
    try {
        await db.promise().query("UPDATE guest_requests SET status = 'rejected' WHERE request_id = ?", [req.params.id]);
        res.json({ message: 'Request rejected.', ...(await fetchGuestData(req.session.user)) });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

/* ---------------- RESOURCES (ADMIN ONLY) ---------------- */
async function fetchResourcesData() {
    const pDb = db.promise();
    const [[facultyList], [courses], [rooms]] = await Promise.all([
        pDb.query('SELECT user_id, name FROM users WHERE role = "faculty"'),
        pDb.query('SELECT c.*, u.name AS faculty_name FROM courses c JOIN users u ON c.faculty_id = u.user_id ORDER BY c.semester, c.course_code'),
        pDb.query('SELECT * FROM rooms ORDER BY room_type, room_name')
    ]);
    return { facultyList, courses, rooms };
}

router.get('/resources', apiRequireAdmin, async (req, res) => {
    try {
        res.json(await fetchResourcesData());
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.post('/resources/courses', apiRequireAdmin, async (req, res) => {
    const {
        course_code, course_name, semester,
        theory_sessions, lab_sessions, self_study_credits,
        lab_duration_hours, faculty_id
    } = req.body;

    const theoryCount = Math.min(Math.max(parseInt(theory_sessions, 10) || 0, 0), 6);
    const labCount = Math.min(Math.max(parseInt(lab_sessions, 10) || 0, 0), 4);
    const selfStudyCount = Math.min(Math.max(parseInt(self_study_credits, 10) || 0, 0), 4);
    const labDur = Math.min(Math.max(parseInt(lab_duration_hours, 10) || 2, 1), 3);

    const legacyType = labCount > 0 && theoryCount === 0 ? 'Lab' : 'Theory';
    const legacyDuration = labCount > 0 && theoryCount === 0 ? labDur : 1;
    const legacyRoomType = labCount > 0 && theoryCount === 0 ? 'Lab' : 'Classroom';

    try {
        await db.promise().query(
            `INSERT INTO courses (
                course_code, course_name, semester, course_type, duration_hours, sessions_per_week,
                theory_sessions, lab_sessions, self_study_credits, lab_duration_hours,
                faculty_id, required_room_type
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                course_code.trim(), course_name.trim(), semester,
                legacyType, legacyDuration, theoryCount + labCount,
                theoryCount, labCount, selfStudyCount, labDur,
                faculty_id, legacyRoomType
            ]
        );
        res.json({ message: 'Course saved.', ...(await fetchResourcesData()) });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.put('/resources/courses/:id', apiRequireAdmin, async (req, res) => {
    const { theory_sessions, lab_sessions, self_study_credits, lab_duration_hours } = req.body;
    const theoryCount = Math.min(Math.max(parseInt(theory_sessions, 10) || 0, 0), 6);
    const labCount = Math.min(Math.max(parseInt(lab_sessions, 10) || 0, 0), 4);
    const selfStudyCount = Math.min(Math.max(parseInt(self_study_credits, 10) || 0, 0), 4);
    const labDur = Math.min(Math.max(parseInt(lab_duration_hours, 10) || 2, 1), 3);

    try {
        await db.promise().query(
            `UPDATE courses
             SET theory_sessions = ?, lab_sessions = ?, self_study_credits = ?, lab_duration_hours = ?, sessions_per_week = ?
             WHERE course_id = ?`,
            [theoryCount, labCount, selfStudyCount, labDur, theoryCount + labCount, req.params.id]
        );
        res.json({ message: 'Course credits updated.', ...(await fetchResourcesData()) });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.delete('/resources/courses/:id', apiRequireAdmin, async (req, res) => {
    try {
        await db.promise().query('DELETE FROM courses WHERE course_id = ?', [req.params.id]);
        res.json({ message: 'Course deleted.', ...(await fetchResourcesData()) });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.post('/resources/rooms', apiRequireAdmin, async (req, res) => {
    const { room_name, room_type, capacity, facilities } = req.body;
    try {
        await db.promise().query(
            'INSERT INTO rooms (room_name, room_type, capacity, facilities) VALUES (?, ?, ?, ?)',
            [room_name, room_type, parseInt(capacity, 10) || 60, facilities || 'Projector, Whiteboard']
        );
        res.json({ message: 'Room added.', ...(await fetchResourcesData()) });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.delete('/resources/rooms/:id', apiRequireAdmin, async (req, res) => {
    try {
        await db.promise().query('DELETE FROM rooms WHERE room_id = ?', [req.params.id]);
        res.json({ message: 'Room deleted.', ...(await fetchResourcesData()) });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

/* ---------------- TIMETABLE ---------------- */
async function fetchTimetablePayload(user) {
    const pDb = db.promise();

    let sql = `
        SELECT te.*, u.name AS faculty_name
        FROM timetable_entries te
        JOIN users u ON te.faculty_id = u.user_id
        WHERE te.subject_name NOT LIKE '[Guest Lecture]%'
          AND te.room_name != 'MAIN-AUD'
    `;
    const params = [];
    if (user.role === 'faculty') {
        sql += " AND te.faculty_id = ? AND (te.status = 'published' OR te.status IS NULL) ";
        params.push(user.user_id);
    }
    sql += " ORDER BY FIELD(te.academic_day, 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'), te.timeslot, te.batch ";

    const [
        [facultyList],
        [courseList],
        [roomList],
        [assignmentRows],
        [allOccupancy],
        [timetable],
        [notifications],
        [recentDecisions]
    ] = await Promise.all([
        pDb.query('SELECT user_id, name FROM users WHERE role = "faculty"'),
        pDb.query('SELECT c.*, u.name AS faculty_name FROM courses c JOIN users u ON c.faculty_id = u.user_id ORDER BY c.semester, c.course_code'),
        pDb.query('SELECT * FROM rooms WHERE room_type != "Auditorium" ORDER BY room_type, room_name'),
        pDb.query(`
            SELECT faculty_id, GROUP_CONCAT(DISTINCT subject_name SEPARATOR '||') AS assigned_subjects
            FROM timetable_entries
            WHERE subject_name NOT LIKE '[Guest Lecture]%'
            GROUP BY faculty_id
        `),
        pDb.query(`
            SELECT te.academic_day, te.timeslot, te.room_name, te.semester, te.subject_name, te.batch, te.status, u.name AS faculty_name
            FROM timetable_entries te
            JOIN users u ON te.faculty_id = u.user_id
            WHERE te.subject_name NOT LIKE '[Guest Lecture]%'
              AND te.room_name != 'MAIN-AUD'
        `),
        pDb.query(sql, params),
        pDb.query(`
            SELECT n.*,
                   te.subject_name AS entry_subject,
                   te.semester AS entry_semester,
                   te.academic_day AS entry_day,
                   te.timeslot AS entry_timeslot,
                   te.room_name AS entry_room,
                   te.duration_hours AS entry_duration,
                   te.batch AS entry_batch
            FROM notifications n
            LEFT JOIN timetable_entries te ON n.entry_id = te.entry_id
            WHERE n.user_id = ? AND n.is_read = 0
            ORDER BY n.notif_id DESC
            LIMIT 10
        `, [user.user_id]),
        pDb.query(`
            SELECT n.notif_id, n.status, n.proposed_day, n.proposed_slot, n.created_at,
                   te.subject_name AS entry_subject, te.semester AS entry_semester
            FROM notifications n
            LEFT JOIN timetable_entries te ON n.entry_id = te.entry_id
            WHERE n.user_id = ? AND n.status IN ('rescheduled', 'cancelled')
            ORDER BY n.notif_id DESC
            LIMIT 5
        `, [user.user_id])
    ]);

    const facultyAssignments = {};
    (assignmentRows || []).forEach((row) => {
        facultyAssignments[row.faculty_id] = row.assigned_subjects ? row.assigned_subjects.split('||') : [];
    });
    const draftCohorts = [...new Set((timetable || []).filter((t) => t.status === 'draft').map((t) => t.semester))];

    const cohortStatuses = {};
    ALL_COHORTS.forEach((c) => {
        const rows = (allOccupancy || []).filter((e) => e.semester === c);
        if (rows.length === 0) cohortStatuses[c] = 'empty';
        else if (rows.some((e) => e.status === 'published' || !e.status)) cohortStatuses[c] = 'published';
        else cohortStatuses[c] = 'draft';
    });

    return {
        timetable,
        allOccupancy,
        facultyList,
        courseList,
        roomList,
        facultyAssignments,
        notifications,
        recentDecisions,
        draftCohorts,
        cohortStatuses
    };
}

router.get('/timetable', async (req, res) => {
    try {
        res.json(await fetchTimetablePayload(req.session.user));
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// Acknowledge plain info notification
router.post('/timetable/notifications/ack/:id', async (req, res) => {
    try {
        await db.promise().query(
            'UPDATE notifications SET is_read = 1 WHERE notif_id = ? AND user_id = ?',
            [req.params.id, req.session.user.user_id]
        );
        res.json({ message: 'Notification acknowledged.' });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// Get conflict-free reschedule suggestions for an overridden class notification
router.get('/timetable/notifications/:id/free-slots', async (req, res) => {
    const pDb = db.promise();
    try {
        const [rows] = await pDb.query(
            `SELECT n.notif_id, n.entry_id, te.*
             FROM notifications n
             JOIN timetable_entries te ON n.entry_id = te.entry_id
             WHERE n.notif_id = ? AND n.user_id = ?`,
            [req.params.id, req.session.user.user_id]
        );
        if (!rows.length) {
            return res.status(404).json({ message: 'Linked timetable class not found.' });
        }

        const entry = rows[0];
        const dur = Math.min(Math.max(parseInt(entry.duration_hours, 10) || 1, 1), 3);
        const needRoomType = isLabEntry(entry) ? 'Lab' : 'Classroom';

        const [[allEntries], [rooms]] = await Promise.all([
            pDb.query(
                `SELECT * FROM timetable_entries
                 WHERE entry_id != ?
                   AND subject_name NOT LIKE '[Guest Lecture]%'
                   AND room_name != 'MAIN-AUD'`,
                [entry.entry_id]
            ),
            pDb.query(
                'SELECT * FROM rooms WHERE room_type = ? ORDER BY room_name',
                [needRoomType]
            )
        ]);

        const isWtEntry = String(entry.subject_name || '').toUpperCase().includes('WT LAB');
        const freeSlots = [];

        for (const day of DAYS) {
            const dayEntries = (allEntries || []).filter((e) => e.academic_day === day);
            for (const win of getWindowsForDay(day, dur)) {
                if (day === entry.academic_day && win.label === entry.timeslot) continue;

                const facTimeClash = dayEntries.some(
                    (e) => String(e.faculty_id) === String(entry.faculty_id) && rangesOverlap(win, parseTimeslotRange(e.timeslot))
                );
                if (facTimeClash) continue;

                const cohortClash = dayEntries.some((e) => {
                    if (e.semester !== entry.semester || !rangesOverlap(win, parseTimeslotRange(e.timeslot))) return false;
                    const existingIsWt = String(e.subject_name || '').toUpperCase().includes('WT LAB');
                    if (isWtEntry || existingIsWt) return true;
                    return batchesConflict(entry.batch, e.batch);
                });
                if (cohortClash) continue;

                const freeRoom = (rooms || []).find((r) =>
                    !dayEntries.some((e) => e.room_name === r.room_name && rangesOverlap(win, parseTimeslotRange(e.timeslot)))
                );
                if (freeRoom) {
                    freeSlots.push({ day, timeslot: win.label, room_name: freeRoom.room_name });
                }
                if (freeSlots.length >= 12) break;
            }
            if (freeSlots.length >= 12) break;
        }

        res.json({ freeSlots });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// Faculty chooses to RESCHEDULE their displaced class
router.post('/timetable/notifications/:id/reschedule', async (req, res) => {
    const pDb = db.promise();
    const { new_day, new_slot, new_room } = req.body;

    if (!new_day || !new_slot || !new_room) {
        return res.status(400).json({ message: 'Please choose a day, timeslot, and room.' });
    }

    try {
        const [rows] = await pDb.query(
            `SELECT n.notif_id, n.status AS notif_status, te.*
             FROM notifications n
             JOIN timetable_entries te ON n.entry_id = te.entry_id
             WHERE n.notif_id = ? AND n.user_id = ?`,
            [req.params.id, req.session.user.user_id]
        );
        if (!rows.length) {
            return res.status(404).json({ message: 'Notification or linked class not found.' });
        }

        const entry = rows[0];
        if (entry.notif_status !== 'action_required') {
            return res.status(400).json({ message: 'You have already responded to this guest lecture notice.' });
        }

        const dur = Math.min(Math.max(parseInt(entry.duration_hours, 10) || 1, 1), 3);
        const validWindows = getWindowsForDay(new_day, dur);
        const exactWin = validWindows.find((w) => w.label === new_slot);
        const finalTimeslot = exactWin ? exactWin.label : buildTimeslotForDuration(new_slot, dur, new_day);

        if (!finalTimeslot) {
            return res.status(400).json({
                message: `Invalid slot! A ${dur}-hour session cannot start at ${new_slot} on${new_day}.`
            });
        }

        const newRange = parseTimeslotRange(finalTimeslot);
        if (isHalfDayViolation(new_day, newRange)) {
            return res.status(400).json({
                message: 'Saturday Half-Day Policy! Saturday classes must end at or before 01:30 PM.'
            });
        }

        const [allEntries] = await pDb.query(
            `SELECT te.*, u.name AS faculty_name
             FROM timetable_entries te
             JOIN users u ON te.faculty_id = u.user_id
             WHERE te.entry_id != ?
               AND te.subject_name NOT LIKE '[Guest Lecture]%'
               AND te.room_name != 'MAIN-AUD'`,
            [entry.entry_id]
        );

        const dayEntries = (allEntries || []).filter((e) => e.academic_day === new_day);

        const roomClash = dayEntries.find(
            (e) => e.room_name === new_room && rangesOverlap(newRange, parseTimeslotRange(e.timeslot))
        );
        if (roomClash) {
            return res.status(409).json({
                message: `Room Clash! ${new_room} is occupied by${roomClash.semester} (${roomClash.subject_name}) during${roomClash.timeslot}.`
            });
        }

        const facClash = dayEntries.find(
            (e) => String(e.faculty_id) === String(entry.faculty_id) && rangesOverlap(newRange, parseTimeslotRange(e.timeslot))
        );
        if (facClash) {
            return res.status(409).json({
                message: `Faculty Clash! You already have ${facClash.subject_name} (${facClash.semester}) during${facClash.timeslot}.`
            });
        }

        const isWtEntry = String(entry.subject_name || '').toUpperCase().includes('WT LAB');
        const cohortClash = dayEntries.find((e) => {
            if (e.semester !== entry.semester || !rangesOverlap(newRange, parseTimeslotRange(e.timeslot))) return false;
            const existingIsWt = String(e.subject_name || '').toUpperCase().includes('WT LAB');
            if (isWtEntry || existingIsWt) return true;
            return batchesConflict(entry.batch, e.batch);
        });
        if (cohortClash) {
            return res.status(409).json({
                message: `Cohort Clash! ${entry.semester} already has "${cohortClash.subject_name}" during ${cohortClash.timeslot}.`
            });
        }

        await pDb.query(
            'UPDATE timetable_entries SET academic_day = ?, timeslot = ?, room_name = ? WHERE entry_id = ?',
            [new_day, finalTimeslot, new_room, entry.entry_id]
        );

        await pDb.query(
            `UPDATE notifications
             SET proposed_day = ?, proposed_slot = ?, status = 'rescheduled', is_read = 1
             WHERE notif_id = ?`,
            [new_day, finalTimeslot, req.params.id]
        );

        await notifyAllAdmins(
            pDb,
            `FACULTY RESPONSE (RESCHEDULED): ${req.session.user.name} rescheduled${entry.subject_name} (${entry.semester}) from${entry.academic_day} (${entry.timeslot}) to${new_day} (${finalTimeslot}) in${new_room} due to the guest lecture.`
        );

        res.json({
            message: `Class rescheduled to ${new_day} (${finalTimeslot}) in${new_room}! Admin has been notified.`,
            ...(await fetchTimetablePayload(req.session.user))
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// Faculty chooses to CANCEL their displaced class (keeps permanent semester timetable intact)
router.post('/timetable/notifications/:id/cancel', async (req, res) => {
    const pDb = db.promise();
    try {
        const [rows] = await pDb.query(
            `SELECT n.notif_id, n.status AS notif_status,
                    te.subject_name, te.semester, te.academic_day, te.timeslot
             FROM notifications n
             LEFT JOIN timetable_entries te ON n.entry_id = te.entry_id
             WHERE n.notif_id = ? AND n.user_id = ?`,
            [req.params.id, req.session.user.user_id]
        );
        if (!rows.length) {
            return res.status(404).json({ message: 'Notification not found.' });
        }

        const row = rows[0];
        if (row.notif_status !== 'action_required') {
            return res.status(400).json({ message: 'You have already responded to this guest lecture notice.' });
        }

        await pDb.query(
            "UPDATE notifications SET status = 'cancelled', is_read = 1 WHERE notif_id = ?",
            [req.params.id]
        );

        const classDesc = row.subject_name
            ? `${row.subject_name} (${row.semester}) on ${row.academic_day} (${row.timeslot})`
            : 'their overlapping class';

        await notifyAllAdmins(
            pDb,
            `FACULTY RESPONSE (CANCELLED): ${req.session.user.name} chose to cancel${classDesc} for the guest lecture. No reschedule requested.`
        );

        res.json({
            message: 'Okay! Your class has been marked cancelled for this guest lecture session, and Admin has been notified.',
            ...(await fetchTimetablePayload(req.session.user))
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.post('/timetable/generate', apiRequireAdmin, async (req, res) => {
    const targetCohort = req.body.semester || '3rd Sem CS-AI (Div A)';
    try {
        const result = await timetableRoutes.autoGenerateCohortSchedule(targetCohort);
        if (result.count === 0) return res.status(400).json({ message: result.message });
        res.json({ message: result.message, ...(await fetchTimetablePayload(req.session.user)) });
    } catch (err) {
        res.status(500).json({ message: 'Error generating timetable: ' + err.message });
    }
});

router.post('/timetable/generate-both', apiRequireAdmin, async (req, res) => {
    const baseSem = req.body.base_semester || '3rd Sem CS-AI';
    const divA = `${baseSem} (Div A)`; const divB = `${baseSem} (Div B)`;
    try {
        const resA = await timetableRoutes.autoGenerateCohortSchedule(divA);
        const resB = await timetableRoutes.autoGenerateCohortSchedule(divB);
        res.json({
            message: `Generated both ${divA} (${resA.count} sessions) and ${divB} (${resB.count} sessions) with no cross-division room or faculty clashes!`,
            ...(await fetchTimetablePayload(req.session.user))
        });
    } catch (err) {
        res.status(500).json({ message: 'Error generating Div A & Div B: ' + err.message });
    }
});

router.post('/timetable/generate-all', apiRequireAdmin, async (req, res) => {
    try {
        const counts = [];
        for (const c of ALL_COHORTS) {
            const r = await timetableRoutes.autoGenerateCohortSchedule(c);
            counts.push(`${c}:${r.count}`);
        }
        res.json({
            message: `Generated all 3rd & 5th Sem (Div A & B) timetables clash-free! (${counts.join(' | ')})`,
            ...(await fetchTimetablePayload(req.session.user))
        });
    } catch (err) {
        res.status(500).json({ message: 'Error generating all cohorts: ' + err.message });
    }
});

router.post('/timetable/regenerate', apiRequireAdmin, async (req, res) => {
    const targetCohort = req.body.semester || '3rd Sem CS-AI (Div A)';
    try {
        const result = await timetableRoutes.autoGenerateCohortSchedule(targetCohort);
        res.json({
            message: `Regenerated once more! ${result.message}`,
            ...(await fetchTimetablePayload(req.session.user))
        });
    } catch (err) {
        res.status(500).json({ message: 'Error regenerating timetable: ' + err.message });
    }
});

router.post('/timetable/publish', apiRequireAdmin, async (req, res) => {
    const targetCohort = req.body.semester || '3rd Sem CS-AI (Div A)';
    try {
        await db.promise().query(
            "UPDATE timetable_entries SET status = 'published' WHERE status = 'draft' AND semester = ?",
            [targetCohort]
        );
        res.json({
            message: `Timetable for ${targetCohort} is now PUBLISHED for the whole semester!`,
            ...(await fetchTimetablePayload(req.session.user))
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.post('/timetable/publish-all', apiRequireAdmin, async (req, res) => {
    try {
        await db.promise().query("UPDATE timetable_entries SET status = 'published' WHERE status = 'draft'");
        res.json({
            message: 'All generated 3rd & 5th Sem (Div A & B) timetables are now PUBLISHED for faculty!',
            ...(await fetchTimetablePayload(req.session.user))
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.post('/timetable/discard-draft', apiRequireAdmin, async (req, res) => {
    const targetCohort = req.body.semester || '3rd Sem CS-AI (Div A)';
    try {
        await db.promise().query(
            "DELETE FROM timetable_entries WHERE status = 'draft' AND semester = ?",
            [targetCohort]
        );
        res.json({
            message: `Draft timetable for ${targetCohort} discarded.`,
            ...(await fetchTimetablePayload(req.session.user))
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.post('/timetable', apiRequireAdmin, async (req, res) => {
    const { academic_day, timeslot, duration_hours, batch, semester, subject_name, faculty_id, room_name } = req.body;
    const cohort = semester || '3rd Sem CS-AI (Div A)';
    const [b1] = getBatchesForCohort(cohort);
    const dur = Math.min(Math.max(parseInt(duration_hours, 10) || 1, 1), 3);
    const isSeLab = String(subject_name || '').toUpperCase().includes('SE LAB');
    const chosenBatch = (batch || (dur > 1 && !isSeLab ? b1 : 'ALL')).toUpperCase();

    const finalTimeslot = buildTimeslotForDuration(timeslot, dur, academic_day);
    if (!finalTimeslot) {
        return res.status(400).json({
            message: `Invalid Duration Window! A ${dur}-hour session cannot start at ${timeslot} on${academic_day} (crosses Lunch Break on weekdays or exceeds 01:30 PM on Saturday).`
        });
    }

    const newRange = parseTimeslotRange(finalTimeslot);
    if (isHalfDayViolation(academic_day, newRange)) {
        return res.status(400).json({
            message: `Saturday Half-Day Policy! Saturday classes must end at or before 01:30 PM. "${finalTimeslot}" crosses 01:30 PM.`
        });
    }

    try {
        const pDb = db.promise();
        const [allEntries] = await pDb.query(
            `SELECT te.*, u.name AS faculty_name
             FROM timetable_entries te
             JOIN users u ON te.faculty_id = u.user_id
             WHERE te.subject_name NOT LIKE '[Guest Lecture]%' AND te.room_name != 'MAIN-AUD'`
        );

        const dayEntries = (allEntries || []).filter((e) => e.academic_day === academic_day);
        const alternatives = suggestAlternativeSlots(allEntries || [], academic_day, dur, room_name, faculty_id, cohort);
        const altHint = alternatives.length > 0
            ? ` Suggested free ${dur}-hr slot(s) on ${academic_day}:${alternatives.join(', ')}.`
            : ` No other ${dur}-hr slots are free on${academic_day}.`;

        const roomClash = dayEntries.find((e) => e.room_name === room_name && rangesOverlap(newRange, parseTimeslotRange(e.timeslot)));
        if (roomClash) {
            return res.status(409).json({
                message: `Room Clash! ${room_name} is already occupied by${roomClash.semester} — "${roomClash.subject_name}" (${roomClash.batch || 'ALL'}) during ${roomClash.timeslot}.${altHint}`
            });
        }

        const facTimeClash = dayEntries.find((e) => String(e.faculty_id) === String(faculty_id) && rangesOverlap(newRange, parseTimeslotRange(e.timeslot)));
        if (facTimeClash) {
            return res.status(409).json({
                message: `Faculty Clash! ${facTimeClash.faculty_name} is already teaching${facTimeClash.semester} — "${facTimeClash.subject_name}" (${facTimeClash.batch || 'ALL'}) during ${facTimeClash.timeslot}.${altHint}`
            });
        }

        const facSameDayCohort = dayEntries.find((e) => e.semester === cohort && String(e.faculty_id) === String(faculty_id));
        if (facSameDayCohort) {
            return res.status(409).json({
                message: `Faculty Workload Rule! ${facSameDayCohort.faculty_name} is already scheduled on${academic_day} for ${cohort} ("${facSameDayCohort.subject_name}"). Choose a different day.`
            });
        }

        const isWtEntry = String(subject_name || '').toUpperCase().includes('WT LAB');
        const cohortClash = dayEntries.find((e) => {
            if (e.semester !== cohort || !rangesOverlap(newRange, parseTimeslotRange(e.timeslot))) return false;
            const existingIsWt = (e.subject_name || '').toUpperCase().includes('WT LAB');
            if (isWtEntry || existingIsWt) return true;
            return batchesConflict(chosenBatch, e.batch);
        });
        if (cohortClash) {
            return res.status(409).json({
                message: `Batch Schedule Clash! Batch ${chosenBatch} (${cohort}) conflicts with "${cohortClash.subject_name}" (${cohortClash.batch || 'ALL'}) during ${cohortClash.timeslot}.${altHint}`
            });
        }

        await pDb.query(
            `INSERT INTO timetable_entries (academic_day, timeslot, semester, subject_name, faculty_id, room_name, duration_hours, batch, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'published')`,
            [academic_day, finalTimeslot, cohort, subject_name, faculty_id, room_name, dur, chosenBatch]
        );

        res.json({
            message: `Successfully allocated ${subject_name} [Batch:${chosenBatch}, ${dur} hr${dur > 1 ? 's' : ''}] for ${cohort} in${room_name} on ${academic_day} (${finalTimeslot})!`,
            ...(await fetchTimetablePayload(req.session.user))
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.delete('/timetable/:id', apiRequireAdmin, async (req, res) => {
    try {
        await db.promise().query('DELETE FROM timetable_entries WHERE entry_id = ?', [req.params.id]);
        res.json({ message: 'Entry deleted.', ...(await fetchTimetablePayload(req.session.user)) });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

module.exports = router;