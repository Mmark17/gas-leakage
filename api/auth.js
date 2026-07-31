import bcrypt from 'bcryptjs';
import { supabase } from '../lib/db.js';
import { createSessionCookie, clearSessionCookie, getSession } from '../lib/auth.js';

// One function handling all auth actions, to stay well under Vercel's
// serverless function limit on the Hobby plan.
//   GET  /api/auth              -> current session ("me")
//   POST /api/auth {action:'register', ...}
//   POST /api/auth {action:'login', ...}
//   POST /api/auth {action:'logout'}
export default async function handler(req, res) {
  if (req.method === 'GET') {
    const session = getSession(req);
    if (!session) return res.status(200).json({ loggedIn: false });
    return res.status(200).json({ loggedIn: true, ...session });
  }

  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Method not allowed' });

  const action = req.body.action;

  if (action === 'logout') {
    res.setHeader('Set-Cookie', clearSessionCookie());
    return res.status(200).json({ success: true });
  }

  if (action === 'register') {
    const { customer_name, email, phone, address, password, confirm_password } = req.body;
    if (!customer_name || !email || !password) {
      return res.status(400).json({ success: false, message: 'Please fill all required fields' });
    }
    if (password !== confirm_password) {
      return res.status(400).json({ success: false, message: 'Passwords do not match' });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
    }

    const hashed = await bcrypt.hash(password, 10);
    const { data: user, error } = await supabase
      .from('users')
      .insert({ email, password: hashed, full_name: customer_name, role: 'customer' })
      .select()
      .single();

    if (error) return res.status(400).json({ success: false, message: 'Email already exists' });

    await supabase.from('customers').insert({
      user_id: user.id,
      customer_name,
      phone: phone || null,
      address: address || null,
    });

    res.setHeader('Set-Cookie', createSessionCookie(user));
    return res.status(200).json({ success: true, redirect: '/customer.html' });
  }

  if (action === 'login') {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Invalid email or password' });
    }

    const { data: user } = await supabase.from('users').select('*').eq('email', email).single();
    if (!user) return res.status(401).json({ success: false, message: 'Invalid email or password' });

    const looksHashed = user.password.startsWith('$2a$') || user.password.startsWith('$2b$');
    const valid = looksHashed
      ? await bcrypt.compare(password, user.password)
      : password === user.password;

    if (!valid) return res.status(401).json({ success: false, message: 'Invalid email or password' });

    if (!looksHashed) {
      const hashed = await bcrypt.hash(password, 10);
      await supabase.from('users').update({ password: hashed }).eq('id', user.id);
    }

    res.setHeader('Set-Cookie', createSessionCookie(user));
    return res.status(200).json({ success: true, redirect: `/${user.role}.html`, role: user.role });
  }

  return res.status(400).json({ success: false, message: 'Unknown action' });
}
