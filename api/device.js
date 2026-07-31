import { supabase } from '../lib/db.js';
import { requireAuth } from '../lib/auth.js';

// One function covering everything sensor/notification related.
//   GET  /api/device?type=reading&device_id=...        (auth required)
//   GET  /api/device?type=notifications                (auth required)
//   GET/POST /api/device?type=insert&gas=...&weight=... (public - called by the ESP32)
export default async function handler(req, res) {
  const q = { ...req.query, ...(req.body || {}) };
  const type = q.type || 'insert';

  if (type === 'insert') return handleInsert(req, res, q);
  if (type === 'reading') return handleReading(req, res, q);
  if (type === 'notifications') return handleNotifications(req, res);
  return res.status(400).json({ success: false, message: 'Unknown type' });
}

// Public - called directly by the ESP32, no auth.
async function handleInsert(req, res, q) {
  const gasValue = q.gas !== undefined ? parseFloat(q.gas) : null;
  const currentWeight = q.weight !== undefined ? parseFloat(q.weight) : null;
  const deviceId = q.device_id || 'esp32-01';
  const threshold = 900;

  if (gasValue === null || Number.isNaN(gasValue)) {
    return res.status(400).json({ success: false, message: 'Missing gas value' });
  }
  const leakageStatus = q.leak ? (parseInt(q.leak) ? 1 : 0) : 0;

  const { data: prevRows } = await supabase
    .from('gas_readings').select('leakage_status').eq('device_id', deviceId)
    .order('id', { ascending: false }).limit(1);
  const prevStatus = prevRows && prevRows.length ? prevRows[0].leakage_status : 0;

  const { error } = await supabase.from('gas_readings').insert({
    device_id: deviceId, gas_value: gasValue, current_weight_kg: currentWeight,
    threshold, leakage_status: leakageStatus,
  });
  if (error) return res.status(500).json({ success: false, message: error.message });

  if (leakageStatus && !prevStatus) {
    const { data: owner } = await supabase.from('customers').select('user_id').eq('device_id', deviceId).single();
    if (owner) {
      const { data: lastNotif } = await supabase
        .from('notifications').select('created_at').eq('user_id', owner.user_id).eq('type', 'alert')
        .order('created_at', { ascending: false }).limit(1);
      let shouldNotify = true;
      if (lastNotif && lastNotif.length) {
        if (Date.now() - new Date(lastNotif[0].created_at).getTime() < 60000) shouldNotify = false;
      }
      if (shouldNotify) {
        await supabase.from('notifications').insert({
          user_id: owner.user_id, title: 'Gas Leakage Alert',
          message: 'Sensor reading exceeded safe threshold. Please check your cylinder.', type: 'alert',
        });
      }
    }
  }

  return res.status(200).json({ success: true, gas_value: gasValue, current_weight_kg: currentWeight, threshold, leakage_status: leakageStatus });
}

// Authenticated - polled by the customer dashboard every few seconds.
async function handleReading(req, res, q) {
  const session = requireAuth(req, res);
  if (!session) return;
  const deviceId = q.device_id || 'esp32-01';

  const { data, error } = await supabase
    .from('gas_readings').select('gas_value, current_weight_kg, threshold, leakage_status, created_at')
    .eq('device_id', deviceId).order('id', { ascending: false }).limit(1);

  if (error || !data || data.length === 0) return res.status(200).json({ success: false, message: 'No readings yet' });

  const row = data[0];
  return res.status(200).json({
    success: true, gas_value: Number(row.gas_value),
    current_weight_kg: row.current_weight_kg !== null ? Number(row.current_weight_kg) : null,
    threshold: Number(row.threshold), leakage_status: Number(row.leakage_status), created_at: row.created_at,
  });
}

async function handleNotifications(req, res) {
  const session = requireAuth(req, res);
  if (!session) return;

  const { data, error } = await supabase
    .from('notifications').select('*').eq('user_id', session.user_id)
    .order('created_at', { ascending: false }).limit(10);
  if (error) return res.status(500).json({ success: false, message: error.message });

  return res.status(200).json({ success: true, notifications: data || [] });
}
