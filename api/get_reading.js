import { supabase } from '../lib/db.js';
import { requireAuth } from '../lib/auth.js';

export default async function handler(req, res) {
  const session = requireAuth(req, res);
  if (!session) return;

  const deviceId = req.query.device_id || 'esp32-01';

  const { data, error } = await supabase
    .from('gas_readings')
    .select('gas_value, current_weight_kg, threshold, leakage_status, created_at')
    .eq('device_id', deviceId)
    .order('id', { ascending: false })
    .limit(1);

  if (error || !data || data.length === 0) {
    return res.status(200).json({ success: false, message: 'No readings yet' });
  }

  const row = data[0];
  return res.status(200).json({
    success: true,
    gas_value: Number(row.gas_value),
    current_weight_kg: row.current_weight_kg !== null ? Number(row.current_weight_kg) : null,
    threshold: Number(row.threshold),
    leakage_status: Number(row.leakage_status),
    created_at: row.created_at,
  });
}
