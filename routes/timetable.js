const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireLogin, requireRole } = require('../middleware/auth');

router.use(requireLogin);

function renderTimetable(req, res, errorMsg = null, successMsg = null) {
    const user = req.session.user;
    const selectedSem = req.query.sem || 'All';

    let sql = `
        SELECT te.*, u.name AS faculty_name 
        FROM timetable_entries te
        JOIN users u ON te.faculty_id = u.user_id
    `;
    const params = [];
    const conditions = [];

    // Faculty sees only their assigned classes across all semesters
    if (user.role === 'faculty') {
        conditions.push('te.faculty_id = ?');
        params.push(user.user_id);
    } else if (selectedSem !== 'All') {
        conditions.push('te.semester = ?');
        params.push(selectedSem);
    }

    if (conditions.length > 0) {
        sql += ' WHERE ' + conditions.join(' AND ');
    }

    sql += ` ORDER BY FIELD(te.academic_day, 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'), te.timeslot `;

    db.query('SELECT user_id, name FROM users WHERE role = "faculty"', (err, facultyList) => {
        if (err) throw err;

        db.query(sql, params, (err2, timetable) => {
            if (err2) throw err2;
            res.render('timetable', {
                timetable,
                facultyList,
                selectedSem,
                error: errorMsg,
                success: successMsg,
                user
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

    // Check 1: Room Clash (Across all semesters)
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

        // Check 2: Faculty Clash (Across all semesters)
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