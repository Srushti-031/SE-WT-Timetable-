export default function Dashboard({ user, unreadNotifications, onNavigate, onLogout }) {
  const isAdmin = user.role === 'admin';

  return (
    <div className="dashboard-body">
      <header className="dashboard-header">
        <h2>KLE TECH | {isAdmin ? 'Admin Portal' : 'Faculty Portal'}</h2>
        <button type="button" onClick={onLogout}>Logout</button>
      </header>

      <main className="dashboard-content">
        <h1>Welcome, {user.name}!</h1>
        <p>
          {isAdmin
            ? 'Manage fixed semester timetables, department resources, and special auditorium/guest events.'
            : 'Access your published teaching timetable, submit course preferences, or book auditorium/guest sessions.'}
        </p>

        <div className="module-section-box">
          <div className="section-box-header">
            <h2>{isAdmin ? '📅 Academic Timetable & Department Resources' : '📅 Academic Teaching Schedule & Preferences'}</h2>
            <span className="section-tag">{isAdmin ? 'Fixed Semester Schedule' : 'Regular Classes & Labs'}</span>
          </div>

          <section className="dashboard-grid">
            <div className="dashboard-card" style={{ borderLeft: '4px solid #a7192d' }} onClick={() => onNavigate('timetable')}>
              <h3>{isAdmin ? '⚡ Auto-Timetable Generator' : 'My Timetable & Notices'}</h3>
              <p>
                {isAdmin
                  ? 'One-click clash-free timetable creation with 2-hr & 3-hr lab durations, Saturday half-day, and publish review.'
                  : 'View assigned 3rd & 5th semester teaching schedule and guest lecture messages.'}
              </p>
              {!isAdmin && unreadNotifications > 0 && (
                <span className="unread-pill">
                  🔔 {unreadNotifications} New Guest Lecture Notice{unreadNotifications > 1 ? 's' : ''}
                </span>
              )}
            </div>

            <div className="dashboard-card" style={{ borderLeft: '4px solid #d97706' }} onClick={() => onNavigate('preferences')}>
              <h3>{isAdmin ? 'Faculty Preferences' : 'Course Preferences'}</h3>
              <p>
                {isAdmin
                  ? 'Review submitted timing preferences and venue selections.'
                  : 'Submit teaching slot preferences around breaks and required venue.'}
              </p>
            </div>

            {isAdmin && (
              <>
                <div className="dashboard-card" style={{ borderLeft: '4px solid #7c3aed' }} onClick={() => onNavigate('resources')}>
                  <h3>Course Credits (T-L-S) &amp; Lab Duration</h3>
                  <p>Set Theory classes, Lab sessions, Self-Study credits, and 2-hr / 3-hr lab durations.</p>
                </div>

                <div className="dashboard-card" style={{ borderLeft: '4px solid #0284c7' }} onClick={() => onNavigate('resources')}>
                  <h3>Classroom &amp; Lab Inventory</h3>
                  <p>Manage LHC 107, LHC 201, Lab 6, and seating capacities.</p>
                </div>
              </>
            )}
          </section>
        </div>

        <div className="module-section-box special-events-box">
          <div className="section-box-header">
            <h2>{isAdmin ? '🏛️ Auditorium Booking & Guest Faculty Events' : '🏛️ Auditorium Booking & Guest Lecture Requests'}</h2>
            <span className="section-tag">{isAdmin ? 'Separate Event & Notification Module' : 'Events & Special Sessions'}</span>
          </div>

          <section className="dashboard-grid">
            <div className="dashboard-card" style={{ borderLeft: '4px solid #15803d' }} onClick={() => onNavigate('bookings')}>
              <h3>Auditorium Booking (MAIN-AUD)</h3>
              <p>Manage MAIN-AUD reservations by date and timeslot with double-booking protection.</p>
            </div>

            <div className="dashboard-card" style={{ borderLeft: '4px solid #2563eb' }} onClick={() => onNavigate('guest')}>
              <h3>{isAdmin ? 'Guest Faculty & Special Lectures' : 'Request Guest Faculty Lecture'}</h3>
              <p>
                {isAdmin
                  ? 'Approve faculty guest lecture requests and notify the respective faculty without altering the semester timetable.'
                  : 'Submit an industry expert / guest speaker request for Admin approval.'}
              </p>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
