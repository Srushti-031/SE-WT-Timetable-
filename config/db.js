require('dotenv').config();
const mysql = require('mysql2');

const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '1507',
    database: process.env.DB_NAME || 'university_timetable',
    port: process.env.DB_PORT || 3306,
    allowPublicKeyRetrieval: true,
    ssl: false,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

module.exports = pool;