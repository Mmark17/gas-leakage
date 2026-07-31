import { supabase } from '../lib/db.js';
import { requireAuth } from '../lib/auth.js';

// One function serving dashboard data for whichever role is logged in,
// so we don't burn 3 separate serverless functions on the Hobby plan.
//   GET /api/data   -> routed internally by session.role
export default async function handler(req, res) {
  const session = requireAuth(req, res);
  if (!session) return;

  if (session.role === 'admin') return adminData(req, res, session);
  if (session.role === 'customer') return customerData(req, res, session);
  if (session.role === 'supplier') return supplierData(req, res, session);
  return res.status(403).json({ success: false, message: 'Unknown role' });
}

async function adminData(req, res, session) {
  const { data: allUsers } = await supabase.from('users').select('id, email, full_name, role, profile_picture');
  const { data: custRows } = await supabase.from('customers').select('*');
  const { data: suppRows } = await supabase.from('suppliers').select('*');
  const { data: cylinders } = await supabase.from('gas_cylinders').select('*');
  const { data: newCylinders } = await supabase.from('new_cylinders').select('*').order('size_kg');
  const { data: orders } = await supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(50);

  const userById = Object.fromEntries(allUsers.map((u) => [u.id, u]));
  const customersOut = custRows.map((c) => ({ ...c, email: userById[c.user_id]?.email, full_name: userById[c.user_id]?.full_name }));
  const suppliersOut = suppRows.map((s) => ({ ...s, email: userById[s.user_id]?.email }));
  const supplierById = Object.fromEntries(suppRows.map((s) => [s.id, s]));
  const cylindersOut = cylinders.map((c) => ({ ...c, company_name: supplierById[c.supplier_id]?.company_name, supplier_email: userById[supplierById[c.supplier_id]?.user_id]?.email }));
  const customerByCustomerId = Object.fromEntries(custRows.map((c) => [c.id, c]));
  const ordersOut = orders.map((o) => ({ ...o, customer_name: userById[customerByCustomerId[o.customer_id]?.user_id]?.full_name }));
  const admin = allUsers.find((u) => u.id === session.user_id);

  // Monitoring integration: surface any customer currently showing an active leak.
  const deviceIds = [...new Set(custRows.map((c) => c.device_id).filter(Boolean))];
  let leakAlerts = [];
  if (deviceIds.length) {
    const { data: latestReadings } = await supabase
      .from('gas_readings')
      .select('device_id, leakage_status, created_at')
      .in('device_id', deviceIds)
      .order('created_at', { ascending: false });
    const seen = {};
    for (const r of latestReadings || []) {
      if (!(r.device_id in seen)) seen[r.device_id] = r;
    }
    leakAlerts = custRows
      .filter((c) => c.device_id && seen[c.device_id]?.leakage_status)
      .map((c) => ({ customer_name: userById[c.user_id]?.full_name, device_id: c.device_id, address: c.address, since: seen[c.device_id].created_at }));
  }

  return res.status(200).json({
    success: true, user: admin,
    customers: customersOut, suppliers: suppliersOut, cylinders: cylindersOut,
    new_cylinders: newCylinders, orders: ordersOut, leak_alerts: leakAlerts,
    stats: {
      customers: custRows.length, suppliers: suppRows.length,
      cylinders: cylinders.reduce((s, c) => s + c.quantity_in_stock, 0), orders: orders.length,
    },
  });
}

