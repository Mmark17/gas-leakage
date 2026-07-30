import { supabase } from '../lib/db.js';
import { requireAuth } from '../lib/auth.js';

export default async function handler(req, res) {
  const session = requireAuth(req, res);
  if (!session) return;

  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('user_id', session.user_id)
    .order('created_at', { ascending: false })
    .limit(10);

  if (error) return res.status(500).json({ success: false, message: error.message });

  return res.status(200).json({ success: true, notifications: data || [] });
}
