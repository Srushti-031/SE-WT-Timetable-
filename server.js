require('dotenv').config();
const express = require('express');
const session = require('express-session');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcrypt');
const db = require('./config/db');

const app = express();
const PORT = process.env.PORT || 3000;

// Automatic Database Schema Upgrade & Division A/B Migration
async function ensureDatabaseSchema() {
    try {
        const pDb = db.promise();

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
                lab_sessions INT NOT NULL DEFAULT 0,
                self_study_credits INT NOT NULL DEFAULT 0,
                lab_duration_hours INT NOT NULL DEFAULT 2,
                faculty_id INT NOT NULL,
                required_room_type VARCHAR(30) NOT NULL DEFAULT 'Classroom',
                FOREIGN KEY (faculty_id) REFERENCES users(user_id) ON DELETE CASCADE
            )
        `);

        await pDb.query("ALTER TABLE courses MODIFY COLUMN semester VARCHAR(50) NOT NULL DEFAULT '3rd Sem CS-AI (Div A)'").catch(() => {});
        await pDb.query("ALTER TABLE courses ADD COLUMN theory_sessions INT NOT NULL DEFAULT 3").catch(() => {});
        await pDb.query("ALTER TABLE courses ADD COLUMN lab_sessions INT NOT NULL DEFAULT 0").catch(() => {});
        await pDb.query("ALTER TABLE courses ADD COLUMN self_study_credits INT NOT NULL DEFAULT 0").catch(() => {});
        await pDb.query("ALTER TABLE courses ADD COLUMN lab_duration_hours INT NOT NULL DEFAULT 2").catch(() => {});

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

        await pDb.query("ALTER TABLE notifications ADD COLUMN is_read TINYINT(1) DEFAULT 0").catch(() => {});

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

        await pDb.query("ALTER TABLE guest_requests MODIFY COLUMN semester VARCHAR(50) NOT NULL").catch(() => {});
        await pDb.query("ALTER TABLE timetable_entries ADD COLUMN duration_hours INT NOT NULL DEFAULT 1").catch(() => {});
        await pDb.query("ALTER TABLE timetable_entries ADD COLUMN batch VARCHAR(10) NOT NULL DEFAULT 'ALL'").catch(() => {});
        await pDb.query("ALTER TABLE timetable_entries ADD COLUMN status ENUM('draft', 'published') NOT NULL DEFAULT 'published'").catch(() => {});
        await pDb.query("ALTER TABLE timetable_entries MODIFY COLUMN semester VARCHAR(50) DEFAULT '3rd Sem CS-AI (Div A)'").catch(() => {});
        await pDb.query("ALTER TABLE timetable_entries MODIFY COLUMN room_name VARCHAR(100) NOT NULL").catch(() => {});
        await pDb.query("ALTER TABLE timetable_entries MODIFY COLUMN subject_name VARCHAR(180) NOT NULL").catch(() => {});

        await pDb.query("ALTER TABLE timetable_entries DROP INDEX uq_room_clash").catch(() => {});
        await pDb.query("ALTER TABLE timetable_entries DROP INDEX uq_faculty_clash").catch(() => {});

        await pDb.query("UPDATE timetable_entries SET semester = '3rd Sem CS-AI (Div A)' WHERE semester = '3rd Sem CS-AI'").catch(() => {});
        await pDb.query("UPDATE timetable_entries SET semester = '5th Sem CS-AI (Div A)' WHERE semester = '5th Sem CS-AI'").catch(() => {});
        await pDb.query("UPDATE courses SET semester = '3rd Sem CS-AI (Div A)' WHERE semester = '3rd Sem CS-AI'").catch(() => {});
        await pDb.query("UPDATE courses SET semester = '5th Sem CS-AI (Div A)' WHERE semester = '5th Sem CS-AI'").catch(() => {});

        await pDb.query(`
            INSERT IGNORE INTO rooms (room_name, room_type, capacity, facilities) VALUES
            ('LHC 107 (Classroom)', 'Classroom', 70, 'Smart Board, Projector, AC'),
            ('LHC 201 (Classroom)', 'Classroom', 70, 'Projector, Whiteboard, Audio System'),
            ('CLH308 (Classroom)', 'Classroom', 70, 'Projector, Whiteboard'),
            ('LHC 202 (Classroom)', 'Classroom', 70, 'Smart Board, Projector'),
            ('Lab 6 (Lab)', 'Lab', 35, '35 High-Spec Workstations, Ubuntu/Windows, LAN'),
            ('Lab 4 (Lab)', 'Lab', 35, '35 Workstations, Dual-Boot Windows/Ubuntu'),
            ('Lab 5 (Lab)', 'Lab', 35, '35 Workstations, AI/ML GPU Cluster'),
            ('Lab 3 (Lab)', 'Lab', 35, '35 Workstations, Database & Web Servers'),
            ('MAIN-AUD', 'Auditorium', 300, 'Main Auditorium, Stage, Sound System')
        `);
    } catch (err) {
        console.warn('Schema auto-check notice:', err.message);
    }
}
ensureDatabaseSchema();

// 1. Request Body Parsing
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// 2. Request Logger
app.use((req, res, next) => {
    console.log(`➡️  [${req.method}] ${req.url}`);
    next();
});

// 3. Session Configuration (Render HTTPS proxy compatible)
app.set('trust proxy', 1);

app.use(session({
    secret: process.env.SESSION_SECRET || 'kle_tech_timetable_secret_2026',
    resave: false,
    saveUninitialized: false,
    cookie: {
        maxAge: 1000 * 60 * 60 * 24,
        httpOnly: true,
        sameSite: 'lax'
    }
}));

// 4. Static Files (built React app first, then legacy public assets) & View Engine
const clientDistPath = path.join(__dirname, 'client', 'dist');
app.use(express.static(clientDistPath));
app.use(express.static(path.join(__dirname, 'public')));
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

// 5. Unified Login Controller
const handleLogin = (req, res) => {
    const { email, password } = req.body;
    console.log(`🔑 Login attempt for: ${email}`);

    const wantsJson = req.xhr ||
                      req.headers.accept?.includes('application/json') ||
                      req.is('json') ||
                      req.headers['content-type']?.includes('application/json') ||
                      req.path.includes('/api/');

    if (!email || !password) {
        if (wantsJson) {
            return res.status(400).json({ success: false, message: 'Email and password are required.' });
        }
        return res.send('<script>alert("Email and password are required."); window.location.href="/login.html";</script>');
    }

    const sql = 'SELECT * FROM users WHERE email = ?';
    db.query(sql, [email], async (err, results) => {
        if (err) {
            console.error('❌ Login Database Error:', err);
            if (wantsJson) {
                return res.status(500).json({ success: false, message: 'Database error: ' + err.message });
            }
            return res.status(500).send('Database error during authentication: ' + err.message);
        }

        if (results && results.length > 0) {
            const user = results[0];
            let passwordMatch = false;

            try {
                if (user.password.startsWith('$2a$') || user.password.startsWith('$2b$')) {
                    passwordMatch = await bcrypt.compare(password, user.password);
                } else {
                    passwordMatch = (password === user.password);
                }
            } catch (compareErr) {
                passwordMatch = false;
            }

            if (!passwordMatch) {
                if (wantsJson) {
                    return res.status(401).json({
                        success: false,
                        message: 'Invalid email or password. Please verify your credentials.'
                    });
                }
                return res.send('<script>alert("Invalid email or password."); window.location.href="/login.html";</script>');
            }

            req.session.regenerate((regenErr) => {
                if (regenErr) {
                    return res.status(500).json({ success: false, message: 'Could not create session.' });
                }

                req.session.user = {
                    user_id: user.user_id,
                    name: user.name,
                    email: user.email,
                    role: user.role
                };

                req.session.save((saveErr) => {
                    if (saveErr) {
                        return res.status(500).json({ success: false, message: 'Could not save session.' });
                    }

                    const targetUrl = user.role === 'admin' ? '/admin-dashboard.html' : '/faculty-dashboard.html';
                    console.log(`✅ Login successful: ${user.name} (${user.role}) -> Redirecting to ${targetUrl}`);

                    if (wantsJson) {
                        return res.json({
                            success: true,
                            message: 'Login successful!',
                            role: user.role,
                            redirect: targetUrl,
                            redirectUrl: targetUrl
                        });
                    }

                    return res.redirect(targetUrl);
                });
            });
        } else {
            if (wantsJson) {
                return res.status(401).json({
                    success: false,
                    message: 'Invalid email or password. Please verify your credentials.'
                });
            }
            return res.send('<script>alert("Invalid email or password."); window.location.href="/login.html";</script>');
        }
    });
};

app.post('/login', handleLogin);
app.post('/api/login', handleLogin);
app.post('/login.html', handleLogin);
app.post('/auth/login', handleLogin);
app.post('/api/auth/login', handleLogin);

// Returns active user + unread notification count for Faculty Dashboard badge
app.get('/api/auth/me', (req, res) => {
    if (!req.session || !req.session.user) {
        return res.status(401).json({ message: 'Not logged in.' });
    }
    const userId = req.session.user.user_id;
    db.query('SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0', [userId], (err, rows) => {
        const unreadNotifications = (!err && rows && rows[0]) ? rows[0].cnt : 0;
        return res.json({
            user: req.session.user,
            unreadNotifications
        });
    });
});

app.post('/api/auth/logout', (req, res) => {
    req.session.destroy(() => {
        res.clearCookie('connect.sid');
        return res.json({ message: 'Logged out successfully.' });
    });
});

app.get('/logout', (req, res) => {
    req.session.destroy(() => {
        res.clearCookie('connect.sid');
        res.redirect('/login.html');
    });
});

app.get('/', (req, res) => {
    const reactIndex = path.join(clientDistPath, 'index.html');
    if (fs.existsSync(reactIndex)) {
        return res.sendFile(reactIndex);
    }
    if (req.session && req.session.user) {
        return res.redirect(req.session.user.role === 'admin' ? '/admin-dashboard.html' : '/faculty-dashboard.html');
    }
    return res.redirect('/login.html');
});

// 6. Mount Feature Routes
const timetableRoutes = require('./routes/timetable');
const preferencesRoutes = require('./routes/preferences');
const bookingRoutes = require('./routes/bookings');
const guestRoutes = require('./routes/guest');
const resourceRoutes = require('./routes/resources');
const apiRoutes = require('./routes/api');

app.use('/timetable', timetableRoutes);
app.use('/preferences', preferencesRoutes);
app.use('/bookings', bookingRoutes);
app.use('/guest', guestRoutes);
app.use('/resources', resourceRoutes);
app.use('/api', apiRoutes);

// 7. JSON-Safe 404 Catch-All Handler
app.use((req, res) => {
    if (req.method === 'POST' || req.xhr || req.headers.accept?.includes('application/json') || req.is('json') || req.path.startsWith('/api/')) {
        return res.status(404).json({
            success: false,
            message: `Route ${req.method} ${req.originalUrl} does not exist on this server.`
        });
    }

    res.status(404).send(`
        <div style="font-family: sans-serif; text-align: center; margin-top: 50px;">
            <h2 style="color: #a7192d;">404 - Page Not Found</h2>
            <p>The requested route <code>${req.originalUrl}</code> was not found.</p>
            <a href="/" style="color: #a7192d; font-weight: bold; text-decoration: none;">&larr; Return to Safety</a>
        </div>
    `);
});

// 8. Start Server
app.listen(PORT, () => {
    console.log(`====================================================`);
    console.log(` KLE Tech Timetable System running on port ${PORT}`);
    console.log(` Local URL: http://localhost:${PORT}`);
    console.log(`====================================================`);
});