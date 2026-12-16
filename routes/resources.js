const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireLogin, requireRole } = require('../middleware/auth');

router.use(requireLogin);
router.use(requireRole('admin'));

// Must contain at least one letter (blocks numbers-only strings like "12345")
const DESCRIPTIVE_NAME_REGEX = /^(?=.*[A-Za-z])[A-Za-z0-9\s.&()\/'-]{2,100}$/;
const COURSE_CODE_REGEX = /^(?=.*[A-Za-z])[A-Za-z0-9_-]{2,25}$/;

function isValidDescriptiveName(val) {
    return typeof val === 'string' && DESCRIPTIVE_NAME_REGEX.test(val.trim());
}

function isValidCourseCode(val) {
    return typeof val === 'string' && COURSE_CODE_REGEX.test(val.trim());
}

// GET: Course (Theory / Lab / Self-Study) & Room Inventory Management
router.get('/', (req, res) => {
    const error = req.query.error || null;
    const success = req.query.success || null;

    db.query('SELECT user_id, name FROM users WHERE role = "faculty" ORDER BY name ASC', (errF, facultyList) => {
        if (errF) {
            console.error('Error fetching faculty:', errF);
            return res.status(500).send('Database error loading faculty list.');
        }

        db.query(
            'SELECT c.*, u.name AS faculty_name FROM courses c LEFT JOIN users u ON c.faculty_id = u.user_id ORDER BY c.semester, c.course_code',
            (errC, courses) => {
                if (errC) {
                    console.error('Error fetching courses:', errC);
                    return res.status(500).send('Database error loading courses.');
                }

                db.query('SELECT * FROM rooms ORDER BY room_type, room_name', (errR, rooms) => {
                    if (errR) {
                        console.error('Error fetching rooms:', errR);
                        return res.status(500).send('Database error loading rooms.');
                    }

                    res.render('resources', {
                        user: req.session.user,
                        facultyList: facultyList || [],
                        courses: courses || [],
                        rooms: rooms || [],
                        error,
                        success
                    });
                });
            }
        );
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

    if (!isValidCourseCode(course_code)) {
        return res.redirect('/resources?error=' + encodeURIComponent('Invalid Course Code! Must contain letters (e.g., 26ECAC205).'));
    }

    if (!isValidDescriptiveName(course_name)) {
        return res.redirect('/resources?error=' + encodeURIComponent('Invalid Course Name! Enter a valid course title containing letters (numbers-only input is not allowed).'));
    }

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
            if (err) {
                console.error('Error adding course:', err);
                return res.redirect('/resources?error=' + encodeURIComponent('Failed to add course: ' + err.message));
            }
            res.redirect('/resources?success=' + encodeURIComponent(`Course "${course_name.trim()}" added successfully.`));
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
        if (err) {
            console.error('Error updating course credits:', err);
            return res.redirect('/resources?error=' + encodeURIComponent('Failed to update course credits.'));
        }
        res.redirect('/resources?success=' + encodeURIComponent('Course credits updated successfully.'));
    });
});

// POST: Delete Course
router.post('/courses/delete/:id', (req, res) => {
    db.query('DELETE FROM courses WHERE course_id = ?', [req.params.id], (err) => {
        if (err) {
            return res.redirect('/resources?error=' + encodeURIComponent('Cannot delete course while timetable entries reference it.'));
        }
        res.redirect('/resources?success=' + encodeURIComponent('Course deleted.'));
    });
});

// POST: Add Classroom or Lab Room
router.post('/rooms', (req, res) => {
    const { room_name, room_type, capacity, facilities } = req.body;

    if (!isValidDescriptiveName(room_name)) {
        return res.redirect('/resources?error=' + encodeURIComponent('Invalid Room / Lab Name! Must contain letters (e.g., Lab 5 (Lab) or LHC 107).'));
    }

    db.query(
        'INSERT INTO rooms (room_name, room_type, capacity, facilities) VALUES (?, ?, ?, ?)',
        [room_name.trim(), room_type, parseInt(capacity, 10) || 60, (facilities || 'Projector, Whiteboard').trim()],
        (err) => {
            if (err) {
                console.error('Error adding room:', err);
                return res.redirect('/resources?error=' + encodeURIComponent('Failed to add room: ' + err.message));
            }
            res.redirect('/resources?success=' + encodeURIComponent(`Room "${room_name.trim()}" added successfully.`));
        }
    );
});

// POST: Delete Room
router.post('/rooms/delete/:id', (req, res) => {
    db.query('DELETE FROM rooms WHERE room_id = ?', [req.params.id], (err) => {
        if (err) {
            return res.redirect('/resources?error=' + encodeURIComponent('Failed to delete room.'));
        }
        res.redirect('/resources?success=' + encodeURIComponent('Room deleted.'));
    });
});

module.exports = router;