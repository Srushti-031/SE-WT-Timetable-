const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireLogin, requireRole } = require('../middleware/auth');

router.use(requireLogin);
router.use(requireRole('admin'));

// GET: Course (Theory / Lab / Self-Study) & Room Inventory Management
router.get('/', (req, res) => {
    db.query('SELECT user_id, name FROM users WHERE role = "faculty"', (errF, facultyList) => {
        db.query('SELECT c.*, u.name AS faculty_name FROM courses c JOIN users u ON c.faculty_id = u.user_id ORDER BY c.semester, c.course_code', (errC, courses) => {
            db.query('SELECT * FROM rooms ORDER BY room_type, room_name', (errR, rooms) => {
                res.render('resources', {
                    user: req.session.user,
                    facultyList: facultyList || [],
                    courses: courses || [],
                    rooms: rooms || [],
                    error: null,
                    success: null
                });
            });
        });
    });
});

// POST: Add New Course with Theory, Lab, and Self-Study Inputs
router.post('/courses', (req, res) => {
    const {
        course_code,
        course_name,
        semester,
        theory_sessions,
        lab_sessions,
        self_study_credits,
        lab_duration_hours,
        faculty_id
    } = req.body;

    const theoryCount = Math.min(Math.max(parseInt(theory_sessions, 10) || 0, 0), 6);
    const labCount = Math.min(Math.max(parseInt(lab_sessions, 10) || 0, 0), 4);
    const selfStudyCount = Math.min(Math.max(parseInt(self_study_credits, 10) || 0, 0), 4);
    const labDur = Math.min(Math.max(parseInt(lab_duration_hours, 10) || 2, 1), 3);

    const legacyType = labCount > 0 && theoryCount === 0 ? 'Lab' : 'Theory';
    const legacyDuration = labCount > 0 && theoryCount === 0 ? labDur : 1;
    const legacySessions = theoryCount + labCount;
    const legacyRoomType = labCount > 0 && theoryCount === 0 ? 'Lab' : 'Classroom';

    const sql = `
        INSERT INTO courses (
            course_code, course_name, semester, course_type, duration_hours, sessions_per_week,
            theory_sessions, lab_sessions, self_study_credits, lab_duration_hours,
            faculty_id, required_room_type
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    db.query(
        sql,
        [
            course_code.trim(),
            course_name.trim(),
            semester,
            legacyType,
            legacyDuration,
            legacySessions,
            theoryCount,
            labCount,
            selfStudyCount,
            labDur,
            faculty_id,
            legacyRoomType
        ],
        (err) => {
            if (err) console.error('Error adding course:', err);
            res.redirect('/resources');
        }
    );
});

// POST: Update Theory, Lab, Self-Study & Lab Duration for an Existing Course
router.post('/courses/update/:id', (req, res) => {
    const courseId = req.params.id;
    const { theory_sessions, lab_sessions, self_study_credits, lab_duration_hours } = req.body;

    const theoryCount = Math.min(Math.max(parseInt(theory_sessions, 10) || 0, 0), 6);
    const labCount = Math.min(Math.max(parseInt(lab_sessions, 10) || 0, 0), 4);
    const selfStudyCount = Math.min(Math.max(parseInt(self_study_credits, 10) || 0, 0), 4);
    const labDur = Math.min(Math.max(parseInt(lab_duration_hours, 10) || 2, 1), 3);

    const sql = `
        UPDATE courses 
        SET theory_sessions = ?, lab_sessions = ?, self_study_credits = ?, lab_duration_hours = ?, sessions_per_week = ?
        WHERE course_id = ?
    `;
    db.query(sql, [theoryCount, labCount, selfStudyCount, labDur, theoryCount + labCount, courseId], (err) => {
        if (err) console.error('Error updating course credits:', err);
        res.redirect('/resources');
    });
});

// POST: Delete Course
router.post('/courses/delete/:id', (req, res) => {
    db.query('DELETE FROM courses WHERE course_id = ?', [req.params.id], () => {
        res.redirect('/resources');
    });
});

// POST: Add Classroom or Lab Room
router.post('/rooms', (req, res) => {
    const { room_name, room_type, capacity, facilities } = req.body;
    db.query(
        'INSERT INTO rooms (room_name, room_type, capacity, facilities) VALUES (?, ?, ?, ?)',
        [room_name, room_type, parseInt(capacity, 10) || 60, facilities || 'Projector, Whiteboard'],
        (err) => {
            if (err) console.error('Error adding room:', err);
            res.redirect('/resources');
        }
    );
});

// POST: Delete Room
router.post('/rooms/delete/:id', (req, res) => {
    db.query('DELETE FROM rooms WHERE room_id = ?', [req.params.id], () => {
        res.redirect('/resources');
    });
});

module.exports = router;