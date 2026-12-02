const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireLogin, requireRole } = require('../middleware/auth');

router.use(requireLogin);

// Helper function to render the timetable view with all required datasets
function renderTimetable(req, res, errorMsg = null, successMsg = null) {
    const user = req.session.user;

    let sql = `
        SELECT te.*, u.name AS faculty_name 
        FROM timetable_entries te
        JOIN users u ON te.faculty_id = u.user_id
    `;
    const params = [];

    // Role-based visibility: Faculty members see only their assigned classes
    if (user.role === 'faculty') {
        sql += ' WHERE te.faculty_id = ? ';
        params.push(user.user_id);
    }

    sql += ` ORDER BY FIELD(te.academic_day, 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'), te.timeslot `;

    // 1. Fetch faculty list for admin allocation dropdown
    db.query('SELECT user_id, name FROM users WHERE role = "faculty"', (err, facultyList) => {
        if (err) {
            console.error('Error fetching faculty list:', err);
            return res.status(500).send('Database error fetching faculty.');
        }

        // 2. Fetch existing subject assignments per faculty for the multiple course alert
        const assignmentSql = `
            SELECT faculty_id, GROUP_CONCAT(DISTINCT subject_name SEPARATOR '||') AS assigned_subjects
            FROM timetable_entries
            GROUP BY faculty_id
        `;
        db.query(assignmentSql, (errAssign, assignmentRows) => {
            if (errAssign) {
                console.error('Error fetching assignments:', errAssign);
                return res.status(500).send('Database error fetching assignments.');
            }

            const facultyAssignments = {};
            (assignmentRows || []).forEach(row => {
                facultyAssignments[row.faculty_id] = row.assigned_subjects ? row.assigned_subjects.split('||') : [];
            });

            // 3. Fetch all timetable entries
            db.query(sql, params, (err2, timetable) => {
                if (err2) {
                    console.error('Error fetching timetable entries:', err2);
                    return res.status(500).send('Database error fetching timetable.');
                }

                // 4. Fetch notifications/cancellation alerts for the active user
                const notifSql = 'SELECT * FROM notifications WHERE user_id = ? ORDER BY notif_id DESC LIMIT 5';
                db.query(notifSql, [user.user_id], (notifErr, notifications) => {
                    const userNotifications = notifErr ? [] : (notifications || []);

                    res.render('timetable', {
                        timetable: timetable || [],
                        facultyList: facultyList || [],
                        facultyAssignments,
                        notifications: userNotifications,
                        error: errorMsg,
                        success: successMsg,
                        user
                    });
                });
            });
        });
    });
}

// GET: Display Timetable Page
router.get('/', (req, res) => {
    renderTimetable(req, res);
});

// POST: Accept Reschedule Proposal (Faculty decides to reschedule)
router.post('/reschedule/accept/:id', (req, res) => {
    const notifId = req.params.id;
    const userId = req.session.user.user_id;

    db.query('SELECT * FROM notifications WHERE notif_id = ? AND user_id = ?', [notifId, userId], (err, rows) => {
        if (err || !rows || rows.length === 0) {
            return res.redirect('/timetable');
        }

        const notif = rows[0];

        // Ensure the slot is locked into the timetable
        db.query('UPDATE timetable_entries SET timeslot = ? WHERE entry_id = ?', [notif.proposed_slot, notif.entry_id], (updateErr) => {
            if (updateErr) console.error('Error finalizing slot:', updateErr);

            db.query('UPDATE notifications SET status = "accepted" WHERE notif_id = ?', [notifId], (notifUpdateErr) => {
                if (notifUpdateErr) console.error('Error updating notification status:', notifUpdateErr);
                renderTimetable(req, res, null, `Reschedule confirmed! Your lecture is officially moved to ${notif.proposed_slot}.`);
            });
        });
    });
});

