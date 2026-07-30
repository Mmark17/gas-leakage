import { supabase } from '../../lib/db.js';
import { requireAuth } from '../../lib/auth.js';

export default async function handler(req, res) {
  const session = requireAuth(req, res, 'admin');
  if (!session) return;

  // Supabase JS doesn't do multi-table joins as flexibly as raw SQL, so we
  // fetch users+customers/suppliers separately and merge in JS - simpler and
  // just as fast at this scale.
  const { data: allUsers } = await supabase.from('users').select('id, email, full_name, role, profile_picture');
  const { data: custRows } = await supabase.from('customers').select('*');
  const { data: suppRows } = await supabase.from('suppliers').select('*');
  const { data: cylinders } = await supabase.from('gas_cylinders').select('*');
  const { data: newCylinders } = await supabase.from('new_cylinders').select('*').order('size_kg');
  const { data: orders } = await supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(50);

  const userById = Object.fromEntries(allUsers.map((u) => [u.id, u]));

  const customersOut = custRows.map((c) => ({
    ...c,
    email: userById[c.user_id]?.email,
    full_name: userById[c.user_id]?.full_name,
  }));

  const suppliersOut = suppRows.map((s) => ({
    ...s,
    email: userById[s.user_id]?.email,
  }));

  const supplierById = Object.fromEntries(suppRows.map((s) => [s.id, s]));
  const cylindersOut = cylinders.map((c) => ({
    ...c,
    company_name: supplierById[c.supplier_id]?.company_name,
    supplier_email: userById[supplierById[c.supplier_id]?.user_id]?.email,
  }));

  const customerByCustomerId = Object.fromEntries(custRows.map((c) => [c.id, c]));
  const ordersOut = orders.map((o) => ({
    ...o,
    customer_name: userById[customerByCustomerId[o.customer_id]?.user_id]?.full_name,
  }));

  const admin = allUsers.find((u) => u.id === session.user_id);

  return res.status(200).json({
    success: true,
    user: admin,
    customers: customersOut,
    suppliers: suppliersOut,
    cylinders: cylindersOut,
    new_cylinders: newCylinders,
    orders: ordersOut,
    stats: {
      customers: custRows.length,
      suppliers: suppRows.length,
      cylinders: cylinders.reduce((s, c) => s + c.quantity_in_stock, 0),
      orders: orders.length,
    },
  });
}
