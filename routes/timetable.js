const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireLogin, requireRole } = require('../middleware/auth');
const {
    isSaturday,
    isHalfDayViolation,
    getWindowsForDay,
    parseTimeslotRange,
    rangesOverlap,
    buildTimeslotForDuration,
    suggestAlternativeSlots
} = require('../utils/timeHelper');

router.use(requireLogin);

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

function getBatchesForCohort(cohortLabel) {
    return String(cohortLabel || '').includes('Div B') ? ['B1', 'B2'] : ['A1', 'A2'];
}

function getPreferredHomeClassroom(cohortLabel, classRooms) {
    if (!classRooms || classRooms.length === 0) return null;
    if (cohortLabel === '3rd Sem CS-AI (Div A)') return classRooms.find(r => r.room_name.includes('107')) || classRooms[0];
    if (cohortLabel === '3rd Sem CS-AI (Div B)') return classRooms.find(r => r.room_name.includes('201')) || classRooms[1] || classRooms[0];
    if (cohortLabel === '5th Sem CS-AI (Div A)') return classRooms.find(r => r.room_name.includes('308')) || classRooms[2] || classRooms[0];
    if (cohortLabel === '5th Sem CS-AI (Div B)') return classRooms.find(r => r.room_name.includes('202')) || classRooms[3] || classRooms[0];
    return classRooms[0];
}

function renderTimetable(req, res, errorMsg = null, successMsg = null) {
    const user = req.session.user;

    let sql = `
        SELECT te.*, u.name AS faculty_name 
        FROM timetable_entries te
        JOIN users u ON te.faculty_id = u.user_id
        WHERE te.subject_name NOT LIKE '[Guest Lecture]%'
          AND te.room_name != 'MAIN-AUD'
    `;
    const params = [];

    if (user.role === 'faculty') {
        sql += " AND te.faculty_id = ? AND (te.status = 'published' OR te.status IS NULL) ";
        params.push(user.user_id);
    }

    sql += ` ORDER BY FIELD(te.academic_day, 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'), te.timeslot, te.batch `;

    db.query('SELECT user_id, name FROM users WHERE role = "faculty"', (err, facultyList) => {
        if (err) return res.status(500).send('Database error fetching faculty.');

        db.query('SELECT c.*, u.name AS faculty_name FROM courses c JOIN users u ON c.faculty_id = u.user_id ORDER BY c.semester, c.course_code', (errC, courses) => {
            const courseList = errC ? [] : (courses || []);

            db.query('SELECT * FROM rooms WHERE room_type != "Auditorium" ORDER BY room_type, room_name', (errR, rooms) => {
                const roomList = errR ? [] : (rooms || []);

                const assignmentSql = `
                    SELECT faculty_id, GROUP_CONCAT(DISTINCT subject_name SEPARATOR '||') AS assigned_subjects
                    FROM timetable_entries
                    WHERE subject_name NOT LIKE '[Guest Lecture]%'
                    GROUP BY faculty_id
                `;
                db.query(assignmentSql, (errAssign, assignmentRows) => {
                    const facultyAssignments = {};
                    (assignmentRows || []).forEach(row => {
                        facultyAssignments[row.faculty_id] = row.assigned_subjects ? row.assigned_subjects.split('||') : [];
                    });

                    const allOccSql = `
                        SELECT te.academic_day, te.timeslot, te.room_name, te.semester, te.subject_name, te.batch, u.name AS faculty_name
                        FROM timetable_entries te
                        JOIN users u ON te.faculty_id = u.user_id
                        WHERE te.subject_name NOT LIKE '[Guest Lecture]%'
                          AND te.room_name != 'MAIN-AUD'
                    `;
                    db.query(allOccSql, (errOcc, allOccRows) => {
                        const allOccupancy = errOcc ? [] : (allOccRows || []);

                        db.query(sql, params, (err2, timetable) => {
                            if (err2) return res.status(500).send('Database error fetching timetable.');

                            const entries = timetable || [];
                            const draftCohorts = [...new Set(entries.filter(t => t.status === 'draft').map(t => t.semester))];

                            const notifSql = 'SELECT * FROM notifications WHERE user_id = ? AND is_read = 0 ORDER BY notif_id DESC LIMIT 10';
                            db.query(notifSql, [user.user_id], (notifErr, notifications) => {
                                const userNotifications = notifErr ? [] : (notifications || []);

                                res.render('timetable', {
                                    timetable: entries,
                                    allOccupancy,
                                    facultyList: facultyList || [],
                                    courseList,
                                    roomList,
                                    facultyAssignments,
                                    notifications: userNotifications,
                                    draftCohorts,
                                    error: errorMsg,
                                    success: successMsg,
                                    user
                                });
                            });
                        });
                    });
                });
            });
        });
    });
}

