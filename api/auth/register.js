import bcrypt from 'bcryptjs';
import { supabase } from '../../lib/db.js';
import { createSessionCookie } from '../../lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Method not allowed' });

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

  if (error) {
    return res.status(400).json({ success: false, message: 'Email already exists' });
  }

  await supabase.from('customers').insert({
    user_id: user.id,
    customer_name,
    phone: phone || null,
    address: address || null,
  });

  res.setHeader('Set-Cookie', createSessionCookie(user));
  return res.status(200).json({ success: true, redirect: '/customer.html' });
}
