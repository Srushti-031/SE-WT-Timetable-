CREATE DATABASE IF NOT EXISTS university_timetable;
USE university_timetable;

-- ====================================================================
-- 1. EP-01: Shared Users & Authentication
-- ====================================================================
CREATE TABLE IF NOT EXISTS users (
    user_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    role ENUM('admin', 'faculty') NOT NULL DEFAULT 'faculty',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ====================================================================
-- 2. EP-02 (US-03): Faculty Course & Timing Preferences
-- ====================================================================
CREATE TABLE IF NOT EXISTS faculty_preferences (
    pref_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    course_code VARCHAR(50) NOT NULL,
    preferred_timeslot VARCHAR(50) NOT NULL,
    room_type VARCHAR(50) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

-- ====================================================================
-- 3. EP-02 (US-04): Auditorium Bookings (MAIN-AUD)
-- The UNIQUE KEY enforces conflict prevention at the database level
-- ====================================================================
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

-- ====================================================================
-- 4. EP-02 (US-05 & US-06): Master Academic Timetable Allocations
-- UNIQUE KEY constraints prevent room double-booking & faculty overlap
-- ====================================================================
CREATE TABLE IF NOT EXISTS timetable_entries (
    entry_id INT AUTO_INCREMENT PRIMARY KEY,
    academic_day ENUM('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday') NOT NULL,
    timeslot VARCHAR(50) NOT NULL,
    subject_name VARCHAR(100) NOT NULL,
    faculty_id INT NOT NULL,
    room_name VARCHAR(50) NOT NULL,
    semester VARCHAR(20) DEFAULT '3rd Sem CS-AI',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (faculty_id) REFERENCES users(user_id) ON DELETE CASCADE,
    UNIQUE KEY uq_room_clash (academic_day, timeslot, room_name),
    UNIQUE KEY uq_faculty_clash (academic_day, timeslot, faculty_id)
);

-- ====================================================================
-- 5. Seed Users for Immediate Testing
-- Passwords:
--   admin@kletech.ac.in   -> admin123
--   faculty accounts      -> faculty123
-- ====================================================================
INSERT INTO users (name, email, password, role) VALUES 
('Admin Coordinator', 'admin@kletech.ac.in', '$2b$10$w8Pj4qU4i02c/2Fq9v0Gv.qAeeh4e61yN05G5kQYt9yH9M7B/L7iq', 'admin'),
('Prof. Arundhati', 'arundhati@kletech.ac.in', '$2b$10$Q7y0v9m9l4a7P9m8Q2P6/.j0x1/qXkZ6o3XvGf9nKjQzW/Z.iFv4a', 'faculty'),
('Prof. Maheshgowda', 'maheshgowda@kletech.ac.in', '$2b$10$Q7y0v9m9l4a7P9m8Q2P6/.j0x1/qXkZ6o3XvGf9nKjQzW/Z.iFv4a', 'faculty'),
('Prof. Malikarjun', 'malikarjun@kletech.ac.in', '$2b$10$Q7y0v9m9l4a7P9m8Q2P6/.j0x1/qXkZ6o3XvGf9nKjQzW/Z.iFv4a', 'faculty')
ON DUPLICATE KEY UPDATE email=email;