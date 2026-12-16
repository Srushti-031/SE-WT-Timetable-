const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const db = require('../config/db');
const {
    isValidPersonName,
    isValidDescriptiveName,
    isValidCourseCode,
    isValidEmail
} = require('../utils/validators');

function ensureAdmin(req, res, next) {
    if (!req.session || !req.session.user) {
        return res.redirect('/login.html');
    }
    if (req.session.user.role !== 'admin') {
        return res.status(403).send('Forbidden: Requires "admin" privileges.');
    }
    next();
}

function clampInt(val, min, max, fallback = 0) {
    const parsed = parseInt(val, 10);
    if (Number.isNaN(parsed)) return fallback;
    return Math.min(Math.max(parsed, min), max);
}

// GET /resources — Render Courses, Faculty & Room Inventory portal
router.get('/', ensureAdmin, (req, res) => {
    const success = req.query.success || null;
    const error = req.query.error || null;

    const coursesSql = `
        SELECT c.*, u.name AS faculty_name
        FROM courses c
        LEFT JOIN users u ON c.faculty_id = u.user_id
        ORDER BY c.semester ASC, c.course_code ASC
    `;

    db.query(coursesSql, (cErr, courses) => {
        if (cErr) {
            console.error('Error loading courses:', cErr);
            return res.status(500).send('Database error loading courses.');
        }

        db.query("SELECT user_id, name, email FROM users WHERE role = 'faculty' ORDER BY name ASC", (fErr, faculty) => {
            if (fErr) {
                console.error('Error loading faculty:', fErr);
                return res.status(500).send('Database error loading faculty.');
            }

            db.query('SELECT * FROM rooms ORDER BY room_type ASC, room_name ASC', (rErr, rooms) => {
                if (rErr) {
                    console.error('Error loading rooms:', rErr);
                    return res.status(500).send('Database error loading rooms.');
                }

                res.render('resources', {
                    user: req.session.user,
                    courses: courses || [],
                    faculty: faculty || [],
                    rooms: rooms || [],
                    success,
                    error
                });
            });
        });
    });
});

// POST /resources/courses — Add new course
router.post('/courses', ensureAdmin, (req, res) => {
    const course_code = (req.body.course_code || '').trim().toUpperCase();
    const course_name = (req.body.course_name || '').trim();
    const semester = (req.body.semester || '').trim();
    const faculty_id = req.body.faculty_id ? parseInt(req.body.faculty_id, 10) : null;

    const theory_sessions = clampInt(req.body.theory_sessions, 0, 6, 3);
    const lab_sessions = clampInt(req.body.lab_sessions, 0, 4, 0);
    const self_study_credits = clampInt(req.body.self_study_credits, 0, 4, 0);
    const lab_duration_hours = clampInt(req.body.lab_duration_hours, 1, 3, 2);

    if (!isValidCourseCode(course_code)) {
        return res.redirect('/resources?error=' + encodeURIComponent('Invalid Course Code! Use an alphanumeric code like 26ECAC206.'));
    }

    if (!isValidDescriptiveName(course_name)) {
        return res.redirect('/resources?error=' + encodeURIComponent('Invalid Course Name! Course name must contain letters (numbers-only input is not allowed).'));
    }

    if (!semester) {
        return res.redirect('/resources?error=' + encodeURIComponent('Please select a target Semester & Division.'));
    }

    const insertSql = `
        INSERT INTO courses 
            (course_code, course_name, semester, theory_sessions, lab_sessions, self_study_credits, lab_duration_hours, faculty_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `;

    db.query(
        insertSql,
        [course_code, course_name, semester, theory_sessions, lab_sessions, self_study_credits, lab_duration_hours, faculty_id],
        (err) => {
            if (err) {
                console.error('Error adding course:', err);
                const msg = err.code === 'ER_DUP_ENTRY'
                    ? `Course "${course_code}" already exists for ${semester}.`
                    : 'Failed to add course. Please verify the selected faculty and fields.';
                return res.redirect('/resources?error=' + encodeURIComponent(msg));
            }
            return res.redirect('/resources?success=' + encodeURIComponent(`Course ${course_code} — "${course_name}" added successfully.`));
        }
    );
});