function formatCourseLabels(course) {
    const rawName = course.course_name || '';
    const codeMatch = rawName.match(/\(([^)]+)\)/);
    const shortCode = codeMatch ? codeMatch[1].toUpperCase() : (course.course_code || rawName).toUpperCase();
    const baseName = rawName.replace(/\s*\([^)]+\)/, '').trim();

    return {
        theoryLabel: `${baseName} (${shortCode})`,
        labLabel: `${baseName} Lab (${shortCode} LAB)`
    };
}

// WT Lab: Separate days per batch (other batch free)
function isWtCourse(course) {
    const code = (course.course_code || '').toUpperCase();
    const name = (course.course_name || '').toUpperCase();
    return code.includes('207') || name.includes('WEB TECH') || /\bWT\b/.test(name);
}

// SE Lab: Both batches together at the same time (batch = 'ALL')
function isSeCourse(course) {
    const code = (course.course_code || '').toUpperCase();
    const name = (course.course_name || '').toUpperCase();
    return code.includes('206') || name.includes('SOFTWARE ENG') || /\bSE\b/.test(name);
}

function batchesConflict(batchA, batchB) {
    const a = (batchA || 'ALL').toUpperCase();
    const b = (batchB || 'ALL').toUpperCase();
    if (a === 'ALL' || b === 'ALL') return true;
    return a === b;
}

function scoreCandidateSlot(occupancy, targetCohort, day, win, facultyIds, matchingPref, usedDaysForThisTask, preferredRoomName = null, roomName = '') {
    let score = 0;
    const sat = isSaturday(day);

    // 1. Avoid 8:00 AM on Mon-Fri; anchor 8:00 AM on Saturday
    if (!sat && win.start === 480) {
        score += 9000;
    }
    if (sat && win.start === 480) {
        score -= 8000;
    }

    // 2. Strict 3:30 PM (930 mins) End-Time Target
    if (win.end > 930) {
        score += 15000;
    }

    // 3. Prevent repeating same subject on same day
    if (usedDaysForThisTask.has(day)) {
        score += 30000;
    }

    // 4. Prevent same faculty teaching more than once per day in this cohort
    const sameDayCohortEntries = occupancy.filter(e => e.academic_day === day && e.semester === targetCohort);
    for (const fId of facultyIds) {
        const facCountToday = sameDayCohortEntries.filter(e => String(e.faculty_id) === String(fId)).length;
        if (facCountToday > 0) {
            score += 50000 * facCountToday;
        }
    }

    // 5. Eliminate middle 1-hr gaps
    const intervalMap = new Map();
    sameDayCohortEntries.forEach(e => {
        const r = parseTimeslotRange(e.timeslot);
        if (r) intervalMap.set(`${r.start}-${r.end}`, r);
    });
    intervalMap.set(`${win.start}-${win.end}`, { start: win.start, end: win.end });

    const intervals = Array.from(intervalMap.values());
    const morning = intervals.filter(r => r.end <= 810).sort((a, b) => a.start - b.start);
    const afternoon = intervals.filter(r => r.start >= 810).sort((a, b) => a.start - b.start);

    if (morning.length > 0) {
        if (sat && morning[0].start > 480) {
            score += 25000;
        } else if (!sat && morning[0].start > 540) {
            score += 18000;
        }

        for (let i = 0; i < morning.length - 1; i++) {
            const gapMins = morning[i + 1].start - morning[i].end;
            if (gapMins >= 60) {
                score += 25000;
            } else {
                score -= 80;
            }
        }
    }

    if (afternoon.length > 0) {
        if (afternoon[0].start > 810) {
            score += 25000;
        }
        for (let i = 0; i < afternoon.length - 1; i++) {
            const gapMins = afternoon[i + 1].start - afternoon[i].end;
            if (gapMins >= 60) {
                score += 25000;
            } else {
                score -= 80;
            }
        }

        if (!sat && morning.length < 3) {
            score += 250;
        }
    }

    if (preferredRoomName && roomName === preferredRoomName) {
        score -= 25;
    }

    if (matchingPref) {
        const prefRange = parseTimeslotRange(matchingPref.preferred_timeslot);
        if (prefRange && rangesOverlap(win, prefRange)) {
            score -= 35;
        }
    }

    score += Math.random() * 15;
    return score;
}

