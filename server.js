require('dotenv').config();
const express = require('express');
const session = require('express-session');
const path = require('path');
const bcrypt = require('bcrypt');
const db = require('./config/db');

const app = express();
const PORT = process.env.PORT || 3000;

// 1. Request Body Parsing
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// 2. Request Logger (Prints the exact endpoint requested in PowerShell)
app.use((req, res, next) => {
    console.log(`➡️  [${req.method}] ${req.url}`);
    next();
});

// 3. Session Configuration
app.use(session({
    secret: process.env.SESSION_SECRET || 'kle_tech_timetable_secret_2026',
    resave: false,
    saveUninitialized: false,
    cookie: { 
        maxAge: 1000 * 60 * 60 * 24, // 24-hour persistent cookie
        httpOnly: true 
    }
}));

// 4. Static Files & View Engine
app.use(express.static(path.join(__dirname, 'public')));
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

// 5. Unified Login Controller
const handleLogin = (req, res) => {
    const { email, password } = req.body;
    console.log(`🔑 Login attempt for: ${email}`);

    // If request was made via JavaScript fetch / AJAX
    const wantsJson = req.xhr || 
                      req.headers.accept?.includes('application/json') || 
                      req.is('json') || 
                      req.headers['content-type']?.includes('application/json') ||
                      req.path.includes('/api/');

    if (!email || !password) {
        if (wantsJson) {
            return res.status(400).json({ 
                success: false, 
                message: 'Email and password are required.' 
            });
        }
        return res.send('<script>alert("Email and password are required."); window.location.href="/login.html";</script>');
    }

    // Query user by email to compare password against bcrypt hash or plain text
    const sql = 'SELECT * FROM users WHERE email = ?';
    db.query(sql, [email], async (err, results) => {
        if (err) {
            console.error('❌ Login Database Error:', err);
            if (wantsJson) {
                return res.status(500).json({ 
                    success: false, 
                    message: 'Database error: ' + err.message 
                });
            }
            return res.status(500).send('Database error during authentication: ' + err.message);
        }

        if (results && results.length > 0) {
            const user = results[0];
            let passwordMatch = false;

            try {
                // If the stored password is a bcrypt hash ($2a$ or $2b$)
                if (user.password.startsWith('$2a$') || user.password.startsWith('$2b$')) {
                    passwordMatch = await bcrypt.compare(password, user.password);
                } else {
                    // Plain-text check fallback
                    passwordMatch = (password === user.password);
                }
            } catch (compareErr) {
                console.error('Password comparison error:', compareErr);
                passwordMatch = false;
            }

            if (!passwordMatch) {
                console.log('❌ Invalid credentials provided for:', email);
                if (wantsJson) {
                    return res.status(401).json({ 
                        success: false, 
                        message: 'Invalid email or password. Please verify your credentials.' 
                    });
                }
                return res.send('<script>alert("Invalid email or password."); window.location.href="/login.html";</script>');
            }

            // Establish session
            req.session.regenerate((regenErr) => {
                if (regenErr) {
                    console.error('Session regeneration error:', regenErr);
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
                        console.error('Session save error:', saveErr);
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
            console.log('❌ User not found:', email);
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

// Catch every possible login route variation (supports script.js & HTML forms)
app.post('/login', handleLogin);
app.post('/api/login', handleLogin);
app.post('/login.html', handleLogin);
app.post('/auth/login', handleLogin);
app.post('/api/auth/login', handleLogin);

// Current User Verification Endpoint (Required by loadDashboard() in script.js)
app.get('/api/auth/me', (req, res) => {
    if (!req.session || !req.session.user) {
        return res.status(401).json({ message: 'Not logged in.' });
    }
    return res.json({ user: req.session.user });
});

// Logout Endpoints (Required by logoutButton in script.js)
app.post('/api/auth/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) console.error('Logout error:', err);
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

// Root Route Redirect
app.get('/', (req, res) => {
    if (req.session && req.session.user) {
        return res.redirect(req.session.user.role === 'admin' ? '/admin-dashboard.html' : '/faculty-dashboard.html');
    }
    res.redirect('/login.html');
});

// 6. Mount Feature Routes
const timetableRoutes = require('./routes/timetable');
const preferencesRoutes = require('./routes/preferences');
const bookingRoutes = require('./routes/bookings');

app.use('/timetable', timetableRoutes);
app.use('/preferences', preferencesRoutes);
app.use('/bookings', bookingRoutes);

try {
    const guestRoutes = require('./routes/guest');
    app.use('/guest', guestRoutes);
} catch (e) {
    console.warn('⚠️ guest.js optional module not loaded:', e.message);
}

// 7. JSON-Safe 404 Catch-All Handler
app.use((req, res) => {
    // If it's an API request, a POST, or expecting JSON, NEVER return HTML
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