// POST /resources/courses/update/:course_id — Update existing course
router.post('/courses/update/:course_id', ensureAdmin, (req, res) => {
    const courseId = req.params.course_id;
    const course_name = (req.body.course_name || '').trim();
    const faculty_id = req.body.faculty_id ? parseInt(req.body.faculty_id, 10) : null;
    const theory_sessions = clampInt(req.body.theory_sessions, 0, 6, 3);
    const lab_sessions = clampInt(req.body.lab_sessions, 0, 4, 0);
    const self_study_credits = clampInt(req.body.self_study_credits, 0, 4, 0);
    const lab_duration_hours = clampInt(req.body.lab_duration_hours, 1, 3, 2);

    if (!isValidDescriptiveName(course_name)) {
        return res.redirect('/resources?error=' + encodeURIComponent('Invalid Course Name! Course name must contain letters (numbers-only input is not allowed).'));
    }

    const updateSql = `
        UPDATE courses
        SET course_name = ?, theory_sessions = ?, lab_sessions = ?, self_study_credits = ?, lab_duration_hours = ?, faculty_id = ?
        WHERE course_id = ?
    `;

    db.query(
        updateSql,
        [course_name, theory_sessions, lab_sessions, self_study_credits, lab_duration_hours, faculty_id, courseId],
        (err) => {
            if (err) {
                console.error('Error updating course:', err);
                return res.redirect('/resources?error=' + encodeURIComponent('Failed to update course details.'));
            }
            return res.redirect('/resources?success=' + encodeURIComponent('Course updated successfully.'));
        }
    );
});

// POST /resources/courses/delete/:course_id
router.post('/courses/delete/:course_id', ensureAdmin, (req, res) => {
    db.query('DELETE FROM courses WHERE course_id = ?', [req.params.course_id], (err) => {
        if (err) {
            console.error('Error deleting course:', err);
            return res.redirect('/resources?error=' + encodeURIComponent('Cannot delete course while timetable entries reference it.'));
        }
        return res.redirect('/resources?success=' + encodeURIComponent('Course removed from catalog.'));
    });
});

// POST /resources/faculty — Add new faculty account (strict alphabetic person name check)
router.post('/faculty', ensureAdmin, async (req, res) => {
    const name = (req.body.name || req.body.faculty_name || '').trim();
    const email = (req.body.email || '').trim().toLowerCase();
    const rawPassword = (req.body.password || 'faculty123').trim();

    if (!isValidPersonName(name)) {
        return res.redirect(
            '/resources?error=' +
            encodeURIComponent('Invalid Faculty Name! Use letters, spaces, and dots only (numbers are not allowed in person names).')
        );
    }

    if (!isValidEmail(email)) {
        return res.redirect('/resources?error=' + encodeURIComponent('Invalid Faculty Email ID! Enter a valid institutional email address.'));
    }

    try {
        const hashedPassword = await bcrypt.hash(rawPassword, 10);
        db.query(
            "INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, 'faculty')",
            [name, email, hashedPassword],
            (err) => {
                if (err) {
                    console.error('Error adding faculty:', err);
                    const msg = err.code === 'ER_DUP_ENTRY'
                        ? `A user with email "${email}" already exists.`
                        : 'Failed to add faculty member.';
                    return res.redirect('/resources?error=' + encodeURIComponent(msg));
                }
                return res.redirect('/resources?success=' + encodeURIComponent(`Faculty member "${name}" added successfully.`));
            }
        );
    } catch (hashErr) {
        console.error('Password hashing error:', hashErr);
        return res.redirect('/resources?error=' + encodeURIComponent('Server error while creating faculty account.'));
    }
});

// POST /resources/rooms — Add classroom or laboratory
router.post('/rooms', ensureAdmin, (req, res) => {
    const room_name = (req.body.room_name || '').trim();
    const room_type = (req.body.room_type || 'Classroom').trim();
    const capacity = clampInt(req.body.capacity, 5, 1000, 60);
    const facilities = (req.body.facilities || 'Projector, Whiteboard').trim();

    const allowedTypes = ['Classroom', 'Lab', 'Auditorium'];

    if (!isValidDescriptiveName(room_name)) {
        return res.redirect(
            '/resources?error=' +
            encodeURIComponent('Invalid Room Name! Room name must include letters (e.g., LHC 107 or Lab 6) and cannot be numbers-only.')
        );
    }

    if (!allowedTypes.includes(room_type)) {
        return res.redirect('/resources?error=' + encodeURIComponent('Invalid Room Type selected.'));
    }

    const insertRoomSql = `
        INSERT INTO rooms (room_name, room_type, capacity, facilities)
        VALUES (?, ?, ?, ?)
    `;

    db.query(insertRoomSql, [room_name, room_type, capacity, facilities], (err) => {
        if (err) {
            console.error('Error adding room:', err);
            const msg = err.code === 'ER_DUP_ENTRY'
                ? `Room "${room_name}" already exists in inventory.`
                : 'Failed to add classroom/lab.';
            return res.redirect('/resources?error=' + encodeURIComponent(msg));
        }
        return res.redirect('/resources?success=' + encodeURIComponent(`Room "${room_name}" (${room_type}) added.`));
    });
});

// POST /resources/rooms/delete/:room_id
router.post('/rooms/delete/:room_id', ensureAdmin, (req, res) => {
    db.query('DELETE FROM rooms WHERE room_id = ?', [req.params.room_id], (err) => {
        if (err) {
            console.error('Error deleting room:', err);
            return res.redirect('/resources?error=' + encodeURIComponent('Failed to delete room.'));
        }
        return res.redirect('/resources?success=' + encodeURIComponent('Room deleted from inventory.'));
    });
});

module.exports = router;