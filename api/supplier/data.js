import { supabase } from '../../lib/db.js';
import { requireAuth } from '../../lib/auth.js';

export default async function handler(req, res) {
  const session = requireAuth(req, res, 'supplier');
  if (!session) return;

  const { data: user } = await supabase.from('users').select('*').eq('id', session.user_id).single();
  const { data: supplier } = await supabase.from('suppliers').select('*').eq('user_id', session.user_id).single();

  const { data: allUsers } = await supabase.from('users').select('id, full_name');
  const { data: allCustomers } = await supabase.from('customers').select('*');
  const custById = Object.fromEntries(allCustomers.map((c) => [c.id, c]));
  const nameFor = (customerId) => allUsers.find((u) => u.id === custById[customerId]?.user_id)?.full_name;

  const { data: cylinders } = await supabase.from('gas_cylinders').select('*').eq('supplier_id', supplier.id);
  const cylById = Object.fromEntries(cylinders.map((c) => [c.id, c]));

  const { data: ordersRaw } = await supabase
    .from('orders')
    .select('*')
    .eq('supplier_id', supplier.id)
    .order('created_at', { ascending: false });

  const decorate = (o) => ({
    ...o,
    customer_name: nameFor(o.customer_id),
    address: custById[o.customer_id]?.address,
    size_kg: cylById[o.cylinder_id]?.size_kg,
    gas_type: cylById[o.cylinder_id]?.gas_type,
  });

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

  const { data: notifications } = await supabase
    .from('notifications')
    .select('*')
    .eq('user_id', session.user_id)
    .order('created_at', { ascending: false })
    .limit(10);
  const unreadCount = (notifications || []).filter((n) => !n.is_read).length;

  return res.status(200).json({
    success: true,
    user,
    supplier,
    cylinders,
    pending_orders: pendingOrders,
    delivery_orders: deliveryOrders,
    history_orders: historyOrders,
    all_orders: allOrders,
    counts,
    notifications,
    unread_count: unreadCount,
  });
}
