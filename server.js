require('dotenv').config();

const express = require('express');
const session = require('express-session');
const path = require('path');

const authRoutes = require('./routes/auth');
const preferencesRoutes = require('./routes/preferences');
const bookingsRoutes = require('./routes/bookings');
const timetableRoutes = require('./routes/timetable');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// EJS View Engine Setup
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Session configuration
app.use(session({
    secret: process.env.SESSION_SECRET || 'bec80861f1df9bd8efc243ad5325273c92f038697e41cd3948bae57d86bb4b78',
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        maxAge: 1000 * 60 * 60 * 8 // 8 hours
    }
}));

// Serve frontend static files
app.use(express.static(path.join(__dirname, 'public')));

// Mount Modules
app.use('/api/auth', authRoutes);
app.use('/preferences', preferencesRoutes);
app.use('/bookings', bookingsRoutes);
app.use('/timetable', timetableRoutes);

// Root route
app.get('/', (req, res) => {
    if (req.session && req.session.user) {
        return res.redirect(req.session.user.role === 'admin' ? '/admin-dashboard.html' : '/faculty-dashboard.html');
    }
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// Start server
app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
    console.log(`- Login page: http://localhost:${PORT}/login.html`);
});