const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireLogin, requireRole } = require('../middleware/auth');

router.use(requireLogin);

function renderTimetable(req, res, errorMsg = null, successMsg = null) {
    const user = req.session.user;

    let sql = `
        SELECT te.*, u.name AS faculty_name 
        FROM timetable_entries te
        JOIN users u ON te.faculty_id = u.user_id
    `;
    const params = [];

    // Faculty sees only their assigned classes across both semesters
    if (user.role === 'faculty') {
        sql += ' WHERE te.faculty_id = ? ';
        params.push(user.user_id);
    }

    sql += ` ORDER BY FIELD(te.academic_day, 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'), te.timeslot `;

    // 1. Fetch faculty list for Admin dropdown
    db.query('SELECT user_id, name FROM users WHERE role = "faculty"', (err, facultyList) => {
        if (err) throw err;

        // 2. Fetch existing subject assignments per faculty for the conflict warning
        const assignmentSql = `
            SELECT faculty_id, GROUP_CONCAT(DISTINCT subject_name SEPARATOR '||') AS assigned_subjects
            FROM timetable_entries
            GROUP BY faculty_id
        `;
        db.query(assignmentSql, (errAssign, assignmentRows) => {
            if (errAssign) throw errAssign;

            const facultyAssignments = {};
            (assignmentRows || []).forEach(row => {
                facultyAssignments[row.faculty_id] = row.assigned_subjects ? row.assigned_subjects.split('||') : [];
            });

            // 3. Fetch timetable entries
            db.query(sql, params, (err2, timetable) => {
                if (err2) throw err2;
                res.render('timetable', {
                    timetable,
                    facultyList,
                    facultyAssignments,
                    error: errorMsg,
                    success: successMsg,
                    user
                });
            });
        });
    });
}

// GET Timetable
router.get('/', (req, res) => {
    renderTimetable(req, res);
});

// POST Timetable Slot (Admin only)
router.post('/', requireRole('admin'), (req, res) => {
    const { academic_day, timeslot, semester, subject_name, faculty_id, room_name } = req.body;

    // Hard Constraint 1: Room Clash (Across ALL semesters)
    const roomCheckSql = 'SELECT * FROM timetable_entries WHERE academic_day = ? AND timeslot = ? AND room_name = ?';
    db.query(roomCheckSql, [academic_day, timeslot, room_name], (err, roomClashes) => {
        if (err) throw err;
        if (roomClashes.length > 0) {
            return renderTimetable(
                req,
                res,
                `Room Clash! ${room_name} is already occupied by ${roomClashes[0].subject_name} (${roomClashes[0].semester}) on ${academic_day} during ${timeslot}.`
            );
        }

        // Hard Constraint 2: Faculty Clash (Across ALL semesters)
        const facultyCheckSql = 'SELECT * FROM timetable_entries WHERE academic_day = ? AND timeslot = ? AND faculty_id = ?';
        db.query(facultyCheckSql, [academic_day, timeslot, faculty_id], (err2, facultyClashes) => {
            if (err2) throw err2;
            if (facultyClashes.length > 0) {
                return renderTimetable(
                    req,
                    res,
                    `Faculty Clash! This faculty is already taking ${facultyClashes[0].subject_name} for ${facultyClashes[0].semester} in ${facultyClashes[0].room_name} on ${academic_day} during ${timeslot}.`
                );
            }

            // Insert confirmed allocation
            const insertSql = 'INSERT INTO timetable_entries (academic_day, timeslot, semester, subject_name, faculty_id, room_name) VALUES (?, ?, ?, ?, ?, ?)';
            db.query(insertSql, [academic_day, timeslot, semester || '3rd Sem CS-AI', subject_name, faculty_id, room_name], (insertErr) => {
                if (insertErr) throw insertErr;
                renderTimetable(
                    req,
                    res,
                    null,
                    `Allocated ${subject_name} for ${semester} (${room_name}) on ${academic_day} at ${timeslot}!`
                );
            });
        });
    });
});

// DELETE Slot (Admin only)
router.post('/delete/:id', requireRole('admin'), (req, res) => {
    db.query('DELETE FROM timetable_entries WHERE entry_id = ?', [req.params.id], (err) => {
        if (err) throw err;
        res.redirect('/timetable');
    });
});

module.exports = router;