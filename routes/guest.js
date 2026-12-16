const express = require('express');
const router = express.Router();
const db = require('../config/db');
const timeHelper = require('../utils/timeHelper');
const { isValidPersonName, isValidDescriptiveName } = require('../utils/validators');

function ensureAuthenticated(req, res, next) {
    if (!req.session || !req.session.user) {
        return res.redirect('/login.html');
    }
    next();
}

function checkSaturdayCutoff(day, timeslot) {
    if ((day || '').trim() !== 'Saturday') return false;
    if (typeof timeHelper.isHalfDayViolation === 'function') {
        return timeHelper.isHalfDayViolation.length >= 2
            ? timeHelper.isHalfDayViolation('Saturday', timeslot)
            : timeHelper.isHalfDayViolation(timeslot);
    }
    return false;
}

// Notify faculty teaching in the requested cohort & day without altering the master timetable
function notifyCohortFaculty(semester, academic_day, timeslot, speaker_name, topic, room_name) {
    const findFacultySql = `
        SELECT DISTINCT faculty_id
        FROM timetable_entries
        WHERE semester = ? AND academic_day = ? AND faculty_id IS NOT NULL
    `;

    db.query(findFacultySql, [semester, academic_day], (err, rows) => {
        if (err || !rows || rows.length === 0) return;

        const msg = `Guest Lecture Scheduled (${semester}): "${topic}" by ${speaker_name} on ${academic_day} (${timeslot}) in ${room_name}. Master timetable remains unchanged.`;
        rows.forEach((row) => {
            db.query(
                'INSERT INTO notifications (user_id, message, is_read) VALUES (?, ?, 0)',
                [row.faculty_id, msg]
            );
        });
    });
}

// GET /guest
router.get('/', ensureAuthenticated, (req, res) => {
    const currentUser = req.session.user;
    const success = req.query.success || null;
    const error = req.query.error || null;

    const sql = `
        SELECT g.*, u.name AS requested_by_name
        FROM guest_requests g
        LEFT JOIN users u ON g.requested_by_id = u.user_id
        ORDER BY g.request_id DESC
    `;

    db.query(sql, (err, requests) => {
        if (err) {
            console.error('Error loading guest requests:', err);
            return res.status(500).send('Database error loading guest lecture requests.');
        }

        db.query('SELECT room_name FROM rooms ORDER BY room_name ASC', (rErr, rooms) => {
            res.render('guest', {
                user: currentUser,
                requests: requests || [],
                rooms: (!rErr && rooms) ? rooms : [],
                success,
                error
            });
        });
    });
});

// POST /guest/request
router.post('/request', ensureAuthenticated, (req, res) => {
    const currentUser = req.session.user;
    const speaker_name = (req.body.speaker_name || '').trim();
    const organization = (req.body.organization || '').trim();
    const topic = (req.body.topic || '').trim();
    const semester = (req.body.semester || '').trim();
    const academic_day = (req.body.academic_day || '').trim();
    const timeslot = (req.body.timeslot || '').trim();
    const room_name = (req.body.room_name || 'MAIN-AUD').trim();

    if (!speaker_name || !organization || !topic || !semester || !academic_day || !timeslot) {
        return res.redirect('/guest?error=' + encodeURIComponent('All fields are required to submit a guest lecture request.'));
    }

    if (!isValidPersonName(speaker_name)) {
        return res.redirect(
            '/guest?error=' +
            encodeURIComponent('Invalid Guest Speaker Name! Enter alphabetic characters only (numbers are not allowed in speaker names).')
        );
    }

    if (!isValidDescriptiveName(organization)) {
        return res.redirect(
            '/guest?error=' +
            encodeURIComponent('Invalid Organization / Institution Name! Must include letters and cannot be numbers-only.')
        );
    }

    if (!isValidDescriptiveName(topic)) {
        return res.redirect(
            '/guest?error=' +
            encodeURIComponent('Invalid Lecture Topic! Please enter a descriptive topic containing letters.')
        );
    }

    if (checkSaturdayCutoff(academic_day, timeslot)) {
        return res.redirect('/guest?error=' + encodeURIComponent('Saturday Half-Day Policy! Guest lectures cannot be scheduled after 01:30 PM on Saturdays.'));
    }

    const initialStatus = currentUser.role === 'admin' ? 'approved' : 'pending';

    const insertSql = `
        INSERT INTO guest_requests 
            (requested_by_id, speaker_name, organization, topic, semester, academic_day, timeslot, room_name, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    db.query(
        insertSql,
        [currentUser.user_id, speaker_name, organization, topic, semester, academic_day, timeslot, room_name, initialStatus],
        (err) => {
            if (err) {
                console.error('Error submitting guest request:', err);
                return res.redirect('/guest?error=' + encodeURIComponent('Failed to submit guest lecture request.'));
            }

            if (initialStatus === 'approved') {
                notifyCohortFaculty(semester, academic_day, timeslot, speaker_name, topic, room_name);
                return res.redirect('/guest?success=' + encodeURIComponent(`Guest lecture by ${speaker_name} scheduled and cohort faculty notified.`));
            }

            return res.redirect('/guest?success=' + encodeURIComponent(`Guest lecture request for ${speaker_name} submitted for Admin approval.`));
        }
    );
});

// POST /guest/approve/:request_id (Admin only)
router.post('/approve/:request_id', ensureAuthenticated, (req, res) => {
    if (req.session.user.role !== 'admin') {
        return res.status(403).send('Forbidden: Only Admin can approve guest lecture requests.');
    }

    const requestId = req.params.request_id;

    db.query('SELECT * FROM guest_requests WHERE request_id = ?', [requestId], (err, rows) => {
        if (err || !rows || rows.length === 0) {
            return res.redirect('/guest?error=' + encodeURIComponent('Guest lecture request not found.'));
        }

        const reqItem = rows[0];

        db.query("UPDATE guest_requests SET status = 'approved' WHERE request_id = ?", [requestId], (updErr) => {
            if (updErr) {
                console.error('Error approving guest request:', updErr);
                return res.redirect('/guest?error=' + encodeURIComponent('Failed to approve guest lecture request.'));
            }

            notifyCohortFaculty(
                reqItem.semester,
                reqItem.academic_day,
                reqItem.timeslot,
                reqItem.speaker_name,
                reqItem.topic,
                reqItem.room_name
            );

            return res.redirect('/guest?success=' + encodeURIComponent(`Approved guest lecture by ${reqItem.speaker_name} and notified faculty.`));
        });
    });
});

// POST /guest/reject/:request_id (Admin only)
router.post('/reject/:request_id', ensureAuthenticated, (req, res) => {
    if (req.session.user.role !== 'admin') {
        return res.status(403).send('Forbidden: Only Admin can reject guest lecture requests.');
    }

    db.query("UPDATE guest_requests SET status = 'rejected' WHERE request_id = ?", [req.params.request_id], (err) => {
        if (err) {
            console.error('Error rejecting guest request:', err);
            return res.redirect('/guest?error=' + encodeURIComponent('Failed to reject guest lecture request.'));
        }
        return res.redirect('/guest?success=' + encodeURIComponent('Guest lecture request rejected.'));
    });
});

module.exports = router;