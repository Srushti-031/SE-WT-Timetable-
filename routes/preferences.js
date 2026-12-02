const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireLogin } = require('../middleware/auth');

router.use(requireLogin);

router.get('/', (req, res) => {
    const query = `
        SELECT fp.*, u.name AS faculty_name 
        FROM faculty_preferences fp
        JOIN users u ON fp.user_id = u.user_id
        ORDER BY fp.pref_id DESC
    `;
    db.query(query, (err, prefs) => {
        if (err) throw err;
        res.render('preferences', { prefs, message: null, user: req.session.user });
    });
});

router.post('/', (req, res) => {
    const { course_code, preferred_timeslot, room_type } = req.body;
    const userId = req.session.user.user_id;

    const sql = 'INSERT INTO faculty_preferences (user_id, course_code, preferred_timeslot, room_type) VALUES (?, ?, ?, ?)';
    db.query(sql, [userId, course_code, preferred_timeslot, room_type], (err) => {
        if (err) throw err;
        
        const fetchSql = `
            SELECT fp.*, u.name AS faculty_name 
            FROM faculty_preferences fp
            JOIN users u ON fp.user_id = u.user_id
            ORDER BY fp.pref_id DESC
        `;
        db.query(fetchSql, (fetchErr, prefs) => {
            if (fetchErr) throw fetchErr;
            res.render('preferences', {
                prefs,
                message: `Preference for "${course_code}" saved successfully!`,
                user: req.session.user
            });
        });
    });
});

module.exports = router;