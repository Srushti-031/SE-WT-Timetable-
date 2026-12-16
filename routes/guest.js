const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireLogin, requireRole } = require('../middleware/auth');
const { isHalfDayViolation, parseTimeslotRange, rangesOverlap } = require('../utils/timeHelper');

router.use(requireLogin);

// Strict person name (letters, spaces, dots, hyphens, apostrophes only — blocks numbers)
const PERSON_NAME_REGEX = /^[A-Za-z][A-Za-z\s.'-]{1,99}$/;
// Descriptive text (must contain at least one letter — blocks numbers-only strings)
const DESCRIPTIVE_NAME_REGEX = /^(?=.*[A-Za-z])[A-Za-z0-9\s.&()\/'-]{2,100}$/;

function isValidPersonName(val) {
    return typeof val === 'string' && PERSON_NAME_REGEX.test(val.trim());
}

function isValidDescriptiveName(val) {
    return typeof val === 'string' && DESCRIPTIVE_NAME_REGEX.test(val.trim());
}

// GET: Guest Lecture Notification & Request Portal
router.get('/', (req, res) => {
    const sql = `
        SELECT gr.*, u.name AS requested_by_name 
        FROM guest_requests gr
        JOIN users u ON gr.requested_by_id = u.user_id
        ORDER BY gr.request_id DESC
    `;
    db.query(sql, (err, requests) => {
        res.render('guest', {
            user: req.session.user,
            requests: err ? [] : (requests || []),
            error: null,
            success: null
        });
    });
});

// POST: Faculty Submits Guest Lecture Request
router.post('/request', (req, res) => {
    const { speaker_name, organization, topic, semester, academic_day, timeslot, room_name } = req.body;
    const guestRange = parseTimeslotRange(timeslot);

    const renderWithError = (msg) => {
        db.query('SELECT gr.*, u.name AS requested_by_name FROM guest_requests gr JOIN users u ON gr.requested_by_id = u.user_id ORDER BY gr.request_id DESC', (e, requests) => {
            res.render('guest', {
                user: req.session.user,
                requests: requests || [],
                error: msg,
                success: null
            });
        });
    };

    if (!isValidPersonName(speaker_name)) {
        return renderWithError('Invalid Guest Speaker Name! Enter alphabetic characters only (numbers are not allowed in speaker names).');
    }

    if (!isValidDescriptiveName(organization)) {
        return renderWithError('Invalid Organization Name! Must contain letters (numbers-only input is not allowed).');
    }

    if (!isValidDescriptiveName(topic)) {
        return renderWithError('Invalid Session Topic! Must contain descriptive letters (numbers-only input is not allowed).');
    }

    if (isHalfDayViolation(academic_day, guestRange)) {
        return renderWithError('Saturday Half-Day Policy! Guest lectures on Saturday must end at or before 01:30 PM.');
    }

    const sql = `
        INSERT INTO guest_requests (requested_by_id, speaker_name, organization, topic, semester, academic_day, timeslot, room_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `;
    db.query(sql, [req.session.user.user_id, speaker_name.trim(), organization.trim(), topic.trim(), semester, academic_day, timeslot, room_name], () => {
        res.redirect('/guest');
    });
});

// Notify Respective Faculty ONLY (Master Semester Timetable stays unchanged)
function notifyFacultyForGuestSession(req, res, payload, approvedRequestId = null) {
    const { speaker_name, organization, topic, semester, academic_day, timeslot, room_name } = payload;
    const targetSem = semester || '3rd Sem CS-AI (Div A)';
    const guestRange = parseTimeslotRange(timeslot);

    const renderWithError = (msg) => {
        db.query('SELECT gr.*, u.name AS requested_by_name FROM guest_requests gr JOIN users u ON gr.requested_by_id = u.user_id ORDER BY gr.request_id DESC', (e, requests) => {
            res.render('guest', {
                user: req.session.user,
                requests: requests || [],
                error: msg,
                success: null
            });
        });
    };

    if (!isValidPersonName(speaker_name)) {
        return renderWithError('Invalid Guest Speaker Name! Enter alphabetic characters only (numbers are not allowed in speaker names).');
    }

    if (!isValidDescriptiveName(organization)) {
        return renderWithError('Invalid Organization Name! Must contain letters (numbers-only input is not allowed).');
    }

    if (!isValidDescriptiveName(topic)) {
        return renderWithError('Invalid Session Topic! Must contain descriptive letters (numbers-only input is not allowed).');
    }

    if (isHalfDayViolation(academic_day, guestRange)) {
        return renderWithError('Saturday Half-Day Policy! Saturday sessions must end at or before 01:30 PM.');
    }

    const lookupSql = `
        SELECT te.*, u.name AS faculty_name 
        FROM timetable_entries te
        JOIN users u ON te.faculty_id = u.user_id
        WHERE te.academic_day = ?
          AND te.subject_name NOT LIKE '[Guest Lecture]%'
    `;

    db.query(lookupSql, [academic_day], (err, dayEntries) => {
        if (err) return res.redirect('/guest');

        const affectedClasses = (dayEntries || []).filter(entry => {
            const entryRange = parseTimeslotRange(entry.timeslot);
            if (!rangesOverlap(guestRange, entryRange)) return false;

            const cohortMatch = entry.semester === targetSem;
            const roomMatch = entry.room_name === room_name;

            return cohortMatch || roomMatch;
        });

        const notifiedFacultyMap = new Map();
        affectedClasses.forEach(cls => {
            if (!notifiedFacultyMap.has(cls.faculty_id)) {
                notifiedFacultyMap.set(cls.faculty_id, cls);
            }
        });

        if (notifiedFacultyMap.size === 0 && payload.requested_by_id) {
            notifiedFacultyMap.set(payload.requested_by_id, {
                faculty_id: payload.requested_by_id,
                faculty_name: payload.requested_by_name || 'Faculty',
                subject_name: 'Scheduled Guest Session'
            });
        }

        const insertNotifPromises = [];
        const notifiedNames = [];

        notifiedFacultyMap.forEach((cls, facId) => {
            notifiedNames.push(`${cls.faculty_name} (${cls.subject_name})`);
            const msg = `GUEST LECTURE NOTICE: Guest speaker ${speaker_name.trim()} (${organization.trim()}) has taken your ${cls.subject_name} class for ${targetSem} on ${academic_day} (${timeslot}) in ${room_name} on the topic "${topic.trim()}". (The semester timetable remains unchanged.)`;

            insertNotifPromises.push(
                db.promise().query(
                    'INSERT INTO notifications (user_id, message, status, is_read) VALUES (?, ?, "info", 0)',
                    [facId, msg]
                )
            );
        });

        Promise.all(insertNotifPromises).then(() => {
            if (approvedRequestId) {
                db.query("UPDATE guest_requests SET status = 'approved' WHERE request_id = ?", [approvedRequestId]);
            }

            db.query('SELECT gr.*, u.name AS requested_by_name FROM guest_requests gr JOIN users u ON gr.requested_by_id = u.user_id ORDER BY gr.request_id DESC', (e2, requests) => {
                const summary = notifiedNames.length > 0
                    ? `Message sent to respective faculty: ${notifiedNames.join(', ')}. Master semester timetable was NOT altered.`
                    : `Guest lecture logged and notification dispatched. Master semester timetable was NOT altered.`;

                res.render('guest', {
                    user: req.session.user,
                    requests: requests || [],
                    error: null,
                    success: summary
                });
            });
        });
    });
}

// POST: Admin Sends Direct Guest Lecture Notice to Respective Faculty
router.post('/schedule', requireRole('admin'), (req, res) => {
    notifyFacultyForGuestSession(req, res, req.body, null);
});

// POST: Admin Approves Faculty Guest Request & Sends Message to Respective Faculty
router.post('/approve/:id', requireRole('admin'), (req, res) => {
    const sql = `
        SELECT gr.*, u.name AS requested_by_name 
        FROM guest_requests gr 
        JOIN users u ON gr.requested_by_id = u.user_id 
        WHERE gr.request_id = ?
    `;
    db.query(sql, [req.params.id], (err, rows) => {
        if (err || !rows || rows.length === 0) return res.redirect('/guest');
        notifyFacultyForGuestSession(req, res, rows[0], req.params.id);
    });
});

// POST: Admin Rejects Faculty Guest Request
router.post('/reject/:id', requireRole('admin'), (req, res) => {
    db.query("UPDATE guest_requests SET status = 'rejected' WHERE request_id = ?", [req.params.id], () => {
        res.redirect('/guest');
    });
});

module.exports = router;