CREATE DATABASE IF NOT EXISTS university_timetable;
USE university_timetable;

-- 1. Users Table (Admin & Faculty)
CREATE TABLE IF NOT EXISTS users (
    user_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    role ENUM('admin', 'faculty') NOT NULL DEFAULT 'faculty',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Faculty Preferences Table
CREATE TABLE IF NOT EXISTS faculty_preferences (
    pref_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    course_code VARCHAR(50) NOT NULL,
    preferred_timeslot VARCHAR(50) NOT NULL,
    room_type VARCHAR(50) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

-- 3. Auditorium Bookings Table (MAIN-AUD Double-Booking Protection)
CREATE TABLE IF NOT EXISTS auditorium_bookings (
    booking_id INT AUTO_INCREMENT PRIMARY KEY,
    room_id VARCHAR(50) NOT NULL DEFAULT 'MAIN-AUD',
    event_name VARCHAR(150) NOT NULL,
    booking_date DATE NOT NULL,
    timeslot VARCHAR(50) NOT NULL,
    booked_by_id INT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (booked_by_id) REFERENCES users(user_id) ON DELETE CASCADE,
    UNIQUE KEY uq_auditorium_slot (room_id, booking_date, timeslot)
);

-- 4. Courses & L-T-P-S Credit Distribution Table (Div A & Div B, 3rd & 5th Sem)
CREATE TABLE IF NOT EXISTS courses (
    course_id INT AUTO_INCREMENT PRIMARY KEY,
    course_code VARCHAR(30) NOT NULL,
    course_name VARCHAR(150) NOT NULL,
    semester VARCHAR(50) NOT NULL DEFAULT '3rd Sem CS-AI (Div A)',
    course_type ENUM('Theory', 'Lab') NOT NULL DEFAULT 'Theory',
    duration_hours INT NOT NULL DEFAULT 1,
    sessions_per_week INT NOT NULL DEFAULT 2,
    theory_sessions INT NOT NULL DEFAULT 3,
    tutorial_sessions INT NOT NULL DEFAULT 0,
    lab_sessions INT NOT NULL DEFAULT 0,
    self_study_credits INT NOT NULL DEFAULT 0,
    lab_duration_hours INT NOT NULL DEFAULT 2,
    faculty_id INT NOT NULL,
    required_room_type VARCHAR(30) NOT NULL DEFAULT 'Classroom',
    FOREIGN KEY (faculty_id) REFERENCES users(user_id) ON DELETE CASCADE
);

-- 5. Classroom & Laboratory Inventory Table
CREATE TABLE IF NOT EXISTS rooms (
    room_id INT AUTO_INCREMENT PRIMARY KEY,
    room_name VARCHAR(100) UNIQUE NOT NULL,
    room_type ENUM('Classroom', 'Lab', 'Auditorium') NOT NULL DEFAULT 'Classroom',
    capacity INT NOT NULL DEFAULT 60,
    facilities VARCHAR(200) DEFAULT 'Projector, Whiteboard, Wi-Fi'
);

-- 6. Fixed Semester Timetable Entries Table (Batch ALL / A1 / A2 / B1 / B2 & Draft Review)
CREATE TABLE IF NOT EXISTS timetable_entries (
    entry_id INT AUTO_INCREMENT PRIMARY KEY,
    academic_day ENUM('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday') NOT NULL,
    timeslot VARCHAR(50) NOT NULL,
    subject_name VARCHAR(180) NOT NULL,
    faculty_id INT NOT NULL,
    room_name VARCHAR(100) NOT NULL,
    semester VARCHAR(50) DEFAULT '3rd Sem CS-AI (Div A)',
    duration_hours INT NOT NULL DEFAULT 1,
    batch VARCHAR(10) NOT NULL DEFAULT 'ALL',
    status ENUM('draft', 'published') NOT NULL DEFAULT 'published',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (faculty_id) REFERENCES users(user_id) ON DELETE CASCADE
);

-- 7. Guest Lecture Requests Table (Separate from Master Timetable)
CREATE TABLE IF NOT EXISTS guest_requests (
    request_id INT AUTO_INCREMENT PRIMARY KEY,
    requested_by_id INT NOT NULL,
    speaker_name VARCHAR(100) NOT NULL,
    organization VARCHAR(100) NOT NULL,
    topic VARCHAR(200) NOT NULL,
    semester VARCHAR(50) NOT NULL,
    academic_day VARCHAR(20) NOT NULL,
    timeslot VARCHAR(50) NOT NULL,
    room_name VARCHAR(100) NOT NULL,
    status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (requested_by_id) REFERENCES users(user_id) ON DELETE CASCADE
);

-- 8. Faculty Notifications Table (Guest Lecture Notices & Acknowledgment Tracking)
CREATE TABLE IF NOT EXISTS notifications (
    notif_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    message TEXT NOT NULL,
    entry_id INT NULL,
    proposed_day VARCHAR(20) NULL,
    proposed_slot VARCHAR(50) NULL,
    status VARCHAR(20) DEFAULT 'info',
    is_read TINYINT(1) DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);