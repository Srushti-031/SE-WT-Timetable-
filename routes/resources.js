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

// GET: Course (Lecture / Tutorial / Practical / Self-Study) & Room Inventory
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

// POST: Add New Course with L - T - P - S Inputs
router.post('/courses', (req, res) => {
    const {
        course_code,
        course_name,
        semester,
        lecture_sessions,
        tutorial_sessions,
        practical_sessions,
        self_study_credits,
        faculty_id
    } = req.body;

    if (!isValidCourseCode(course_code)) {
        return res.redirect('/resources?error=' + encodeURIComponent('Invalid Course Code! Must contain letters (e.g., 26ECAC205).'));
    }

    if (!isValidDescriptiveName(course_name)) {
        return res.redirect('/resources?error=' + encodeURIComponent('Invalid Course Name! Enter a valid course title containing letters (numbers-only input is not allowed).'));
    }

    const lectureCount = Math.min(Math.max(parseInt(lecture_sessions, 10) || 0, 0), 6);
    const tutorialCount = Math.min(Math.max(parseInt(tutorial_sessions, 10) || 0, 0), 4);
    const practicalCount = Math.min(Math.max(parseInt(practical_sessions, 10) || 0, 0), 4);
    const selfStudyCount = Math.min(Math.max(parseInt(self_study_credits, 10) || 0, 0), 4);

    // Default practical duration: 3 hrs for WT (26ECAC207) / ML (26ECAC302), 2 hrs for other labs
    const upperCode = course_code.trim().toUpperCase();
    const upperName = course_name.trim().toUpperCase();
    const defaultLabDur = (upperCode.includes('207') || upperCode.includes('302') || upperName.includes('WEB TECH') || upperName.includes('MACHINE LEARNING')) ? 3 : 2;

    const legacyType = practicalCount > 0 && lectureCount === 0 && tutorialCount === 0 ? 'Lab' : 'Theory';
    const legacyDuration = legacyType === 'Lab' ? defaultLabDur : 1;
    const legacySessions = lectureCount + tutorialCount + practicalCount;
    const legacyRoomType = legacyType === 'Lab' ? 'Lab' : 'Classroom';

    const sql = `
        INSERT INTO courses (
            course_code, course_name, semester, course_type, duration_hours, sessions_per_week,
            theory_sessions, tutorial_sessions, lab_sessions, self_study_credits, lab_duration_hours,
            faculty_id, required_room_type
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
            lectureCount,
            tutorialCount,
            practicalCount,
            selfStudyCount,
            defaultLabDur,
            faculty_id,
            legacyRoomType
        ],
        (err) => {
            if (err) {
                console.error('Error adding course:', err);
                return res.redirect('/resources?error=' + encodeURIComponent('Failed to add course: ' + err.message));
            }
            res.redirect('/resources?success=' + encodeURIComponent(`Course "${course_name.trim()}" (${lectureCount}-${tutorialCount}-${practicalCount}-${selfStudyCount}) added successfully.`));
        }
    );
});

// POST: Update L - T - P - S Distribution for an Existing Course
router.post('/courses/update/:id', (req, res) => {
    const courseId = req.params.id;
    const { lecture_sessions, tutorial_sessions, practical_sessions, self_study_credits } = req.body;

    const lectureCount = Math.min(Math.max(parseInt(lecture_sessions, 10) || 0, 0), 6);
    const tutorialCount = Math.min(Math.max(parseInt(tutorial_sessions, 10) || 0, 0), 4);
    const practicalCount = Math.min(Math.max(parseInt(practical_sessions, 10) || 0, 0), 4);
    const selfStudyCount = Math.min(Math.max(parseInt(self_study_credits, 10) || 0, 0), 4);

    const sql = `
        UPDATE courses 
        SET theory_sessions = ?, tutorial_sessions = ?, lab_sessions = ?, self_study_credits = ?, sessions_per_week = ?
        WHERE course_id = ?
    `;
    db.query(sql, [lectureCount, tutorialCount, practicalCount, selfStudyCount, lectureCount + tutorialCount + practicalCount, courseId], (err) => {
        if (err) {
            console.error('Error updating course L-T-P-S:', err);
            return res.redirect('/resources?error=' + encodeURIComponent('Failed to update course L-T-P-S credits.'));
        }
        res.redirect('/resources?success=' + encodeURIComponent('Course L-T-P-S credits updated successfully.'));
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