function runSingleGenerationPass(otherCohortsEntries, courses, labRooms, classRooms, preferences, targetCohort) {
    const occupancy = [...otherCohortsEntries];
    const generatedRows = [];
    let totalPenalty = 0;

    const [batch1, batch2] = getBatchesForCohort(targetCohort);
    const homeClassroom = getPreferredHomeClassroom(targetCohort, classRooms);

    function hasFacultyTodayInCohort(day, facultyId) {
        return occupancy.some(entry =>
            entry.academic_day === day &&
            entry.semester === targetCohort &&
            String(entry.faculty_id) === String(facultyId)
        );
    }

    function isSlotFree(day, windowObj, roomName, facultyId, batchCode, locksWholeCohort = false, strictOnePerTeacherPerDay = true) {
        if (isHalfDayViolation(day, windowObj)) return false;

        if (strictOnePerTeacherPerDay && hasFacultyTodayInCohort(day, facultyId)) {
            return false;
        }

        return !occupancy.some(entry => {
            if (entry.academic_day !== day) return false;
            const entryRange = parseTimeslotRange(entry.timeslot);
            if (!rangesOverlap(windowObj, entryRange)) return false;

            const roomClash = entry.room_name === roomName;
            const facClash = String(entry.faculty_id) === String(facultyId);

            let cohortClash = false;
            if (entry.semester === targetCohort) {
                const existingSoloLock = Boolean(entry.solo_lock);
                if (locksWholeCohort || existingSoloLock || batchCode === 'ALL' || entry.batch === 'ALL') {
                    cohortClash = true;
                } else {
                    cohortClash = batchesConflict(batchCode, entry.batch);
                }
            }

            return roomClash || facClash || cohortClash;
        });
    }

    // Categorize labs into 3 scheduling modes:
    // 1) WT Lab: Solo batch on separate days (A1 on Day X with A2 free; A2 on Day Y with A1 free)
    // 2) SE Lab: Combined for BOTH batches at the same time (batch = 'ALL')
    // 3) DMS / DBMS / DAA / OSPP & other labs: Parallel A1 / A2 pairs
    const wtSoloLabCourses = [];
    const seCombinedLabCourses = [];
    const pairedLabCourses = [];
    const theoryTasks = [];

    for (const course of courses) {
        const theoryCount = Math.max(parseInt(course.theory_sessions, 10) || 0, 0);
        const labCount = Math.max(parseInt(course.lab_sessions, 10) || 0, 0);
        const labDur = Math.min(Math.max(parseInt(course.lab_duration_hours, 10) || 2, 1), 3);
        const labels = formatCourseLabels(course);

        if (labCount > 0) {
            if (isWtCourse(course)) {
                for (let s = 0; s < labCount; s++) {
                    wtSoloLabCourses.push({ course, subjectName: labels.labLabel, duration: labDur });
                }
            } else if (isSeCourse(course)) {
                for (let s = 0; s < labCount; s++) {
                    seCombinedLabCourses.push({ course, subjectName: labels.labLabel, duration: labDur });
                }
            } else {
                for (let s = 0; s < labCount; s++) {
                    pairedLabCourses.push({ course, subjectName: labels.labLabel, duration: labDur });
                }
            }
        }

        if (theoryCount > 0) {
            theoryTasks.push({
                course,
                subjectName: labels.theoryLabel,
                duration: 1,
                count: theoryCount
            });
        }
    }

    // STEP 1A: WT Lab on Separate Days (Batch 1 on Day X with Batch 2 free; Batch 2 on Day Y with Batch 1 free)
    for (const item of wtSoloLabCourses) {
        const usedDays = new Set();
        for (const batchCode of [batch1, batch2]) {
            for (const strictTeacher of [true, false]) {
                const candidates = [];
                for (const day of DAYS) {
                    if (usedDays.has(day)) continue;
                    for (const win of getWindowsForDay(day, item.duration)) {
                        for (const room of labRooms) {
                            if (isSlotFree(day, win, room.room_name, item.course.faculty_id, batchCode, true, strictTeacher)) {
                                const score = scoreCandidateSlot(occupancy, targetCohort, day, win, [item.course.faculty_id], null, usedDays);
                                candidates.push({ day, win, room, score });
                            }
                        }
                    }
                }

                if (candidates.length > 0) {
                    candidates.sort((a, b) => a.score - b.score);
                    const best = candidates[0];
                    totalPenalty += best.score;

                    const row = {
                        academic_day: best.day,
                        timeslot: best.win.label,
                        semester: targetCohort,
                        subject_name: item.subjectName,
                        faculty_id: item.course.faculty_id,
                        room_name: best.room.room_name,
                        duration_hours: item.duration,
                        batch: batchCode,
                        solo_lock: true,
                        status: 'draft'
                    };
                    occupancy.push(row);
                    generatedRows.push(row);
                    usedDays.add(best.day);
                    break;
                }
            }
        }
    }

    // STEP 1B: SE Lab for BOTH Batches Together at the Same Time (batch = 'ALL')
    const usedSeDays = new Set();
    for (const item of seCombinedLabCourses) {
        for (const strictTeacher of [true, false]) {
            const candidates = [];
            for (const day of DAYS) {
                if (usedSeDays.has(day)) continue;
                for (const win of getWindowsForDay(day, item.duration)) {
                    for (const room of labRooms) {
                        if (isSlotFree(day, win, room.room_name, item.course.faculty_id, 'ALL', true, strictTeacher)) {
                            const score = scoreCandidateSlot(occupancy, targetCohort, day, win, [item.course.faculty_id], null, usedSeDays);
                            candidates.push({ day, win, room, score });
                        }
                    }
                }
            }

            if (candidates.length > 0) {
                candidates.sort((a, b) => a.score - b.score);
                const best = candidates[0];
                totalPenalty += best.score;

                const row = {
                    academic_day: best.day,
                    timeslot: best.win.label,
                    semester: targetCohort,
                    subject_name: item.subjectName,
                    faculty_id: item.course.faculty_id,
                    room_name: best.room.room_name,
                    duration_hours: item.duration,
                    batch: 'ALL',
                    solo_lock: false,
                    status: 'draft'
                };
                occupancy.push(row);
                generatedRows.push(row);
                usedSeDays.add(best.day);
                break;
            }
        }
    }

    // STEP 2: DMS & All Other Labs in Parallel Batch 1 / Batch 2 Pairs
    const shuffledPaired = shuffleArray(pairedLabCourses);
    const parallelPairs = [];

    if (shuffledPaired.length >= 2) {
        if (shuffledPaired.length % 2 === 0) {
            for (let i = 0; i < shuffledPaired.length; i += 2) {
                const c1 = shuffledPaired[i];
                const c2 = shuffledPaired[i + 1];
                parallelPairs.push({ b1: c1, b2: c2 });
                parallelPairs.push({ b1: c2, b2: c1 });
            }
        } else {
            for (let i = 0; i < shuffledPaired.length; i++) {
                const c1 = shuffledPaired[i];
                const c2 = shuffledPaired[(i + 1) % shuffledPaired.length];
                parallelPairs.push({ b1: c1, b2: c2 });
            }
        }
    } else if (shuffledPaired.length === 1) {
        parallelPairs.push({ b1: shuffledPaired[0], b2: null });
        parallelPairs.push({ b1: null, b2: shuffledPaired[0] });
    }

    const usedPairDays = new Set();
    for (const pair of parallelPairs) {
        for (const strictTeacher of [true, false]) {
            const candidates = [];

            for (const day of DAYS) {
                if (usedPairDays.has(day)) continue;
                const pairDur = Math.max(pair.b1?.duration || 2, pair.b2?.duration || 2);

                for (const win of getWindowsForDay(day, pairDur)) {
                    if (pair.b1 && pair.b2 && labRooms.length >= 2 && String(pair.b1.course.faculty_id) !== String(pair.b2.course.faculty_id)) {
                        for (let r1 = 0; r1 < labRooms.length; r1++) {
                            for (let r2 = 0; r2 < labRooms.length; r2++) {
                                if (r1 === r2) continue;
                                const room1 = labRooms[r1];
                                const room2 = labRooms[r2];

                                const okB1 = isSlotFree(day, win, room1.room_name, pair.b1.course.faculty_id, batch1, false, strictTeacher);
                                const okB2 = isSlotFree(day, win, room2.room_name, pair.b2.course.faculty_id, batch2, false, strictTeacher);

                                if (okB1 && okB2) {
                                    const score = scoreCandidateSlot(
                                        occupancy,
                                        targetCohort,
                                        day,
                                        win,
                                        [pair.b1.course.faculty_id, pair.b2.course.faculty_id],
                                        null,
                                        usedPairDays
                                    );
                                    candidates.push({ day, win, room1, room2, score, pairDur });
                                }
                            }
                        }
                    } else {
                        const activeItem = pair.b1 || pair.b2;
                        const activeBatch = pair.b1 ? batch1 : batch2;
                        for (const room1 of labRooms) {
                            if (isSlotFree(day, win, room1.room_name, activeItem.course.faculty_id, activeBatch, false, strictTeacher)) {
                                const score = scoreCandidateSlot(occupancy, targetCohort, day, win, [activeItem.course.faculty_id], null, usedPairDays);
                                candidates.push({ day, win, room1, room2: null, score, pairDur });
                            }
                        }
                    }
                }
            }

            if (candidates.length > 0) {
                candidates.sort((a, b) => a.score - b.score);
                const best = candidates[0];
                totalPenalty += best.score;

                if (pair.b1 && pair.b2 && best.room2) {
                    const rowB1 = {
                        academic_day: best.day,
                        timeslot: best.win.label,
                        semester: targetCohort,
                        subject_name: pair.b1.subjectName,
                        faculty_id: pair.b1.course.faculty_id,
                        room_name: best.room1.room_name,
                        duration_hours: best.pairDur,
                        batch: batch1,
                        solo_lock: false,
                        status: 'draft'
                    };
                    const rowB2 = {
                        academic_day: best.day,
                        timeslot: best.win.label,
                        semester: targetCohort,
                        subject_name: pair.b2.subjectName,
                        faculty_id: pair.b2.course.faculty_id,
                        room_name: best.room2.room_name,
                        duration_hours: best.pairDur,
                        batch: batch2,
                        solo_lock: false,
                        status: 'draft'
                    };
                    occupancy.push(rowB1, rowB2);
                    generatedRows.push(rowB1, rowB2);
                } else {
                    const activeItem = pair.b1 || pair.b2;
                    const activeBatch = pair.b1 ? batch1 : batch2;
                    const row = {
                        academic_day: best.day,
                        timeslot: best.win.label,
                        semester: targetCohort,
                        subject_name: activeItem.subjectName,
                        faculty_id: activeItem.course.faculty_id,
                        room_name: best.room1.room_name,
                        duration_hours: best.pairDur,
                        batch: activeBatch,
                        solo_lock: false,
                        status: 'draft'
                    };
                    occupancy.push(row);
                    generatedRows.push(row);
                }
                usedPairDays.add(best.day);
                break;
            }
        }
    }

    // STEP 3: Shared Theory Classes (batch = 'ALL')
    for (const task of shuffleArray(theoryTasks)) {
        const { course, subjectName, count } = task;
        const matchingPref = preferences.find(p =>
            String(p.user_id) === String(course.faculty_id) &&
            (course.course_code.toUpperCase().includes(p.course_code.toUpperCase()) ||
             course.course_name.toUpperCase().includes(p.course_code.toUpperCase()))
        );

        const usedDaysForSubject = new Set();

        for (let s = 0; s < count; s++) {
            for (const strictTeacher of [true, false]) {
                const candidates = [];

                for (const day of DAYS) {
                    if (usedDaysForSubject.has(day)) continue;
                    for (const win of getWindowsForDay(day, 1)) {
                        for (const room of classRooms) {
                            if (isSlotFree(day, win, room.room_name, course.faculty_id, 'ALL', false, strictTeacher)) {
                                const score = scoreCandidateSlot(
                                    occupancy,
                                    targetCohort,
                                    day,
                                    win,
                                    [course.faculty_id],
                                    matchingPref,
                                    usedDaysForSubject,
                                    homeClassroom ? homeClassroom.room_name : null,
                                    room.room_name
                                );
                                candidates.push({ day, win, room, score });
                            }
                        }
                    }
                }

                if (candidates.length > 0) {
                    candidates.sort((a, b) => a.score - b.score);
                    const best = candidates[0];
                    totalPenalty += best.score;

                    const row = {
                        academic_day: best.day,
                        timeslot: best.win.label,
                        semester: targetCohort,
                        subject_name: subjectName,
                        faculty_id: course.faculty_id,
                        room_name: best.room.room_name,
                        duration_hours: 1,
                        batch: 'ALL',
                        solo_lock: false,
                        status: 'draft'
                    };
                    occupancy.push(row);
                    generatedRows.push(row);
                    usedDaysForSubject.add(best.day);
                    break;
                }
            }
        }
    }

    return { rows: generatedRows, totalPenalty };
}

