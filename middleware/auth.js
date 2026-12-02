function requireLogin(req, res, next) {
    if (req.session && req.session.user) {
        return next();
    }
    return res.redirect('/login.html');
}

function requireRole(role) {
    return (req, res, next) => {
        if (req.session && req.session.user && req.session.user.role === role) {
            return next();
        }
        return res.status(403).send(`Forbidden: Requires "${role}" privileges.`);
    };
}

module.exports = { requireLogin, requireRole };