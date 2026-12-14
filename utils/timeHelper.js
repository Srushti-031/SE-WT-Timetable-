// Standard 1-hour slots
const BASE_SLOTS = [
    { label: "08:00 AM - 09:00 AM", start: 480, end: 540 },
    { label: "09:00 AM - 10:00 AM", start: 540, end: 600 },
    { label: "10:15 AM - 11:15 AM", start: 615, end: 675 },
    { label: "11:15 AM - 12:15 PM", start: 675, end: 735 },
    { label: "12:30 PM - 01:30 PM", start: 750, end: 810 },
    { label: "01:30 PM - 02:30 PM", start: 810, end: 870 },
    { label: "02:30 PM - 03:30 PM", start: 870, end: 930 },
    { label: "03:45 PM - 04:45 PM", start: 945, end: 1005 }
];

// Weekday (Mon-Fri) valid contiguous blocks (respects 12:30-01:30 Lunch Break)
const DURATION_WINDOWS = {
    1: [
        { label: "08:00 AM - 09:00 AM", start: 480, end: 540 },
        { label: "09:00 AM - 10:00 AM", start: 540, end: 600 },
        { label: "10:15 AM - 11:15 AM", start: 615, end: 675 },
        { label: "11:15 AM - 12:15 PM", start: 675, end: 735 },
        { label: "01:30 PM - 02:30 PM", start: 810, end: 870 },
        { label: "02:30 PM - 03:30 PM", start: 870, end: 930 },
        { label: "03:45 PM - 04:45 PM", start: 945, end: 1005 }
    ],
    2: [
        { label: "08:00 AM - 10:00 AM", start: 480, end: 600 },
        { label: "10:15 AM - 12:15 PM", start: 615, end: 735 },
        { label: "01:30 PM - 03:30 PM", start: 810, end: 930 }
    ],
    3: [
        { label: "09:00 AM - 12:15 PM", start: 540, end: 735 },
        { label: "01:30 PM - 04:45 PM", start: 810, end: 1005 }
    ]
};

// Saturday Half-Day windows (All sessions end at or before 01:30 PM / 810 mins)
const SATURDAY_WINDOWS = {
    1: [
        { label: "08:00 AM - 09:00 AM", start: 480, end: 540 },
        { label: "09:00 AM - 10:00 AM", start: 540, end: 600 },
        { label: "10:15 AM - 11:15 AM", start: 615, end: 675 },
        { label: "11:15 AM - 12:15 PM", start: 675, end: 735 },
        { label: "12:30 PM - 01:30 PM", start: 750, end: 810 }
    ],
    2: [
        { label: "08:00 AM - 10:00 AM", start: 480, end: 600 },
        { label: "10:15 AM - 12:15 PM", start: 615, end: 735 },
        { label: "11:15 AM - 01:30 PM", start: 675, end: 810 }
    ],
    3: [
        { label: "09:00 AM - 12:15 PM", start: 540, end: 735 },
        { label: "10:15 AM - 01:30 PM", start: 615, end: 810 }
    ]
};

const SATURDAY_MAX_END_MINUTES = 810;

function isSaturday(day) {
    return String(day || '').trim().toLowerCase() === 'saturday';
}

function isHalfDayViolation(day, range) {
    if (!isSaturday(day) || !range) return false;
    return range.end > SATURDAY_MAX_END_MINUTES;
}

function getWindowsForDay(day, durationHours) {
    const dur = Math.min(Math.max(parseInt(durationHours, 10) || 1, 1), 3);
    if (isSaturday(day)) {
        return SATURDAY_WINDOWS[dur] || SATURDAY_WINDOWS[1];
    }
    return DURATION_WINDOWS[dur] || DURATION_WINDOWS[1];
}

function timeStrToMinutes(timeStr) {
    const clean = timeStr.trim();
    const match = clean.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (!match) return null;
    let hours = parseInt(match[1], 10);
    const mins = parseInt(match[2], 10);
    const meridiem = match[3].toUpperCase();

    if (meridiem === 'PM' && hours !== 12) hours += 12;
    if (meridiem === 'AM' && hours === 12) hours = 0;
    return hours * 60 + mins;
}

function parseTimeslotRange(slotLabel) {
    if (!slotLabel || !slotLabel.includes('-')) return null;
    const parts = slotLabel.split('-');
    const start = timeStrToMinutes(parts[0]);
    const end = timeStrToMinutes(parts[1]);
    if (start === null || end === null) return null;
    return { start, end };
}

function rangesOverlap(rangeA, rangeB) {
    if (!rangeA || !rangeB) return false;
    return rangeA.start < rangeB.end && rangeB.start < rangeA.end;
}

function buildTimeslotForDuration(startSlotLabel, durationHours, day = '') {
    const dur = parseInt(durationHours, 10) || 1;
    const sat = isSaturday(day);

    if (dur === 1) {
        if (!sat && startSlotLabel.startsWith('12:30')) return null;
        return startSlotLabel;
    }

    const startRange = parseTimeslotRange(startSlotLabel);
    if (!startRange) return null;

    if (dur === 2) {
        if (startRange.start === 480) return "08:00 AM - 10:00 AM";
        if (startRange.start === 540) return "09:00 AM - 11:15 AM";
        if (startRange.start === 615) return "10:15 AM - 12:15 PM";
        if (sat && startRange.start === 675) return "11:15 AM - 01:30 PM";
        if (!sat && startRange.start === 810) return "01:30 PM - 03:30 PM";
        if (!sat && startRange.start === 870) return "02:30 PM - 04:45 PM";
        return null;
    }

    if (dur === 3) {
        if (startRange.start === 480) return "08:00 AM - 11:15 AM";
        if (startRange.start === 540) return "09:00 AM - 12:15 PM";
        if (sat && startRange.start === 615) return "10:15 AM - 01:30 PM";
        if (!sat && startRange.start === 810) return "01:30 PM - 04:45 PM";
        return null;
    }

    return null;
}

function suggestAlternativeSlots(existingEntries, day, durationHours, roomName, facultyId, targetCohort) {
    const candidates = getWindowsForDay(day, durationHours);
    const dayEntries = existingEntries.filter(e => e.academic_day === day);

    const freeLabels = [];
    for (const cand of candidates) {
        const hasConflict = dayEntries.some(entry => {
            const entryRange = parseTimeslotRange(entry.timeslot);
            if (!rangesOverlap(cand, entryRange)) return false;

            const roomMatch = entry.room_name === roomName;
            const facMatch = String(entry.faculty_id) === String(facultyId);
            const cohortMatch = entry.semester === targetCohort;

            return roomMatch || facMatch || cohortMatch;
        });

        if (!hasConflict) {
            freeLabels.push(cand.label);
        }
    }
    return freeLabels;
}

module.exports = {
    BASE_SLOTS,
    DURATION_WINDOWS,
    SATURDAY_WINDOWS,
    SATURDAY_MAX_END_MINUTES,
    isSaturday,
    isHalfDayViolation,
    getWindowsForDay,
    parseTimeslotRange,
    rangesOverlap,
    buildTimeslotForDuration,
    suggestAlternativeSlots
};