async function autoGenerateCohortSchedule(targetCohort) {
    const pDb = db.promise();

    await pDb.query("DELETE FROM timetable_entries WHERE semester = ?", [targetCohort]);

    const [otherCohortsEntries] = await pDb.query(
        "SELECT * FROM timetable_entries WHERE semester != ? AND subject_name NOT LIKE '[Guest Lecture]%' AND room_name != 'MAIN-AUD'",
        [targetCohort]
    );

    let [courses] = await pDb.query("SELECT * FROM courses WHERE semester = ? ORDER BY course_code ASC", [targetCohort]);
    if (!courses || courses.length === 0) {
        const baseSem = targetCohort.includes('3') ? '3rd Sem CS-AI' : '5th Sem CS-AI';
        const [fallbackCourses] = await pDb.query("SELECT * FROM courses WHERE semester LIKE ? ORDER BY course_code ASC", [`${baseSem}%`]);
        courses = fallbackCourses;
    }

    if (!courses || courses.length === 0) {
        return { count: 0, message: `No courses configured for ${targetCohort}. Configure courses in "Courses (T-L-S) & Rooms" first.` };
    }

    const [rooms] = await pDb.query("SELECT * FROM rooms WHERE room_type != 'Auditorium'");
    const [preferences] = await pDb.query("SELECT * FROM faculty_preferences");

    const labRooms = rooms.filter(r => r.room_type === 'Lab');
    const classRooms = rooms.filter(r => r.room_type === 'Classroom');

    let bestAttempt = null;
    for (let attempt = 0; attempt < 40; attempt++) {
        const resAttempt = runSingleGenerationPass(
            otherCohortsEntries,
            courses,
            labRooms.length > 0 ? labRooms : rooms,
            classRooms.length > 0 ? classRooms : rooms,
            preferences,
            targetCohort
        );

        if (!bestAttempt) {
            bestAttempt = resAttempt;
        } else if (resAttempt.rows.length > bestAttempt.rows.length) {
            bestAttempt = resAttempt;
        } else if (resAttempt.rows.length === bestAttempt.rows.length && resAttempt.totalPenalty < bestAttempt.totalPenalty) {
            bestAttempt = resAttempt;
        }
    }

    const generatedRows = bestAttempt ? bestAttempt.rows : [];

    for (const row of generatedRows) {
        await pDb.query(
            `INSERT INTO timetable_entries (academic_day, timeslot, semester, subject_name, faculty_id, room_name, duration_hours, batch, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft')`,
            [row.academic_day, row.timeslot, row.semester, row.subject_name, row.faculty_id, row.room_name, row.duration_hours, row.batch]
        );
    }

    const [b1, b2] = getBatchesForCohort(targetCohort);
    return {
        count: generatedRows.length,
        message: `Generated ${generatedRows.length} clash-free sessions for ${targetCohort} (SE Lab combined for both ${b1} & ${b2}; WT Lab on separate days; DMS/other labs paired). Review below and click "Okay — Publish" or "Generate Once More".`
    };
}

