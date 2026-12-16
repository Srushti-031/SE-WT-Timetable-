const express = require('express');
const router = express.Router();
const db = require('../config/db');

let bcrypt;
try {
    bcrypt = require('bcrypt');
} catch (e) {
    bcrypt = require('bcryptjs');
}

// Built-in input validators (blocks numbers-only names)
const PERSON_NAME_REGEX = /^[A-Za-z][A-Za-z\s.'-]{1,99}$/;
const DESCRIPTIVE_NAME_REGEX = /^(?=.*[A-Za-z])[A-Za-z0-9\s.&()\/'-]{2,100}$/;
const COURSE_CODE_REGEX = /^(?=.*[A-Za-z])[A-Za-z0-9_-]{2,25}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidPersonName(val) {
    return typeof val === 'string' && PERSON_NAME_REGEX.test(val.trim());
}

function isValidDescriptiveName(val) {
    return typeof val === 'string' && DESCRIPTIVE_NAME_REGEX.test(val.trim());
}

function isValidCourseCode(val) {
    return typeof val === 'string' && COURSE_CODE_REGEX.test(val.trim());
}

function isValidEmail(val) {
    return typeof val === 'string' && EMAIL_REGEX.test(val.trim());
}

function clampInt(val, min, max, fallback = 0) {
    const parsed = parseInt(val, 10);
    if (Number.isNaN(parsed)) return fallback;
    return Math.min(Math.max(parsed, min), max);
}

function ensureAdmin(req, res, next) {
    if (!req.session || !req.session.user) {
        return res.redirect('/login.html');
    }
    if (req.session.user.role !== 'admin') {
        return res.status(403).send('Forbidden: Requires "admin" privileges.');
    }
    next();
}

// GET /resources — Load Courses, Faculty & Room Inventory
router.get('/', ensureAdmin, async (req, res) => {
    const success = req.query.success || null;
    const error = req.query.error || null;

    try {
        const [courses] = await db.query(`
            SELECT c.*, u.name AS faculty_name
            FROM courses c
            LEFT JOIN users u ON c.faculty_id = u.user_id
            ORDER BY c.semester ASC, c.course_code ASC
        `);

        const [faculty] = await db.query(
            "SELECT user_id, name, email FROM users WHERE role = 'faculty' ORDER BY name ASC"
        );

        const [rooms] = await db.query(
            'SELECT * FROM rooms ORDER BY room_name ASC'
        );

        return res.render('resources', {
            user: req.session.user,
            courses: courses || [],
            faculty: faculty || [],
            faculties: faculty || [],
            rooms: rooms || [],
            success,
            error
        });
    } catch (err) {
        console.error('Error loading /resources:', err);
        return res.status(500).send('Database error in /resources: ' + err.message);
    }
});

// POST /resources/courses — Add new course
router.post('/courses', ensureAdmin, async (req, res) => {
    const course_code = (req.body.course_code || '').trim().toUpperCase();
    const course_name = (req.body.course_name || '').trim();
    const semester = (req.body.semester || '').trim();
    const faculty_id = req.body.faculty_id ? parseInt(req.body.faculty_id, 10) : null;

    const theory_sessions = clampInt(req.body.theory_sessions, 0, 6, 3);
    const lab_sessions = clampInt(req.body.lab_sessions, 0, 4, 0);
    const self_study_credits = clampInt(req.body.self_study_credits, 0, 4, 0);
    const lab_duration_hours = clampInt(req.body.lab_duration_hours, 1, 3, 2);

    if (!isValidCourseCode(course_code)) {
        return res.redirect('/resources?error=' + encodeURIComponent('Invalid Course Code! Use letters and numbers (e.g., 26ECAC206).'));
    }

    if (!isValidDescriptiveName(course_name)) {
        return res.redirect('/resources?error=' + encodeURIComponent('Invalid Course Name! Course name must contain letters (numbers-only input is not allowed).'));
    }

    if (!semester) {
        return res.redirect('/resources?error=' + encodeURIComponent('Please select a Semester & Division.'));
    }

    try {
        const [colRows] = await db.query('SHOW COLUMNS FROM courses');
        const cols = new Set(colRows.map((c) => c.Field));

        const fields = ['course_code', 'course_name', 'semester'];
        const values = [course_code, course_name, semester];

        if (cols.has('theory_sessions')) {
            fields.push('theory_sessions');
            values.push(theory_sessions);
        }
        if (cols.has('lab_sessions')) {
            fields.push('lab_sessions');
            values.push(lab_sessions);
        }
        if (cols.has('self_study_credits')) {
            fields.push('self_study_credits');
            values.push(self_study_credits);
        }
        if (cols.has('lab_duration_hours')) {
            fields.push('lab_duration_hours');
            values.push(lab_duration_hours);
        }
        if (cols.has('course_type')) {
            fields.push('course_type');
            values.push(lab_sessions > 0 && theory_sessions === 0 ? 'Lab' : 'Theory');
        }
        if (cols.has('duration_hours')) {
            fields.push('duration_hours');
            values.push(lab_sessions > 0 && theory_sessions === 0 ? lab_duration_hours : 1);
        }
        if (cols.has('required_room_type')) {
            fields.push('required_room_type');
            values.push(lab_sessions > 0 && theory_sessions === 0 ? 'Lab' : 'Classroom');
        }
        if (cols.has('faculty_id')) {
            fields.push('faculty_id');
            values.push(faculty_id);
        }

        const placeholders = fields.map(() => '?').join(', ');
        await db.query(`INSERT INTO courses (${fields.join(', ')}) VALUES (${placeholders})`, values);

        return res.redirect('/resources?success=' + encodeURIComponent(`Course ${course_code} — "${course_name}" added successfully.`));
    } catch (err) {
        console.error('Error adding course:', err);
        const msg = err.code === 'ER_DUP_ENTRY'
            ? `Course "${course_code}" already exists for ${semester}.`
            : 'Failed to add course: ' + err.message;
        return res.redirect('/resources?error=' + encodeURIComponent(msg));
    }
});

// POST /resources/courses/update/:id — Inline update course credits & faculty
router.post('/courses/update/:id', ensureAdmin, async (req, res) => {
    const id = req.params.id;
    const course_name = (req.body.course_name || '').trim();
    const faculty_id = req.body.faculty_id ? parseInt(req.body.faculty_id, 10) : null;
    const theory_sessions = clampInt(req.body.theory_sessions, 0, 6, 3);
    const lab_sessions = clampInt(req.body.lab_sessions, 0, 4, 0);
    const self_study_credits = clampInt(req.body.self_study_credits, 0, 4, 0);
    const lab_duration_hours = clampInt(req.body.lab_duration_hours, 1, 3, 2);

    if (course_name && !isValidDescriptiveName(course_name)) {
        return res.redirect('/resources?error=' + encodeURIComponent('Invalid Course Name! Numbers-only input is not allowed.'));
    }

    try {
        const [colRows] = await db.query('SHOW COLUMNS FROM courses');
        const cols = new Set(colRows.map((c) => c.Field));

        const updates = [];
        const values = [];

        if (course_name && cols.has('course_name')) {
            updates.push('course_name = ?');
            values.push(course_name);
        }
        if (cols.has('theory_sessions')) {
            updates.push('theory_sessions = ?');
            values.push(theory_sessions);
        }
        if (cols.has('lab_sessions')) {
            updates.push('lab_sessions = ?');
            values.push(lab_sessions);
        }
        if (cols.has('self_study_credits')) {
            updates.push('self_study_credits = ?');
            values.push(self_study_credits);
        }
        if (cols.has('lab_duration_hours')) {
            updates.push('lab_duration_hours = ?');
            values.push(lab_duration_hours);
        }
        if (cols.has('faculty_id')) {
            updates.push('faculty_id = ?');
            values.push(faculty_id);
        }

        if (updates.length > 0) {
            const whereClause = cols.has('course_id') ? 'course_id = ? OR course_code = ?' : 'course_code = ?';
            values.push(id);
            if (cols.has('course_id')) values.push(id);
            await db.query(`UPDATE courses SET ${updates.join(', ')} WHERE ${whereClause}`, values);
        }

        return res.redirect('/resources?success=' + encodeURIComponent('Course updated successfully.'));
    } catch (err) {
        console.error('Error updating course:', err);
        return res.redirect('/resources?error=' + encodeURIComponent('Failed to update course: ' + err.message));
    }
});

// POST /resources/courses/delete/:id
router.post('/courses/delete/:id', ensureAdmin, async (req, res) => {
    const id = req.params.id;
    try {
        const [colRows] = await db.query('SHOW COLUMNS FROM courses');
        const cols = new Set(colRows.map((c) => c.Field));
        if (cols.has('course_id')) {
            await db.query('DELETE FROM courses WHERE course_id = ? OR course_code = ?', [id, id]);
        } else {
            await db.query('DELETE FROM courses WHERE course_code = ?', [id]);
        }
        return res.redirect('/resources?success=' + encodeURIComponent('Course deleted from catalog.'));
    } catch (err) {
        console.error('Error deleting course:', err);
        return res.redirect('/resources?error=' + encodeURIComponent('Cannot delete course while timetable entries reference it.'));
    }
});

// POST /resources/faculty — Add new faculty account (letters only, no numbers)
router.post('/faculty', ensureAdmin, async (req, res) => {
    const name = (req.body.name || req.body.faculty_name || '').trim();
    const email = (req.body.email || '').trim().toLowerCase();
    const rawPassword = (req.body.password || 'faculty123').trim();

    if (!isValidPersonName(name)) {
        return res.redirect(
            '/resources?error=' +
            encodeURIComponent('Invalid Faculty Name! Enter letters, spaces, and dots only (numbers are not allowed in names).')
        );
    }

    if (!isValidEmail(email)) {
        return res.redirect('/resources?error=' + encodeURIComponent('Invalid Email ID! Enter a valid institutional email address.'));
    }

    try {
        const hashedPassword = await bcrypt.hash(rawPassword, 10);
        await db.query(
            "INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, 'faculty')",
            [name, email, hashedPassword]
        );
        return res.redirect('/resources?success=' + encodeURIComponent(`Faculty member "${name}" added successfully.`));
    } catch (err) {
        console.error('Error adding faculty:', err);
        const msg = err.code === 'ER_DUP_ENTRY'
            ? `An account with email "${email}" already exists.`
            : 'Failed to add faculty: ' + err.message;
        return res.redirect('/resources?error=' + encodeURIComponent(msg));
    }
});

// POST /resources/rooms — Add classroom or laboratory
router.post('/rooms', ensureAdmin, async (req, res) => {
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

    try {
        const [colRows] = await db.query('SHOW COLUMNS FROM rooms');
        const cols = new Set(colRows.map((c) => c.Field));

        const fields = ['room_name', 'room_type', 'capacity'];
        const values = [room_name, room_type, capacity];

        if (cols.has('facilities')) {
            fields.push('facilities');
            values.push(facilities);
        }

        const placeholders = fields.map(() => '?').join(', ');
        await db.query(`INSERT INTO rooms (${fields.join(', ')}) VALUES (${placeholders})`, values);

        return res.redirect('/resources?success=' + encodeURIComponent(`Room "${room_name}" (${room_type}) added successfully.`));
    } catch (err) {
        console.error('Error adding room:', err);
        const msg = err.code === 'ER_DUP_ENTRY'
            ? `Room "${room_name}" already exists in inventory.`
            : 'Failed to add room: ' + err.message;
        return res.redirect('/resources?error=' + encodeURIComponent(msg));
    }
});

// POST /resources/rooms/delete/:id
router.post('/rooms/delete/:id', ensureAdmin, async (req, res) => {
    const id = req.params.id;
    try {
        const [colRows] = await db.query('SHOW COLUMNS FROM rooms');
        const cols = new Set(colRows.map((c) => c.Field));
        if (cols.has('room_id')) {
            await db.query('DELETE FROM rooms WHERE room_id = ? OR room_name = ?', [id, id]);
        } else {
            await db.query('DELETE FROM rooms WHERE room_name = ?', [id]);
        }
        return res.redirect('/resources?success=' + encodeURIComponent('Room deleted from inventory.'));
    } catch (err) {
        console.error('Error deleting room:', err);
        return res.redirect('/resources?error=' + encodeURIComponent('Failed to delete room: ' + err.message));
    }
});

module.exports = router;