async function customerData(req, res, session) {
  const { data: user } = await supabase.from('users').select('*').eq('id', session.user_id).single();
  const { data: customer } = await supabase.from('customers').select('*').eq('user_id', session.user_id).single();

  if (!customer) {
    return res.status(200).json({ success: false, message: 'Your account has no customer profile. Please contact support.' });
  }

  const { data: allUsers } = await supabase.from('users').select('id, email');
  const { data: suppliersRaw } = await supabase.from('suppliers').select('*');
  const suppliers = suppliersRaw.map((s) => ({ ...s, email: allUsers.find((u) => u.id === s.user_id)?.email }));

  const { data: cylinders } = await supabase.from('gas_cylinders').select('*').gt('quantity_in_stock', 0).order('size_kg');
  const supplierById = Object.fromEntries(suppliersRaw.map((s) => [s.id, s]));
  const cylindersOut = cylinders.map((c) => ({ ...c, company_name: supplierById[c.supplier_id]?.company_name }));

  const { data: newCylinders } = await supabase.from('new_cylinders').select('*').order('size_kg');

  const { data: myOrdersRaw } = await supabase.from('orders').select('*').eq('customer_id', customer.id).order('created_at', { ascending: false }).limit(20);
  const cylinderById = Object.fromEntries(cylinders.map((c) => [c.id, c]));
  const myOrders = myOrdersRaw.map((o) => ({
    ...o, company_name: supplierById[o.supplier_id]?.company_name,
    size_kg: cylinderById[o.cylinder_id]?.size_kg, gas_type: cylinderById[o.cylinder_id]?.gas_type,
  }));

  const { data: notifications } = await supabase.from('notifications').select('*').eq('user_id', session.user_id).order('created_at', { ascending: false }).limit(10);
  const unreadCount = (notifications || []).filter((n) => !n.is_read).length;

  const deviceId = customer.device_id || 'esp32-01';
  const { data: readingRows } = await supabase.from('gas_readings').select('gas_value, current_weight_kg, leakage_status').eq('device_id', deviceId).order('id', { ascending: false }).limit(1);
  const reading = readingRows && readingRows.length ? readingRows[0] : null;

  return res.status(200).json({
    success: true, user, customer, suppliers, cylinders: cylindersOut, new_cylinders: newCylinders,
    orders: myOrders, notifications, unread_count: unreadCount, device_id: deviceId,
    reading: reading ? {
      gas_value: Number(reading.gas_value),
      current_weight_kg: reading.current_weight_kg !== null ? Number(reading.current_weight_kg) : null,
      leakage_status: Number(reading.leakage_status),
    } : null,
  });
}

async function supplierData(req, res, session) {
  const { data: user } = await supabase.from('users').select('*').eq('id', session.user_id).single();
  const { data: supplier } = await supabase.from('suppliers').select('*').eq('user_id', session.user_id).single();

  const { data: allUsers } = await supabase.from('users').select('id, full_name');
  const { data: allCustomers } = await supabase.from('customers').select('*');
  const custById = Object.fromEntries(allCustomers.map((c) => [c.id, c]));
  const nameFor = (customerId) => allUsers.find((u) => u.id === custById[customerId]?.user_id)?.full_name;

  const { data: cylinders } = await supabase.from('gas_cylinders').select('*').eq('supplier_id', supplier.id);
  const cylById = Object.fromEntries(cylinders.map((c) => [c.id, c]));

  // Monitoring integration: pull each customer's latest leak status so the
  // supplier can see at a glance if an order's customer currently has an
  // active gas leak (e.g. to prioritise that delivery).
  const deviceIds = [...new Set(allCustomers.map((c) => c.device_id).filter(Boolean))];
  const leakByDevice = {};
  if (deviceIds.length) {
    const { data: latestReadings } = await supabase
      .from('gas_readings')
      .select('device_id, leakage_status, created_at')
      .in('device_id', deviceIds)
      .order('created_at', { ascending: false });
    for (const r of latestReadings || []) {
      if (!(r.device_id in leakByDevice)) leakByDevice[r.device_id] = r.leakage_status;
    }
  }
  const leakForCustomer = (customerId) => !!leakByDevice[custById[customerId]?.device_id];

  const { data: ordersRaw } = await supabase.from('orders').select('*').eq('supplier_id', supplier.id).order('created_at', { ascending: false });
  const decorate = (o) => ({ ...o, customer_name: nameFor(o.customer_id), address: custById[o.customer_id]?.address, size_kg: cylById[o.cylinder_id]?.size_kg, gas_type: cylById[o.cylinder_id]?.gas_type, customer_leak_alert: leakForCustomer(o.customer_id) });

  const allOrders = ordersRaw.map(decorate);
  const pendingOrders = allOrders.filter((o) => o.status === 'pending');
  const deliveryOrders = allOrders.filter((o) => ['approved', 'in_delivery', 'delivered'].includes(o.status));
  const historyOrders = allOrders.filter((o) => o.status !== 'pending').slice(0, 20);
  const counts = {
    pending: allOrders.filter((o) => o.status === 'pending').length,
    approved: allOrders.filter((o) => o.status === 'approved').length,
    in_delivery: allOrders.filter((o) => o.status === 'in_delivery').length,
    delivered: allOrders.filter((o) => o.status === 'delivered').length,
  };

  const { data: notifications } = await supabase.from('notifications').select('*').eq('user_id', session.user_id).order('created_at', { ascending: false }).limit(10);
  const unreadCount = (notifications || []).filter((n) => !n.is_read).length;

  return res.status(200).json({
    success: true, user, supplier, cylinders,
    pending_orders: pendingOrders, delivery_orders: deliveryOrders, history_orders: historyOrders, all_orders: allOrders,
    counts, notifications, unread_count: unreadCount,
  });
}
