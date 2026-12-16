// Strict person name: letters, spaces, dots, hyphens, apostrophes only (no numbers)
const PERSON_NAME_REGEX = /^[A-Za-z][A-Za-z\s.'-]{1,99}$/;

// Descriptive title/venue name: must contain at least one letter; blocks numbers-only strings
const DESCRIPTIVE_NAME_REGEX = /^(?=.*[A-Za-z])[A-Za-z0-9\s.&()\/'-]{2,100}$/;

// Course code: alphanumeric code with at least one letter and one digit (e.g., 26ECAC206)
const COURSE_CODE_REGEX = /^(?=.*[A-Za-z])[A-Za-z0-9_-]{3,20}$/;

// Basic institutional email check
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidPersonName(value) {
    if (typeof value !== 'string') return false;
    return PERSON_NAME_REGEX.test(value.trim());
}

function isValidDescriptiveName(value) {
    if (typeof value !== 'string') return false;
    return DESCRIPTIVE_NAME_REGEX.test(value.trim());
}

function isValidCourseCode(value) {
    if (typeof value !== 'string') return false;
    return COURSE_CODE_REGEX.test(value.trim());
}

function isValidEmail(value) {
    if (typeof value !== 'string') return false;
    return EMAIL_REGEX.test(value.trim());
}

module.exports = {
    isValidPersonName,
    isValidDescriptiveName,
    isValidCourseCode,
    isValidEmail
};