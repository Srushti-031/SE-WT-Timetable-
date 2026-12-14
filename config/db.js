require('dotenv').config();
const mysql = require('mysql2');

const useSsl = process.env.DB_SSL === 'true';

const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '1507',
    database: process.env.DB_NAME || 'university_timetable',
    port: parseInt(process.env.DB_PORT, 10) || 3306,
    allowPublicKeyRetrieval: true,
    ssl: useSsl ? { minVersion: 'TLSv1.2', rejectUnauthorized: false } : false,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

module.exports = pool;