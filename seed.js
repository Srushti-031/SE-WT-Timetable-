require('dotenv').config();
const bcrypt = require('bcrypt');
const db = require('./config/db');

async function setupAndSeed() {
    try {
        console.log('Creating database tables...');

        // 1. Users table
        await db.promise().query(`
            CREATE TABLE IF NOT EXISTS users (
                user_id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                email VARCHAR(100) UNIQUE NOT NULL,
                password VARCHAR(255) NOT NULL,
                role ENUM('admin', 'faculty') NOT NULL DEFAULT 'faculty',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        // 2. Faculty preferences
        await db.promise().query(`
            CREATE TABLE IF NOT EXISTS faculty_preferences (
                pref_id INT AUTO_INCREMENT PRIMARY KEY,
                user_id INT NOT NULL,
                course_code VARCHAR(50) NOT NULL,
                preferred_timeslot VARCHAR(50) NOT NULL,
                room_type VARCHAR(50) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
            )
        `);

        // 3. Auditorium bookings
        await db.promise().query(`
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
            )
        `);

        // 4. Timetable entries
        await db.promise().query(`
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
            )
        `);

        // Hash passwords directly
        const adminPass = await bcrypt.hash('admin123', 10);
        const facultyPass = await bcrypt.hash('faculty123', 10);

        console.log('Seeding default accounts...');

        await db.promise().query(`
            INSERT INTO users (name, email, password, role) VALUES 
            ('Admin Coordinator', 'admin@kletech.ac.in', ?, 'admin'),
            ('Prof. Arundhati', 'arundhati@kletech.ac.in', ?, 'faculty'),
            ('Prof. Maheshgowda', 'maheshgowda@kletech.ac.in', ?, 'faculty'),
            ('Prof. Malikarjun', 'malikarjun@kletech.ac.in', ?, 'faculty')
            ON DUPLICATE KEY UPDATE password = VALUES(password)
        `, [adminPass, facultyPass, facultyPass, facultyPass]);

        console.log('✓ Database tables and accounts initialized successfully!');
        process.exit(0);

    } catch (err) {
        console.error('Error seeding database:', err.message);
        process.exit(1);
    }
}

setupAndSeed();