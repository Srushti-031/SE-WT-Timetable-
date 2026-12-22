# KLE Tech University Timetable Management System (React + Express + MySQL)

## Quick Start (Windows PowerShell / VS Code)

1. Extract this zip file and open the `university-timetable-system` folder in VS Code.
2. Make sure MySQL is running (credentials default to `root` / `1507` in `config/db.js`, or set them in a `.env` file).

### Terminal 1 — Backend (Express + MySQL)
```powershell
npm install
node seed.js
npm start
```
Runs at `http://localhost:3000`.

### Terminal 2 — Frontend (React + Vite)
Open a second terminal (`+` button in VS Code):
```powershell
cd client
npm install
npm run dev
```
Open **`http://localhost:5173`** in your browser.

### Default Login Accounts
- **Admin:** `admin@kletech.ac.in` / `admin123`
- **Faculty:** `arundhati@kletech.ac.in` / `faculty123` (same password for `maheshgowda`, `malikarjun`, `nagratna`, `jyothi`, `amit` `@kletech.ac.in`)
