const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireLogin, requireRole } = require('../middleware/auth');

router.use(requireLogin);

// Ensure notifications table has fields for interactive rescheduling
db.query("ALTER TABLE notifications ADD COLUMN entry_id INT NULL", () => {});
db.query("ALTER TABLE notifications ADD COLUMN proposed_day VARCHAR(20) NULL", () => {});
db.query("ALTER TABLE notifications ADD COLUMN proposed_slot VARCHAR(50) NULL", () => {});
db.query("ALTER TABLE notifications ADD COLUMN status VARCHAR(20) DEFAULT 'info'", () => {});

const ALL_TIMESLOTS = [
    "08:00 AM - 09:00 AM",
    "09:00 AM - 10:00 AM",
    "10:15 AM - 11:15 AM",
    "11:15 AM - 12:15 PM",
    "01:30 PM - 02:30 PM",
    "02:30 PM - 03:30 PM",
    "03:45 PM - 04:45 PM",
    "03:45 PM - 05:00 PM"
];

// GET: Guest Lecture Booking Page (Admin only)
router.get('/', requireRole('admin'), (req, res) => {
    res.render('guest', {
        user: req.session.user,
        error: null,
        success: null
    });
});

// POST: Process Guest Lecture with Interactive Reschedule Request
router.post('/schedule', requireRole('admin'), (req, res) => {
    const { speaker_name, organization, topic, semester, academic_day, timeslot, room_name } = req.body;
    const adminUserId = req.session.user.user_id;
    const guestSubjectTitle = `[Guest Lecture] ${topic} (${speaker_name}, ${organization})`;
    const targetSem = semester || '3rd Sem CS-AI';
    const semPattern = targetSem.includes('3') ? '%3%' : '%5%';

    // Step 1: Detect if a class occupies this slot by ROOM OR by STUDENT COHORT
    const conflictQuery = `
        SELECT te.*, u.name AS faculty_name 
        FROM timetable_entries te
        JOIN users u ON te.faculty_id = u.user_id
        WHERE te.academic_day = ? 
          AND te.timeslot = ? 
          AND (te.room_name = ? OR te.semester = ? OR te.semester LIKE ?)
    `;

    db.query(conflictQuery, [academic_day, timeslot, room_name, targetSem, semPattern], (err, conflicts) => {
        if (err) {
            console.error('Error detecting guest conflicts:', err);
            return res.render('guest', { user: req.session.user, error: 'Database error detecting conflicts.', success: null });
        }

        // Helper to insert the guest lecture
        const bookGuestSlot = (rescheduleNotes) => {
            const insertGuestSql = `
                INSERT INTO timetable_entries (academic_day, timeslot, semester, subject_name, faculty_id, room_name)
                VALUES (?, ?, ?, ?, ?, ?)
            `;
            db.query(insertGuestSql, [academic_day, timeslot, targetSem, guestSubjectTitle, adminUserId, room_name], (insertErr) => {
                if (insertErr) {
                    console.error('Error inserting guest lecture:', insertErr);
                    return res.render('guest', { user: req.session.user, error: 'Failed to record guest lecture.', success: null });
                }
                res.render('guest', {
                    user: req.session.user,
                    error: null,
                    success: `Priority Guest Lecture allocated successfully! ${rescheduleNotes}`
                });
            });
        };

        // Case A: No regular class conflicts
        if (conflicts.length === 0) {
            return bookGuestSlot("Slot was vacant; no regular classes were displaced.");
        }

        // Case B: Preemption required for conflicting regular class
        const conflictingClass = conflicts[0];
        const displacedFacultyId = conflictingClass.faculty_id;
        const displacedSubject = conflictingClass.subject_name;
        const displacedRoom = conflictingClass.room_name;
        const displacedSem = conflictingClass.semester;

        // Step 2: Query all slots occupied on this day for instructor, cohort, and room
        const occupiedQuery = `
            SELECT timeslot FROM timetable_entries
            WHERE academic_day = ?
              AND (faculty_id = ? OR semester = ? OR semester LIKE ? OR room_name = ?)
        `;

        db.query(occupiedQuery, [academic_day, displacedFacultyId, displacedSem, semPattern, displacedRoom], (errOcc, occupiedRows) => {
            if (errOcc) {
                console.error('Error querying occupied slots:', errOcc);
                return res.render('guest', { user: req.session.user, error: 'Database error searching available slots.', success: null });
            }

            const occupiedSlots = (occupiedRows || []).map(r => r.timeslot);
            occupiedSlots.push(timeslot);

            // Step 3: Find a slot where instructor, students, and venue are all free
            const availableSlots = ALL_TIMESLOTS.filter(slot => !occupiedSlots.includes(slot));

            if (availableSlots.length > 0) {
                const proposedNewSlot = availableSlots[0];

                // Temporarily place the displaced class at the proposed slot
                const updateSql = `UPDATE timetable_entries SET timeslot = ? WHERE entry_id = ?`;

                db.query(updateSql, [proposedNewSlot, conflictingClass.entry_id], (updateErr) => {
                    if (updateErr) {
                        console.error('Error updating tentative slot:', updateErr);
                        return res.render('guest', { user: req.session.user, error: 'Failed to adjust schedule slot.', success: null });
                    }

                    // Dispatch an interactive reschedule prompt to the faculty member
                    const notifMsg = `Your ${displacedSubject} lecture for ${displacedSem} on ${academic_day} was preempted by an Industry Guest Lecture by ${speaker_name} (${organization}) on '${topic}'.`;

                    const notifSql = `
                        INSERT INTO notifications (user_id, message, entry_id, proposed_day, proposed_slot, status)
                        VALUES (?, ?, ?, ?, ?, 'pending')
                    `;

                    db.query(notifSql, [displacedFacultyId, notifMsg, conflictingClass.entry_id, academic_day, proposedNewSlot], (notifErr) => {
                        if (notifErr) console.error('Notification dispatch warning:', notifErr.message);
                        bookGuestSlot(`Displaced class [${displacedSubject} - ${conflictingClass.faculty_name}] has been proposed for ${proposedNewSlot} pending faculty confirmation.`);
                    });
                });
            } else {
                // No alternative slot available on that day
                const deleteSql = `DELETE FROM timetable_entries WHERE entry_id = ?`;
                db.query(deleteSql, [conflictingClass.entry_id], (delErr) => {
                    if (delErr) {
                        console.error('Error removing unschedulable class:', delErr);
                        return res.render('guest', { user: req.session.user, error: 'Failed to update schedule.', success: null });
                    }

                    const cancelMsg = `NOTICE: Your ${displacedSubject} lecture for ${displacedSem} on ${academic_day} (${timeslot}) was CANCELLED due to an incoming Industry Guest Lecture by ${speaker_name} (${organization}) on '${topic}'. No alternative slot was available on ${academic_day}; please coordinate with the Admin to schedule a makeup class.`;

                    db.query('INSERT INTO notifications (user_id, message, status) VALUES (?, ?, "info")', [displacedFacultyId, cancelMsg], () => {
                        bookGuestSlot(`No free slot was available on ${academic_day}. Displaced class [${displacedSubject} - ${conflictingClass.faculty_name}] was cancelled and notified.`);
                    });
                });
            }
        });
    });
});

module.exports = router;