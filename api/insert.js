import { supabase } from '../lib/db.js';

// Public endpoint hit directly by the ESP32 over Wi-Fi.
// URL used by the sketch (update it in your Arduino code):
//   https://YOUR-VERCEL-DOMAIN/api/insert?gas=<kg_remaining>&weight=<kg_total>&leak=<0|1>&device_id=esp32-01
export default async function handler(req, res) {
  const q = { ...req.query, ...(req.body || {}) };

  const gasValue = q.gas !== undefined ? parseFloat(q.gas) : null;
  const currentWeight = q.weight !== undefined ? parseFloat(q.weight) : null;
  const deviceId = q.device_id || 'esp32-01';
  const threshold = 900;

  if (gasValue === null || Number.isNaN(gasValue)) {
    return res.status(400).json({ success: false, message: 'Missing gas value' });
  }

  const leakageStatus = q.leak ? (parseInt(q.leak) ? 1 : 0) : 0;

  // Only alert on the transition from safe -> leaking.
  const { data: prevRows } = await supabase
    .from('gas_readings')
    .select('leakage_status')
    .eq('device_id', deviceId)
    .order('id', { ascending: false })
    .limit(1);
  const prevStatus = prevRows && prevRows.length ? prevRows[0].leakage_status : 0;

  const { error } = await supabase.from('gas_readings').insert({
    device_id: deviceId,
    gas_value: gasValue,
    current_weight_kg: currentWeight,
    threshold,
    leakage_status: leakageStatus,
  });

  if (error) {
    return res.status(500).json({ success: false, message: error.message });
  }

  if (leakageStatus && !prevStatus) {
    const { data: owner } = await supabase
      .from('customers')
      .select('user_id')
      .eq('device_id', deviceId)
      .single();

    if (owner) {
      const { data: lastNotif } = await supabase
        .from('notifications')
        .select('created_at')
        .eq('user_id', owner.user_id)
        .eq('type', 'alert')
        .order('created_at', { ascending: false })
        .limit(1);

      let shouldNotify = true;
      if (lastNotif && lastNotif.length) {
        const lastCreated = new Date(lastNotif[0].created_at).getTime();
        if (Date.now() - lastCreated < 60000) shouldNotify = false;
      }

      if (shouldNotify) {
        await supabase.from('notifications').insert({
          user_id: owner.user_id,
          title: 'Gas Leakage Alert',
          message: 'Sensor reading exceeded safe threshold. Please check your cylinder.',
          type: 'alert',
        });
      }
    }
  }

  return res.status(200).json({
    success: true,
    gas_value: gasValue,
    current_weight_kg: currentWeight,
    threshold,
    leakage_status: leakageStatus,
  });
}
