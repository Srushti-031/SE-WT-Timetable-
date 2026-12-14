const loginForm = document.getElementById('loginForm');

// LOGIN PAGE
if (loginForm) {
    loginForm.addEventListener('submit', async (event) => {
        event.preventDefault();

        const email = document.getElementById('email').value;
        const password = document.getElementById('password').value;

        const message = document.getElementById('message');
        const button = document.getElementById('loginButton');

        button.disabled = true;
        button.textContent = 'Signing in...';
        message.textContent = '';

        try {
            const response = await fetch('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password })
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message);
            }

            message.style.color = 'green';
            message.textContent = data.message;
            window.location.href = data.redirect;
        } catch (error) {
            message.style.color = 'red';
            message.textContent = error.message;
            button.disabled = false;
            button.textContent = 'Sign In';
        }
    });
}

// DASHBOARD PAGE
const dashboardPage = document.getElementById('dashboardPage');

if (dashboardPage) {
    async function loadDashboard() {
        try {
            const response = await fetch('/api/auth/me');

            if (!response.ok) {
                window.location.href = '/login.html';
                return;
            }

            const data = await response.json();
            const user = data.user;

            const welcome = document.getElementById('welcomeMessage');
            welcome.textContent = `Welcome, ${user.name}!`;

            // Display unread guest lecture notice count on Faculty Dashboard
            const unreadBadge = document.getElementById('unreadNotifBadge');
            if (unreadBadge && data.unreadNotifications > 0) {
                unreadBadge.style.display = 'inline-block';
                unreadBadge.textContent = `🔔 ${data.unreadNotifications} New Guest Lecture Notice${data.unreadNotifications > 1 ? 's' : ''}`;
            }

            // Prevent users from opening the wrong dashboard
            const currentPage = dashboardPage.dataset.role;
            if (user.role !== currentPage) {
                window.location.href =
                    user.role === 'admin'
                        ? '/admin-dashboard.html'
                        : '/faculty-dashboard.html';
            }
        } catch (error) {
            console.error('Dashboard error:', error);
            window.location.href = '/login.html';
        }
    }

    loadDashboard();
}

// LOGOUT
const logoutButton = document.getElementById('logoutButton');

if (logoutButton) {
    logoutButton.addEventListener('click', async () => {
        try {
            await fetch('/api/auth/logout', { method: 'POST' });
            window.location.href = '/login.html';
        } catch (error) {
            console.error('Logout error:', error);
        }
    });
}