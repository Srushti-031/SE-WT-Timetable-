const express = require('express');
const router = express.Router();
const db = require('../config/db');
const timeHelper = require('../utils/timeHelper');

// Middleware: ensure user is logged in
function ensureAuthenticated(req, res, next) {
    if (!req.session || !req.session.user) {
        return res.redirect('/login.html');
    }
    next();
}

// Helper: check Saturday 01:30 PM half-day policy safely
function checkSaturdayHalfDay(dateStr, timeslot) {
    if (!dateStr || !timeslot) return false;
    const parsedDate = new Date(dateStr + 'T00:00:00');
    const isSaturday = parsedDate.getDay() === 6;
    if (!isSaturday) return false;

    if (typeof timeHelper.isHalfDayViolation === 'function') {
        return timeHelper.isHalfDayViolation.length >= 2
            ? timeHelper.isHalfDayViolation('Saturday', timeslot)
            : timeHelper.isHalfDayViolation(timeslot);
    }
    return false;
}

// GET /bookings — Render auditorium booking page & all reservations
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

        db.query("SELECT * FROM rooms WHERE room_type = 'Auditorium' OR room_name LIKE '%AUD%'", (roomErr, rooms) => {
            const auditoriumRooms = (!roomErr && rooms && rooms.length > 0)
                ? rooms
                : [{ room_id: 'MAIN-AUD', room_name: 'MAIN-AUD (Main Auditorium)', capacity: 500 }];

            res.render('bookings', {
                user: currentUser,
                bookings: bookings || [],
                rooms: auditoriumRooms,
                success,
                error
            });
        });
    });
});

// POST /bookings — Create a new MAIN-AUD reservation with clash & Saturday half-day checks
router.post('/', ensureAuthenticated, (req, res) => {
    const currentUser = req.session.user;
    const room_id = (req.body.room_id || 'MAIN-AUD').trim();
    const event_name = (req.body.event_name || '').trim();
    const booking_date = (req.body.booking_date || '').trim();
    const timeslot = (req.body.timeslot || '').trim();

    if (!event_name || !booking_date || !timeslot) {
        return res.redirect('/bookings?error=' + encodeURIComponent('All fields (Event Name, Date, and Timeslot) are required.'));
    }

    // 1. Saturday Half-Day Policy check (no events after 01:30 PM on Saturdays)
    if (checkSaturdayHalfDay(booking_date, timeslot)) {
        return res.redirect('/bookings?error=' + encodeURIComponent('Saturday Half-Day Policy! Auditorium events cannot extend past 01:30 PM on Saturdays.'));
    }

    // 2. Check for existing booking on the same room, date, and timeslot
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

        // 3. Insert confirmed reservation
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

// Shared handler for cancelling a booking (Admin = any booking; Faculty = own booking only)
function handleCancelBooking(req, res) {
    const bookingId = req.params.booking_id;
    const currentUser = req.session.user;

    const fetchSql = `
        SELECT 
            booking_id,
            room_id,
            event_name,
            DATE_FORMAT(booking_date, '%Y-%m-%d') AS booking_date,
            timeslot,
            booked_by_id
        FROM auditorium_bookings
        WHERE booking_id = ?
    `;

    db.query(fetchSql, [bookingId], (err, rows) => {
        if (err) {
            console.error('Error fetching booking for cancellation:', err);
            return res.redirect('/bookings?error=' + encodeURIComponent('Database error while locating booking.'));
        }

        if (!rows || rows.length === 0) {
            return res.redirect('/bookings?error=' + encodeURIComponent('Booking not found or already cancelled.'));
        }

        const booking = rows[0];
        const isAdmin = currentUser.role === 'admin';
        const isOwner = Number(booking.booked_by_id) === Number(currentUser.user_id);

        // Authorization gate: Admin can cancel any booking; Faculty can cancel only their own
        if (!isAdmin && !isOwner) {
            return res.status(403).send('Forbidden: Only an Admin or the faculty member who made this booking can cancel it.');
        }

        db.query('DELETE FROM auditorium_bookings WHERE booking_id = ?', [bookingId], (delErr) => {
            if (delErr) {
                console.error('Error deleting auditorium booking:', delErr);
                return res.redirect('/bookings?error=' + encodeURIComponent('Failed to cancel auditorium booking.'));
            }

            // If Admin cancelled a Faculty member's booking, send an in-app notification
            if (isAdmin && booking.booked_by_id && !isOwner) {
                const noticeMsg = `Admin cancelled your ${booking.room_id} booking ("${booking.event_name}") scheduled on ${booking.booking_date} (${booking.timeslot}).`;
                db.query(
                    'INSERT INTO notifications (user_id, message, is_read) VALUES (?, ?, 0)',
                    [booking.booked_by_id, noticeMsg],
                    () => {
                        return res.redirect('/bookings?success=' + encodeURIComponent(`Booking #${bookingId} ("${booking.event_name}") cancelled and faculty notified.`));
                    }
                );
            } else {
                return res.redirect('/bookings?success=' + encodeURIComponent(`Booking #${bookingId} ("${booking.event_name}") cancelled and slot released.`));
            }
        });
    });
}

// POST /bookings/cancel/:booking_id and POST /bookings/delete/:booking_id
router.post('/cancel/:booking_id', ensureAuthenticated, handleCancelBooking);
router.post('/delete/:booking_id', ensureAuthenticated, handleCancelBooking);

module.exports = router;