// GET: Display Timetable Page
router.get('/', (req, res) => {
    renderTimetable(req, res);
});

// POST: Acknowledge Faculty Guest Lecture Notification
router.post('/notifications/ack/:id', (req, res) => {
    const notifId = req.params.id;
    const userId = req.session.user.user_id;
    db.query('UPDATE notifications SET is_read = 1 WHERE notif_id = ? AND user_id = ?', [notifId, userId], () => {
        res.redirect('/timetable');
    });
});

// POST: Auto-Generate Timetable for Selected Cohort
router.post('/generate', requireRole('admin'), async (req, res) => {
    const targetCohort = req.body.semester || '3rd Sem CS-AI (Div A)';
    try {
        const result = await autoGenerateCohortSchedule(targetCohort);
        if (result.count === 0) {
            return renderTimetable(req, res, result.message);
        }
        return renderTimetable(req, res, null, result.message);
    } catch (err) {
        console.error('Auto-generation error:', err);
        return renderTimetable(req, res, 'Error generating timetable: ' + err.message);
    }
});

// POST: Auto-Generate Both Div A & Div B for the Active Semester
router.post('/generate-both', requireRole('admin'), async (req, res) => {
    const baseSem = req.body.base_semester || '3rd Sem CS-AI';
    const divA = `${baseSem} (Div A)`;
    const divB = `${baseSem} (Div B)`;

    try {
        const resA = await autoGenerateCohortSchedule(divA);
        const resB = await autoGenerateCohortSchedule(divB);
        return renderTimetable(
            req,
            res,
            null,
            `Generated both ${divA} (${resA.count} sessions) and ${divB} (${resB.count} sessions) with zero cross-division room or faculty clashes!`
        );
    } catch (err) {
        console.error('Dual-division generation error:', err);
        return renderTimetable(req, res, 'Error generating Div A & Div B: ' + err.message);
    }
});

