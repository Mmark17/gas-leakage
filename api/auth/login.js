import bcrypt from 'bcryptjs';
import { supabase } from '../../lib/db.js';
import { createSessionCookie } from '../../lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Method not allowed' });

  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ success: false, message: 'Invalid email or password' });
  }

  const { data: user } = await supabase.from('users').select('*').eq('email', email).single();

  if (!user) {
    return res.status(401).json({ success: false, message: 'Invalid email or password' });
  }

  // Supports both freshly-hashed passwords and any rows copied straight
  // from the old MySQL table that are still plain text (see migration guide).
  const looksHashed = user.password.startsWith('$2a$') || user.password.startsWith('$2b$');
  const valid = looksHashed
    ? await bcrypt.compare(password, user.password)
    : password === user.password;

  if (!valid) {
    return res.status(401).json({ success: false, message: 'Invalid email or password' });
  }

  // Upgrade legacy plain-text passwords to a bcrypt hash on first successful login.
  if (!looksHashed) {
    const hashed = await bcrypt.hash(password, 10);
    await supabase.from('users').update({ password: hashed }).eq('id', user.id);
  }

  res.setHeader('Set-Cookie', createSessionCookie(user));
  return res.status(200).json({ success: true, redirect: `/${user.role}.html`, role: user.role });
}
