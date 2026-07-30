import jwt from 'jsonwebtoken';

const SECRET = process.env.JWT_SECRET;
const COOKIE_NAME = 'gg_session';

// Build the session cookie for a logged-in user (equivalent of the old
// $_SESSION['user_id'], $_SESSION['role'], etc in config.php).
export function createSessionCookie(user) {
  const token = jwt.sign(
    { user_id: user.id, email: user.email, role: user.role, full_name: user.full_name },
    SECRET,
    { expiresIn: '7d' }
  );
  const isProd = process.env.NODE_ENV === 'production';
  return `${COOKIE_NAME}=${token}; HttpOnly; Path=/; Max-Age=${7 * 24 * 60 * 60}; SameSite=Lax${isProd ? '; Secure' : ''}`;
}

export function clearSessionCookie() {
  return `${COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`;
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  });
  return out;
}

// Reads and verifies the session cookie. Returns null if not logged in.
export function getSession(req) {
  const cookies = parseCookies(req);
  const token = cookies[COOKIE_NAME];
  if (!token) return null;
  try {
    return jwt.verify(token, SECRET);
  } catch {
    return null;
  }
}

export function requireAuth(req, res, role = null) {
  const session = getSession(req);
  if (!session) {
    res.status(401).json({ success: false, message: 'Not logged in' });
    return null;
  }
  if (role && session.role !== role) {
    res.status(403).json({ success: false, message: 'Unauthorized' });
    return null;
  }
  return session;
}
