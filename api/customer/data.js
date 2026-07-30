import { supabase } from '../../lib/db.js';
import { requireAuth } from '../../lib/auth.js';

export default async function handler(req, res) {
  const session = requireAuth(req, res, 'customer');
  if (!session) return;

  const { data: user } = await supabase.from('users').select('*').eq('id', session.user_id).single();
  const { data: customer } = await supabase.from('customers').select('*').eq('user_id', session.user_id).single();

  if (!customer) {
    return res.status(200).json({ success: false, message: 'Your account has no customer profile. Please contact support.' });
  }

  const { data: allUsers } = await supabase.from('users').select('id, email');
  const { data: suppliersRaw } = await supabase.from('suppliers').select('*');
  const suppliers = suppliersRaw.map((s) => ({ ...s, email: allUsers.find((u) => u.id === s.user_id)?.email }));

  const { data: cylinders } = await supabase
    .from('gas_cylinders')
    .select('*')
    .gt('quantity_in_stock', 0)
    .order('size_kg');
  const supplierById = Object.fromEntries(suppliersRaw.map((s) => [s.id, s]));
  const cylindersOut = cylinders.map((c) => ({ ...c, company_name: supplierById[c.supplier_id]?.company_name }));

  const { data: newCylinders } = await supabase.from('new_cylinders').select('*').order('size_kg');

  const { data: myOrdersRaw } = await supabase
    .from('orders')
    .select('*')
    .eq('customer_id', customer.id)
    .order('created_at', { ascending: false })
    .limit(20);
  const cylinderById = Object.fromEntries(cylinders.map((c) => [c.id, c]));
  const myOrders = myOrdersRaw.map((o) => ({
    ...o,
    company_name: supplierById[o.supplier_id]?.company_name,
    size_kg: cylinderById[o.cylinder_id]?.size_kg,
    gas_type: cylinderById[o.cylinder_id]?.gas_type,
  }));

  const { data: notifications } = await supabase
    .from('notifications')
    .select('*')
    .eq('user_id', session.user_id)
    .order('created_at', { ascending: false })
    .limit(10);
  const unreadCount = (notifications || []).filter((n) => !n.is_read).length;

  const deviceId = customer.device_id || 'esp32-01';
  const { data: readingRows } = await supabase
    .from('gas_readings')
    .select('gas_value, current_weight_kg, leakage_status')
    .eq('device_id', deviceId)
    .order('id', { ascending: false })
    .limit(1);
  const reading = readingRows && readingRows.length ? readingRows[0] : null;

  return res.status(200).json({
    success: true,
    user,
    customer,
    suppliers,
    cylinders: cylindersOut,
    new_cylinders: newCylinders,
    orders: myOrders,
    notifications,
    unread_count: unreadCount,
    device_id: deviceId,
    reading: reading
      ? {
          gas_value: Number(reading.gas_value),
          current_weight_kg: reading.current_weight_kg !== null ? Number(reading.current_weight_kg) : null,
          leakage_status: Number(reading.leakage_status),
        }
      : null,
  });
}
