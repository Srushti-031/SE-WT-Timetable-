const express = require('express');
const router = express.Router();
const db = require('../config/db');
const timeHelper = require('../utils/timeHelper');
const { isValidDescriptiveName } = require('../utils/validators');

function ensureAuthenticated(req, res, next) {
    if (!req.session || !req.session.user) {
        return res.redirect('/login.html');
    }
    next();
}

function checkSaturdayHalfDay(dateStr, timeslot) {
    if (!dateStr || !timeslot) return false;
    const parsedDate = new Date(dateStr + 'T00:00:00');
    if (parsedDate.getDay() !== 6) return false;

    if (typeof timeHelper.isHalfDayViolation === 'function') {
        return timeHelper.isHalfDayViolation.length >= 2
            ? timeHelper.isHalfDayViolation('Saturday', timeslot)
            : timeHelper.isHalfDayViolation(timeslot);
    }
    return false;
}

// GET /bookings
router.get('/', ensureAuthenticated, (req, res) => {
    const currentUser = req.session.user;
    const success = req.query.success || null;
    const error = req.query.error || null;

    const bookingsSql = `
        SELECT 
            b.booking_id,
            b.room_id,
            b.event_name,
            DATE_FORMAT(b.booking_date, '%Y-%m-%d') AS booking_date,
            b.timeslot,
            b.booked_by_id,
            b.created_at,
            u.name AS booked_by_name,
            u.role AS booked_by_role
        FROM auditorium_bookings b
        LEFT JOIN users u ON b.booked_by_id = u.user_id
        ORDER BY b.booking_date ASC, b.timeslot ASC
    `;

    db.query(bookingsSql, (err, bookings) => {
        if (err) {
            console.error('Error fetching auditorium bookings:', err);
            return res.status(500).send('Database error while loading auditorium bookings.');
        }

        res.render('bookings', {
            user: currentUser,
            bookings: bookings || [],
            success,
            error
        });
    });
});

// POST /bookings
router.post('/', ensureAuthenticated, (req, res) => {
    const currentUser = req.session.user;
    const room_id = (req.body.room_id || 'MAIN-AUD').trim();
    const event_name = (req.body.event_name || '').trim();
    const booking_date = (req.body.booking_date || '').trim();
    const timeslot = (req.body.timeslot || '').trim();

    if (!event_name || !booking_date || !timeslot) {
        return res.redirect('/bookings?error=' + encodeURIComponent('All fields (Event Name, Date, and Timeslot) are required.'));
    }

    if (!isValidDescriptiveName(event_name)) {
        return res.redirect(
            '/bookings?error=' +
            encodeURIComponent('Invalid Event Name! Please enter a descriptive event title containing letters (numbers-only input is not allowed).')
        );
    }

    if (checkSaturdayHalfDay(booking_date, timeslot)) {
        return res.redirect('/bookings?error=' + encodeURIComponent('Saturday Half-Day Policy! Auditorium events cannot extend past 01:30 PM on Saturdays.'));
    }

    const checkSql = `
        SELECT booking_id, event_name 
        FROM auditorium_bookings 
        WHERE room_id = ? AND booking_date = ? AND timeslot = ?
    `;

    db.query(checkSql, [room_id, booking_date, timeslot], (checkErr, existing) => {
        if (checkErr) {
            console.error('Error checking auditorium clash:', checkErr);
            return res.redirect('/bookings?error=' + encodeURIComponent('Database error while checking availability.'));
        }

        if (existing && existing.length > 0) {
            const msg = `Double-booking blocked! ${room_id} is already reserved on ${booking_date} (${timeslot}) for "${existing[0].event_name}".`;
            return res.redirect('/bookings?error=' + encodeURIComponent(msg));
        }

        const insertSql = `
            INSERT INTO auditorium_bookings (room_id, event_name, booking_date, timeslot, booked_by_id)
            VALUES (?, ?, ?, ?, ?)
        `;

        db.query(insertSql, [room_id, event_name, booking_date, timeslot, currentUser.user_id], (insErr) => {
            if (insErr) {
                if (insErr.code === 'ER_DUP_ENTRY') {
                    return res.redirect('/bookings?error=' + encodeURIComponent(`Double-booking blocked! ${room_id} is already reserved for that date and timeslot.`));
                }
                console.error('Error inserting auditorium booking:', insErr);
                return res.redirect('/bookings?error=' + encodeURIComponent('Failed to save auditorium booking.'));
            }

            return res.redirect('/bookings?success=' + encodeURIComponent(`Confirmed! ${room_id} booked for "${event_name}" on ${booking_date} (${timeslot}).`));
        });
    });
});

// Shared cancellation handler (Admin = any booking; Faculty = own booking only)
function handleCancelBooking(req, res) {
    const bookingId = req.params.booking_id;
    const currentUser = req.session.user;

    const fetchSql = `
        SELECT booking_id, room_id, event_name, DATE_FORMAT(booking_date, '%Y-%m-%d') AS booking_date, timeslot, booked_by_id
        FROM auditorium_bookings
        WHERE booking_id = ?
    `;

    db.query(fetchSql, [bookingId], (err, rows) => {
        if (err) {
            console.error('Error fetching booking:', err);
            return res.redirect('/bookings?error=' + encodeURIComponent('Database error while locating booking.'));
        }

        if (!rows || rows.length === 0) {
            return res.redirect('/bookings?error=' + encodeURIComponent('Booking not found or already cancelled.'));
        }

        const booking = rows[0];
        const isAdmin = currentUser.role === 'admin';
        const isOwner = Number(booking.booked_by_id) === Number(currentUser.user_id);

        if (!isAdmin && !isOwner) {
            return res.status(403).send('Forbidden: Only an Admin or the booking owner can cancel this reservation.');
        }

        db.query('DELETE FROM auditorium_bookings WHERE booking_id = ?', [bookingId], (delErr) => {
            if (delErr) {
                console.error('Error deleting auditorium booking:', delErr);
                return res.redirect('/bookings?error=' + encodeURIComponent('Failed to cancel auditorium booking.'));
            }

            if (isAdmin && booking.booked_by_id && !isOwner) {
                const noticeMsg = `Admin cancelled your ${booking.room_id} booking ("${booking.event_name}") scheduled on ${booking.booking_date} (${booking.timeslot}).`;
                db.query(
                    'INSERT INTO notifications (user_id, message, is_read) VALUES (?, ?, 0)',
                    [booking.booked_by_id, noticeMsg],
                    () => res.redirect('/bookings?success=' + encodeURIComponent(`Booking #${bookingId} ("${booking.event_name}") cancelled and faculty notified.`))
                );
            } else {
                return res.redirect('/bookings?success=' + encodeURIComponent(`Booking #${bookingId} ("${booking.event_name}") cancelled and slot released.`));
            }
        });
    });
}

router.post('/cancel/:booking_id', ensureAuthenticated, handleCancelBooking);
router.post('/delete/:booking_id', ensureAuthenticated, handleCancelBooking);

module.exports = router;