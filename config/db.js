const mysql = require('mysql2');
require('dotenv').config();

const db = mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || 'your_mysql_password_here1507', // <-- Put your MySQL root password here
    database: process.env.DB_NAME || 'university_timetable'
});

db.connect((err) => {
    if (err) {
        console.error('❌ Database connection failed:', err.message);
    } else {
        console.log(' Connected to MySQL database: university_timetable');
    }
});

module.exports = db;