// POST: Decline Reschedule Proposal (Faculty decides NOT to reschedule / cancels class)
router.post('/reschedule/decline/:id', (req, res) => {
    const notifId = req.params.id;
    const userId = req.session.user.user_id;

    db.query('SELECT * FROM notifications WHERE notif_id = ? AND user_id = ?', [notifId, userId], (err, rows) => {
        if (err || !rows || rows.length === 0) {
            return res.redirect('/timetable');
        }

        const notif = rows[0];

        // Remove the displaced timetable entry because the instructor opted not to reschedule
        db.query('DELETE FROM timetable_entries WHERE entry_id = ?', [notif.entry_id], (delErr) => {
            if (delErr) console.error('Error deleting timetable entry on decline:', delErr);

            db.query('UPDATE notifications SET status = "declined" WHERE notif_id = ?', [notifId], (notifUpdateErr) => {
                if (notifUpdateErr) console.error('Error updating notification status:', notifUpdateErr);
                renderTimetable(req, res, null, `Reschedule declined. The displaced lecture session has been removed from the schedule.`);
            });
        });
    });
});

// POST: Allocate New Academic Timetable Slot (Admin Only)
router.post('/', requireRole('admin'), (req, res) => {
    const { academic_day, timeslot, semester, subject_name, faculty_id, room_name } = req.body;
    const sem = semester || '3rd Sem CS-AI';
    const semPattern = sem.includes('3') ? '%3%' : '%5%';

    // Hard Constraint 1: Room Clash
    const roomCheckSql = 'SELECT * FROM timetable_entries WHERE academic_day = ? AND timeslot = ? AND room_name = ?';
    db.query(roomCheckSql, [academic_day, timeslot, room_name], (err, roomClashes) => {
        if (err) return renderTimetable(req, res, 'Database error verifying room clash.');

        if (roomClashes.length > 0) {
            return renderTimetable(
                req,
                res,
                `Room Clash! ${room_name} is already occupied by "${roomClashes[0].subject_name}" (${roomClashes[0].semester}) on ${academic_day} during ${timeslot}.`
            );
        }

        // Hard Constraint 2: Faculty Clash
        const facultyCheckSql = 'SELECT * FROM timetable_entries WHERE academic_day = ? AND timeslot = ? AND faculty_id = ?';
        db.query(facultyCheckSql, [academic_day, timeslot, faculty_id], (err2, facultyClashes) => {
            if (err2) return renderTimetable(req, res, 'Database error verifying faculty clash.');

            if (facultyClashes.length > 0) {
                return renderTimetable(
                    req,
                    res,
                    `Faculty Clash! This faculty is already scheduled for "${facultyClashes[0].subject_name}" (${facultyClashes[0].semester}) on ${academic_day} during ${timeslot}.`
                );
            }

            // Hard Constraint 3: Student Cohort Clash
            const cohortCheckSql = `
                SELECT * FROM timetable_entries 
                WHERE academic_day = ? 
                  AND timeslot = ? 
                  AND (semester = ? OR semester LIKE ?)
            `;
            db.query(cohortCheckSql, [academic_day, timeslot, sem, semPattern], (err3, cohortClashes) => {
                if (err3) return renderTimetable(req, res, 'Database error verifying student schedule clash.');

                if (cohortClashes.length > 0) {
                    return renderTimetable(
                        req,
                        res,
                        `Student Schedule Clash! ${sem} students are already attending "${cohortClashes[0].subject_name}" in ${cohortClashes[0].room_name} on ${academic_day} during ${timeslot}.`
                    );
                }

                // Insert confirmed allocation
                const insertSql = `
                    INSERT INTO timetable_entries (academic_day, timeslot, semester, subject_name, faculty_id, room_name) 
                    VALUES (?, ?, ?, ?, ?, ?)
                `;
                db.query(insertSql, [academic_day, timeslot, sem, subject_name, faculty_id, room_name], (insertErr) => {
                    if (insertErr) return renderTimetable(req, res, 'Failed to allocate timetable slot.');
                    renderTimetable(
                        req,
                        res,
                        null,
                        `Successfully allocated ${subject_name} for ${sem} (${room_name}) on ${academic_day} at ${timeslot}!`
                    );
                });
            });
        });
    });
});

// POST: Delete Timetable Entry (Admin Only)
router.post('/delete/:id', requireRole('admin'), (req, res) => {
    db.query('DELETE FROM timetable_entries WHERE entry_id = ?', [req.params.id], (err) => {
        if (err) console.error('Error deleting timetable entry:', err);
        res.redirect('/timetable');
    });
});

module.exports = router;