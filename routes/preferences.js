const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireLogin } = require('../middleware/auth');

router.use(requireLogin);

// GET Preferences Page
router.get('/', (req, res) => {
    const user = req.session.user;

    const sql = `
        SELECT fp.pref_id, fp.user_id, fp.course_code, fp.preferred_timeslot, fp.room_type, u.name AS faculty_name 
        FROM faculty_preferences fp
        JOIN users u ON fp.user_id = u.user_id
        ORDER BY fp.pref_id DESC
    `;

    db.query(sql, (err, preferences) => {
        if (err) {
            console.error('Error fetching preferences:', err);
            return res.status(500).send('Database query error.');
        }
        res.render('preferences', {
            preferences,
            user,
            error: null,
            success: null
        });
    });
});

// POST New Preference
router.post('/', (req, res) => {
    const { course_code, preferred_timeslot, room_type } = req.body;
    const user_id = req.session.user.user_id;

    const insertSql = `
        INSERT INTO faculty_preferences (user_id, course_code, preferred_timeslot, room_type) 
        VALUES (?, ?, ?, ?)
    `;

    db.query(insertSql, [user_id, course_code, preferred_timeslot, room_type], (err) => {
        if (err) {
            console.error('Error inserting preference:', err);
            return res.status(500).send('Failed to save preference.');
        }
        res.redirect('/preferences');
    });
});

// POST Delete Preference (Faculty can delete their own; Admin can delete any)
router.post('/delete/:id', (req, res) => {
    const pref_id = req.params.id;
    const user = req.session.user;

    let sql = 'DELETE FROM faculty_preferences WHERE pref_id = ?';
    const params = [pref_id];

    if (user.role !== 'admin') {
        sql += ' AND user_id = ?';
        params.push(user.user_id);
    }

    db.query(sql, params, (err) => {
        if (err) {
            console.error('Error deleting preference:', err);
            return res.status(500).send('Failed to delete preference.');
        }
        res.redirect('/preferences');
    });
});

module.exports = router;