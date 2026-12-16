require('dotenv').config();
const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');

async function setupAndSeed() {
    let pDb;
    try {
        const dbName = process.env.DB_NAME || 'university_timetable';
        const useSsl = process.env.DB_SSL === 'true';

        pDb = await mysql.createConnection({
            host: process.env.DB_HOST || 'localhost',
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD || '1507',
            port: parseInt(process.env.DB_PORT, 10) || 3306,
            allowPublicKeyRetrieval: true,
            ssl: useSsl ? { minVersion: 'TLSv1.2', rejectUnauthorized: false } : false
        });

        await pDb.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\``);
        await pDb.query(`USE \`${dbName}\``);

        console.log('Creating and verifying database tables...');

        await pDb.query(`
            CREATE TABLE IF NOT EXISTS users (
                user_id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                email VARCHAR(100) UNIQUE NOT NULL,
                password VARCHAR(255) NOT NULL,
                role ENUM('admin', 'faculty') NOT NULL DEFAULT 'faculty',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        await pDb.query(`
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

        await pDb.query(`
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

        await pDb.query(`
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
            )
        `);

        await pDb.query(`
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
            )
        `);

        await pDb.query(`
            CREATE TABLE IF NOT EXISTS rooms (
                room_id INT AUTO_INCREMENT PRIMARY KEY,
                room_name VARCHAR(100) UNIQUE NOT NULL,
                room_type ENUM('Classroom', 'Lab', 'Auditorium') NOT NULL DEFAULT 'Classroom',
                capacity INT NOT NULL DEFAULT 60,
                facilities VARCHAR(200) DEFAULT 'Projector, Whiteboard, Wi-Fi'
            )
        `);

        await pDb.query(`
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
            )
        `);

        await pDb.query(`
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
            )
        `);

        // Upgrade existing tables if created prior to L-T-P-S migration
        await pDb.query("ALTER TABLE courses MODIFY COLUMN semester VARCHAR(50) NOT NULL DEFAULT '3rd Sem CS-AI (Div A)'").catch(() => {});
        await pDb.query("ALTER TABLE courses ADD COLUMN theory_sessions INT NOT NULL DEFAULT 3").catch(() => {});
        await pDb.query("ALTER TABLE courses ADD COLUMN tutorial_sessions INT NOT NULL DEFAULT 0").catch(() => {});
        await pDb.query("ALTER TABLE courses ADD COLUMN lab_sessions INT NOT NULL DEFAULT 0").catch(() => {});
        await pDb.query("ALTER TABLE courses ADD COLUMN self_study_credits INT NOT NULL DEFAULT 0").catch(() => {});
        await pDb.query("ALTER TABLE courses ADD COLUMN lab_duration_hours INT NOT NULL DEFAULT 2").catch(() => {});
        await pDb.query("ALTER TABLE timetable_entries ADD COLUMN duration_hours INT NOT NULL DEFAULT 1").catch(() => {});
        await pDb.query("ALTER TABLE timetable_entries ADD COLUMN batch VARCHAR(10) NOT NULL DEFAULT 'ALL'").catch(() => {});
        await pDb.query("ALTER TABLE timetable_entries ADD COLUMN status ENUM('draft', 'published') NOT NULL DEFAULT 'published'").catch(() => {});
        await pDb.query("ALTER TABLE notifications ADD COLUMN is_read TINYINT(1) DEFAULT 0").catch(() => {});

        const adminPass = await bcrypt.hash('admin123', 10);
        const facultyPass = await bcrypt.hash('faculty123', 10);

        console.log('Seeding KLE Tech CS-AI faculty accounts...');
        await pDb.query(`
            INSERT INTO users (name, email, password, role) VALUES 
            ('Admin Coordinator', 'admin@kletech.ac.in', ?, 'admin'),
            ('Ms. Arundhati A', 'arundhati@kletech.ac.in', ?, 'faculty'),
            ('Mr. Maheshgouda P', 'maheshgowda@kletech.ac.in', ?, 'faculty'),
            ('Mr. Mallikarjun A', 'malikarjun@kletech.ac.in', ?, 'faculty'),
            ('Ms. Nagaratna K', 'nagratna@kletech.ac.in', ?, 'faculty'),
            ('Ms. Jyothi Patil', 'jyothi@kletech.ac.in', ?, 'faculty'),
            ('Mr. Amit K', 'amit@kletech.ac.in', ?, 'faculty')
            ON DUPLICATE KEY UPDATE name = VALUES(name), password = VALUES(password)
        `, [adminPass, facultyPass, facultyPass, facultyPass, facultyPass, facultyPass, facultyPass]);

        const [users] = await pDb.query("SELECT user_id, email FROM users WHERE role = 'faculty'");
        const byEmail = (em) => users.find(u => u.email === em)?.user_id || users[0].user_id;

        const arundhatiId = byEmail('arundhati@kletech.ac.in');
        const maheshId = byEmail('maheshgowda@kletech.ac.in');
        const mallikarjunId = byEmail('malikarjun@kletech.ac.in');
        const nagaratnaId = byEmail('nagratna@kletech.ac.in');
        const jyothiId = byEmail('jyothi@kletech.ac.in');
        const amitId = byEmail('amit@kletech.ac.in');

        await pDb.query(`
            INSERT IGNORE INTO rooms (room_name, room_type, capacity, facilities) VALUES
            ('LHC 107 (Classroom)', 'Classroom', 70, 'Smart Board, Projector, AC'),
            ('LHC 201 (Classroom)', 'Classroom', 70, 'Projector, Whiteboard, Audio'),
            ('CLH308 (Classroom)', 'Classroom', 70, 'Projector, Whiteboard'),
            ('LHC 202 (Classroom)', 'Classroom', 70, 'Smart Board, Projector'),
            ('Lab 6 (Lab)', 'Lab', 35, '35 High-Spec PCs, Ubuntu/Windows, LAN'),
            ('Lab 4 (Lab)', 'Lab', 35, '35 PCs, Database & Web Servers'),
            ('Lab 5 (Lab)', 'Lab', 35, '35 PCs, AI/ML Lab'),
            ('Lab 3 (Lab)', 'Lab', 35, '35 PCs, Systems & Networking Lab'),
            ('MAIN-AUD', 'Auditorium', 300, 'Main Auditorium, Stage, Sound System')
        `);

        await pDb.query("DELETE FROM courses");
        await pDb.query(`
            INSERT INTO courses (
                course_code, course_name, semester, course_type, duration_hours, sessions_per_week,
                theory_sessions, tutorial_sessions, lab_sessions, self_study_credits, lab_duration_hours,
                faculty_id, required_room_type
            ) VALUES
            -- 3rd Sem CS-AI (Div A)
            ('26EMAB229', 'Discrete Mathematical Structures (DMS)', '3rd Sem CS-AI (Div A)', 'Theory', 1, 4, 3, 0, 1, 1, 2, ?, 'Classroom'),
            ('26ECAC201', 'Database Management System (DBMS)', '3rd Sem CS-AI (Div A)', 'Theory', 1, 4, 3, 0, 1, 0, 2, ?, 'Classroom'),
            ('26ECAC203', 'Design and Analysis of Algorithms (DAA)', '3rd Sem CS-AI (Div A)', 'Theory', 1, 4, 3, 0, 1, 0, 2, ?, 'Classroom'),
            ('26ECAC205', 'Operating System Principles and Programming (OSPP)', '3rd Sem CS-AI (Div A)', 'Theory', 1, 4, 3, 0, 1, 1, 2, ?, 'Classroom'),
            ('26ECAC206', 'Software Engineering (SE)', '3rd Sem CS-AI (Div A)', 'Theory', 1, 4, 3, 0, 1, 1, 2, ?, 'Classroom'),
            ('26ECAC207', 'Web Technologies (WT)', '3rd Sem CS-AI (Div A)', 'Theory', 1, 3, 2, 0, 1, 1, 3, ?, 'Classroom'),

            -- 3rd Sem CS-AI (Div B)
            ('26EMAB229', 'Discrete Mathematical Structures (DMS)', '3rd Sem CS-AI (Div B)', 'Theory', 1, 4, 3, 0, 1, 1, 2, ?, 'Classroom'),
            ('26ECAC201', 'Database Management System (DBMS)', '3rd Sem CS-AI (Div B)', 'Theory', 1, 4, 3, 0, 1, 0, 2, ?, 'Classroom'),
            ('26ECAC203', 'Design and Analysis of Algorithms (DAA)', '3rd Sem CS-AI (Div B)', 'Theory', 1, 4, 3, 0, 1, 0, 2, ?, 'Classroom'),
            ('26ECAC205', 'Operating System Principles and Programming (OSPP)', '3rd Sem CS-AI (Div B)', 'Theory', 1, 4, 3, 0, 1, 1, 2, ?, 'Classroom'),
            ('26ECAC206', 'Software Engineering (SE)', '3rd Sem CS-AI (Div B)', 'Theory', 1, 4, 3, 0, 1, 1, 2, ?, 'Classroom'),
            ('26ECAC207', 'Web Technologies (WT)', '3rd Sem CS-AI (Div B)', 'Theory', 1, 3, 2, 0, 1, 1, 3, ?, 'Classroom'),

            -- 5th Sem CS-AI (Div A)
            ('26ECAC301', 'Artificial Intelligence (AI)', '5th Sem CS-AI (Div A)', 'Theory', 1, 4, 3, 0, 1, 1, 2, ?, 'Classroom'),
            ('26ECAC302', 'Machine Learning (ML)', '5th Sem CS-AI (Div A)', 'Theory', 1, 4, 3, 0, 1, 0, 3, ?, 'Classroom'),
            ('26ECAC303', 'Computer Networks (CN)', '5th Sem CS-AI (Div A)', 'Theory', 1, 4, 3, 0, 1, 0, 2, ?, 'Classroom'),
            ('26ECAC304', 'Deep Learning (DL)', '5th Sem CS-AI (Div A)', 'Theory', 1, 3, 3, 0, 0, 1, 2, ?, 'Classroom'),

            -- 5th Sem CS-AI (Div B)
            ('26ECAC301', 'Artificial Intelligence (AI)', '5th Sem CS-AI (Div B)', 'Theory', 1, 4, 3, 0, 1, 1, 2, ?, 'Classroom'),
            ('26ECAC302', 'Machine Learning (ML)', '5th Sem CS-AI (Div B)', 'Theory', 1, 4, 3, 0, 1, 0, 3, ?, 'Classroom'),
            ('26ECAC303', 'Computer Networks (CN)', '5th Sem CS-AI (Div B)', 'Theory', 1, 4, 3, 0, 1, 0, 2, ?, 'Classroom'),
            ('26ECAC304', 'Deep Learning (DL)', '5th Sem CS-AI (Div B)', 'Theory', 1, 3, 3, 0, 0, 1, 2, ?, 'Classroom')
        `, [
            nagaratnaId, jyothiId, maheshId, arundhatiId, amitId, mallikarjunId,
            nagaratnaId, jyothiId, maheshId, arundhatiId, amitId, mallikarjunId,
            maheshId, arundhatiId, mallikarjunId, nagaratnaId,
            maheshId, arundhatiId, mallikarjunId, nagaratnaId
        ]);

        console.log('✓ Seeded Div A & Div B courses (L-T-P-S), rooms, and faculty!');
        await pDb.end();
        process.exit(0);
    } catch (err) {
        console.error('Error seeding database:', err.message);
        if (pDb) await pDb.end().catch(() => {});
        process.exit(1);
    }
}

setupAndSeed();