// POST: Regenerate Timetable Once More
router.post('/regenerate', requireRole('admin'), async (req, res) => {
    const targetCohort = req.body.semester || '3rd Sem CS-AI (Div A)';
    try {
        const result = await autoGenerateCohortSchedule(targetCohort);
        return renderTimetable(req, res, null, `Regenerated once more! ${result.message}`);
    } catch (err) {
        console.error('Regeneration error:', err);
        return renderTimetable(req, res, 'Error regenerating timetable: ' + err.message);
    }
});

// POST: Approve & Publish Generated Draft Timetable
router.post('/publish', requireRole('admin'), (req, res) => {
    const targetCohort = req.body.semester || '3rd Sem CS-AI (Div A)';

    db.query(
        "UPDATE timetable_entries SET status = 'published' WHERE status = 'draft' AND semester = ?",
        [targetCohort],
        (err) => {
            if (err) return renderTimetable(req, res, 'Failed to publish timetable.');
            renderTimetable(req, res, null, `Timetable for ${targetCohort} is now PUBLISHED for the whole semester!`);
        }
    );
});

// POST: Discard Unapproved Draft
router.post('/discard-draft', requireRole('admin'), (req, res) => {
    const targetCohort = req.body.semester || '3rd Sem CS-AI (Div A)';

    db.query(
        "DELETE FROM timetable_entries WHERE status = 'draft' AND semester = ?",
        [targetCohort],
        (err) => {
            if (err) return renderTimetable(req, res, 'Failed to discard draft.');
            renderTimetable(req, res, null, `Draft timetable for ${targetCohort} discarded.`);
        }
    );
});

