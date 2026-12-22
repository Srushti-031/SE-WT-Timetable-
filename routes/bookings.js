const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireLogin } = require('../middleware/auth');

router.use(requireLogin);

router.get('/', (req, res) => {
    const sql = `
        SELECT ab.*, u.name AS booked_by_name 
        FROM auditorium_bookings ab
        JOIN users u ON ab.booked_by_id = u.user_id
        ORDER BY ab.booking_date ASC, ab.timeslot ASC
    `;
    db.query(sql, (err, bookings) => {
        if (err) throw err;
        res.render('bookings', { bookings, error: null, success: null, user: req.session.user });
    });
});

router.post('/', (req, res) => {
    const { room_id, event_name, booking_date, timeslot } = req.body;
    const bookedById = req.session.user.user_id;

    const checkSql = 'SELECT * FROM auditorium_bookings WHERE room_id = ? AND booking_date = ? AND timeslot = ?';
    db.query(checkSql, [room_id, booking_date, timeslot], (err, existing) => {
        if (err) throw err;

        const fetchSql = `
            SELECT ab.*, u.name AS booked_by_name 
            FROM auditorium_bookings ab
            JOIN users u ON ab.booked_by_id = u.user_id
            ORDER BY ab.booking_date ASC, ab.timeslot ASC
        `;

        if (existing.length > 0) {
            db.query(fetchSql, (fetchErr, bookings) => {
                if (fetchErr) throw fetchErr;
                return res.render('bookings', {
                    bookings,
                    error: `Double-booking blocked! ${room_id} is already reserved on ${booking_date} for ${timeslot}.`,
                    success: null,
                    user: req.session.user
                });
            });
        } else {
            const insertSql = 'INSERT INTO auditorium_bookings (room_id, event_name, booking_date, timeslot, booked_by_id) VALUES (?, ?, ?, ?, ?)';
            db.query(insertSql, [room_id, event_name, booking_date, timeslot, bookedById], (insertErr) => {
                if (insertErr) throw insertErr;
                db.query(fetchSql, (fetchErr, bookings) => {
                    if (fetchErr) throw fetchErr;
                    res.render('bookings', {
                        bookings,
                        error: null,
                        success: `Auditorium successfully booked for "${event_name}"!`,
                        user: req.session.user
                    });
                });
            });
        }
    });
});

module.exports = router;