// POST: Manual Slot Allocation
router.post('/', requireRole('admin'), (req, res) => {
    const { academic_day, timeslot, duration_hours, batch, semester, subject_name, faculty_id, room_name } = req.body;
    const cohort = semester || '3rd Sem CS-AI (Div A)';
    const [b1] = getBatchesForCohort(cohort);
    const dur = Math.min(Math.max(parseInt(duration_hours, 10) || 1, 1), 3);
    const isSeLab = subject_name.toUpperCase().includes('SE LAB');
    const chosenBatch = (batch || (dur > 1 && !isSeLab ? b1 : 'ALL')).toUpperCase();

    const finalTimeslot = buildTimeslotForDuration(timeslot, dur, academic_day);
    if (!finalTimeslot) {
        return renderTimetable(
            req,
            res,
            `Invalid Duration Window! A ${dur}-hour session cannot start at ${timeslot} on ${academic_day} (would cross Lunch Break on weekdays or exceed 01:30 PM on Saturday).`
        );
    }

    const newRange = parseTimeslotRange(finalTimeslot);

    if (isHalfDayViolation(academic_day, newRange)) {
        return renderTimetable(
            req,
            res,
            `Saturday Half-Day Policy! Saturday classes must end at or before 01:30 PM. "${finalTimeslot}" crosses 01:30 PM.`
        );
    }

    db.query('SELECT te.*, u.name AS faculty_name FROM timetable_entries te JOIN users u ON te.faculty_id = u.user_id WHERE te.subject_name NOT LIKE "[Guest Lecture]%" AND te.room_name != "MAIN-AUD"', (err, allEntries) => {
        if (err) return renderTimetable(req, res, 'Database error verifying schedule conflicts.');

        const dayEntries = (allEntries || []).filter(e => e.academic_day === academic_day);
        const alternatives = suggestAlternativeSlots(allEntries || [], academic_day, dur, room_name, faculty_id, cohort);
        const altHint = alternatives.length > 0
            ? ` Suggested free ${dur}-hr slot(s) on ${academic_day}: ${alternatives.join(', ')}.`
            : ` No other ${dur}-hr slots are free on ${academic_day}.`;

        const roomClash = dayEntries.find(e => e.room_name === room_name && rangesOverlap(newRange, parseTimeslotRange(e.timeslot)));
        if (roomClash) {
            return renderTimetable(
                req,
                res,
                `Room Clash! ${room_name} is already occupied by ${roomClash.semester} — "${roomClash.subject_name}" (${roomClash.batch || 'ALL'}) during ${roomClash.timeslot}.${altHint}`
            );
        }

        const facTimeClash = dayEntries.find(e => String(e.faculty_id) === String(faculty_id) && rangesOverlap(newRange, parseTimeslotRange(e.timeslot)));
        if (facTimeClash) {
            return renderTimetable(
                req,
                res,
                `Faculty Clash! ${facTimeClash.faculty_name} is already teaching ${facTimeClash.semester} — "${facTimeClash.subject_name}" (${facTimeClash.batch || 'ALL'}) during ${facTimeClash.timeslot}.${altHint}`
            );
        }

        const facSameDayCohort = dayEntries.find(e => e.semester === cohort && String(e.faculty_id) === String(faculty_id));
        if (facSameDayCohort) {
            return renderTimetable(
                req,
                res,
                `Faculty Workload Rule! ${facSameDayCohort.faculty_name} is already scheduled on ${academic_day} for ${cohort} ("${facSameDayCohort.subject_name}"). Choose a different day.`
            );
        }

        const isWtEntry = subject_name.toUpperCase().includes('WT LAB');
        const cohortClash = dayEntries.find(e => {
            if (e.semester !== cohort || !rangesOverlap(newRange, parseTimeslotRange(e.timeslot))) return false;
            const existingIsWt = (e.subject_name || '').toUpperCase().includes('WT LAB');
            if (isWtEntry || existingIsWt) return true;
            return batchesConflict(chosenBatch, e.batch);
        });
        if (cohortClash) {
            return renderTimetable(
                req,
                res,
                `Batch Schedule Clash! Batch ${chosenBatch} (${cohort}) conflicts with "${cohortClash.subject_name}" (${cohortClash.batch || 'ALL'}) during ${cohortClash.timeslot}.${altHint}`
            );
        }

        const insertSql = `
            INSERT INTO timetable_entries (academic_day, timeslot, semester, subject_name, faculty_id, room_name, duration_hours, batch, status) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'published')
        `;
        db.query(insertSql, [academic_day, finalTimeslot, cohort, subject_name, faculty_id, room_name, dur, chosenBatch], (insertErr) => {
            if (insertErr) return renderTimetable(req, res, 'Failed to allocate timetable slot: ' + insertErr.message);
            renderTimetable(
                req,
                res,
                null,
                `Successfully allocated ${subject_name} [Batch: ${chosenBatch}, ${dur} hr${dur > 1 ? 's' : ''}] for ${cohort} in ${room_name} on ${academic_day} (${finalTimeslot})!`
            );
        });
    });
});

// POST: Delete Timetable Entry
router.post('/delete/:id', requireRole('admin'), (req, res) => {
    db.query('DELETE FROM timetable_entries WHERE entry_id = ?', [req.params.id], (err) => {
        if (err) console.error('Error deleting timetable entry:', err);
        res.redirect('/timetable');
    });
});

router.autoGenerateCohortSchedule = autoGenerateCohortSchedule;
module.exports = router;