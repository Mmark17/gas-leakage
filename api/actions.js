import bcrypt from 'bcryptjs';
import { supabase } from '../lib/db.js';
import { getSession } from '../lib/auth.js';

async function getCustomerByUserId(userId) {
  const { data } = await supabase.from('customers').select('*').eq('user_id', userId).single();
  return data;
}
async function getSupplierByUserId(userId) {
  const { data } = await supabase.from('suppliers').select('*').eq('user_id', userId).single();
  return data;
}
async function notify(userId, title, message, type = 'order') {
  await supabase.from('notifications').insert({ user_id: userId, title, message, type });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Method not allowed' });

  const action = req.body.action;
  if (!action) return res.status(400).json({ success: false, message: 'Invalid request' });

  const session = getSession(req); // may be null - some actions don't require login (e.g. google_login)

  try {
    switch (action) {
      // ---------------- ADMIN: customers ----------------
      case 'add_customer': {
        if (!session || session.role !== 'admin') return res.status(403).json({ success: false, message: 'Unauthorized' });
        const { email, full_name, customer_name, password, phone, address } = req.body;
        const hashed = await bcrypt.hash(password, 10);
        const { data: user, error } = await supabase
          .from('users')
          .insert({ email, password: hashed, full_name: full_name || customer_name, role: 'customer' })
          .select().single();
        if (error) return res.json({ success: false, message: 'Email already exists' });
        await supabase.from('customers').insert({ user_id: user.id, customer_name, phone, address });
        await notify(user.id, 'Welcome to GasGuardian', 'Your customer account has been created by an administrator.', 'info');
        return res.json({ success: true, message: 'Customer added successfully' });
      }

      case 'remove_customer': {
        if (!session || session.role !== 'admin') return res.status(403).json({ success: false, message: 'Unauthorized' });
        await supabase.from('users').delete().eq('id', req.body.user_id).eq('role', 'customer');
        return res.json({ success: true, message: 'Customer removed' });
      }

      // ---------------- ADMIN: suppliers ----------------
      case 'add_supplier': {
        if (!session || session.role !== 'admin') return res.status(403).json({ success: false, message: 'Unauthorized' });
        const { email, full_name, password, company_name, phone, address } = req.body;
        const hashed = await bcrypt.hash(password, 10);
        const { data: user, error } = await supabase
          .from('users')
          .insert({ email, password: hashed, full_name, role: 'supplier' })
          .select().single();
        if (error) return res.json({ success: false, message: 'Email already exists' });
        const { data: supplier } = await supabase
          .from('suppliers')
          .insert({ user_id: user.id, company_name, phone, address })
          .select().single();

        const sizes = [].concat(req.body.cylinder_sizes || []);
        const gasTypes = [].concat(req.body.cylinder_gas_types || []);
        const quantities = [].concat(req.body.cylinder_quantities || []);
        const prices = [].concat(req.body.cylinder_prices || []);
        for (let i = 0; i < sizes.length; i++) {
          if (sizes[i] && gasTypes[i] && quantities[i] && prices[i]) {
            await supabase.from('gas_cylinders').insert({
              supplier_id: supplier.id,
              size_kg: parseFloat(sizes[i]),
              gas_type: gasTypes[i],
              quantity_in_stock: parseInt(quantities[i]),
              price_per_refill: parseFloat(prices[i]),
            });
          }
        }
        await notify(user.id, 'Welcome to GasGuardian', 'Your supplier account has been created by an administrator.', 'info');
        return res.json({ success: true, message: 'Supplier added successfully' });
      }

      case 'remove_supplier': {
        if (!session || session.role !== 'admin') return res.status(403).json({ success: false, message: 'Unauthorized' });
        await supabase.from('users').delete().eq('id', req.body.user_id).eq('role', 'supplier');
        return res.json({ success: true, message: 'Supplier removed' });
      }

      // ---------------- ADMIN: cylinders ----------------
      case 'add_cylinder': {
        if (!session || session.role !== 'admin') return res.status(403).json({ success: false, message: 'Unauthorized' });
        const { supplier_id, size_kg, gas_type, quantity, price } = req.body;
        const { data: supplier } = await supabase.from('suppliers').select('user_id').eq('id', parseInt(supplier_id)).single();
        await supabase.from('gas_cylinders').insert({
          supplier_id: parseInt(supplier_id), size_kg: parseFloat(size_kg), gas_type,
          quantity_in_stock: parseInt(quantity), price_per_refill: parseFloat(price),
        });
        if (supplier) await notify(supplier.user_id, 'Stock Updated', `${quantity} x ${size_kg}kg ${gas_type} cylinders were added to your stock by the admin.`, 'info');
        return res.json({ success: true, message: 'Cylinder added to stock' });
      }

      case 'remove_cylinder': {
        if (!session || session.role !== 'admin') return res.status(403).json({ success: false, message: 'Unauthorized' });
        await supabase.from('gas_cylinders').delete().eq('id', req.body.cylinder_id);
        return res.json({ success: true, message: 'Cylinder removed' });
      }

      case 'add_new_cylinder': {
        if (!session || session.role !== 'admin') return res.status(403).json({ success: false, message: 'Unauthorized' });
        const { size_kg, gas_type, price_ugx, description } = req.body;
        await supabase.from('new_cylinders').insert({
          size_kg: parseFloat(size_kg), gas_type, price_ugx: parseFloat(price_ugx), description,
        });
        return res.json({ success: true, message: 'New cylinder added' });
      }

      case 'remove_new_cylinder': {
        if (!session || session.role !== 'admin') return res.status(403).json({ success: false, message: 'Unauthorized' });
        await supabase.from('new_cylinders').delete().eq('id', req.body.new_cylinder_id);
        return res.json({ success: true, message: 'New cylinder removed' });
      }

      // ---------------- Orders: supplier side ----------------
      case 'approve_order': {
        if (!session || session.role !== 'supplier') return res.status(403).json({ success: false, message: 'Unauthorized' });
        const orderId = parseInt(req.body.order_id);
        const status = req.body.status;
        const { data: order } = await supabase.from('orders').select('*').eq('id', orderId).eq('status', 'pending').single();
        if (!order) return res.json({ success: false, message: 'Only pending orders can be approved' });
        await supabase.from('orders').update({ status, updated_at: new Date().toISOString() }).eq('id', orderId);
        const { data: customer } = await supabase.from('customers').select('user_id').eq('id', order.customer_id).single();
        const readable = status === 'approved' ? 'approved and will be delivered soon' : status.toLowerCase();
        await notify(customer.user_id, status === 'approved' ? 'Order Approved' : 'Order Update', `Your order #${orderId} has been ${readable}`, status === 'approved' ? 'success' : 'order');
        return res.json({ success: true, message: 'Order approved' });
      }

      case 'update_delivery': {
        if (!session || session.role !== 'supplier') return res.status(403).json({ success: false, message: 'Unauthorized' });
        const orderId = parseInt(req.body.order_id);
        const { status, delivery_address, delivery_lat, delivery_lng } = req.body;
        const { data: order } = await supabase.from('orders').select('*').eq('id', orderId).single();
        if (!order) return res.json({ success: false, message: 'Order not found' });
        if (!['approved', 'in_delivery'].includes(order.status)) {
          return res.json({ success: false, message: 'Only approved or in-delivery orders can be updated' });
        }
        await supabase.from('orders').update({
          status, delivery_address,
          delivery_lat: delivery_lat ? parseFloat(delivery_lat) : null,
          delivery_lng: delivery_lng ? parseFloat(delivery_lng) : null,
          updated_at: new Date().toISOString(),
        }).eq('id', orderId);

        const { data: customer } = await supabase.from('customers').select('user_id').eq('id', order.customer_id).single();
        if (customer) {
          const msg = status === 'in_delivery'
            ? `Your order #${orderId} is now out for delivery`
            : `Your order #${orderId} has been marked delivered`;
          await notify(customer.user_id, 'Delivery Update', msg, 'order');
        }
        return res.json({ success: true, message: 'Delivery updated' });
      }

      case 'remove_order': {
        if (!session || session.role !== 'supplier') return res.status(403).json({ success: false, message: 'Unauthorized' });
        const supplier = await getSupplierByUserId(session.user_id);
        const orderId = parseInt(req.body.order_id);
        const { data: order } = await supabase.from('orders').select('*').eq('id', orderId).eq('supplier_id', supplier.id).single();
        if (!order) return res.json({ success: false, message: 'Order not found' });
        if (order.status !== 'pending') return res.json({ success: false, message: 'Only pending orders can be removed' });
        await supabase.from('orders').delete().eq('id', orderId);
        return res.json({ success: true, message: 'Order removed' });
      }

      case 'update_supplier_profile': {
        if (!session || session.role !== 'supplier') return res.status(403).json({ success: false, message: 'Unauthorized' });
        const { full_name, email, phone, address } = req.body;
        await supabase.from('users').update({ full_name, email }).eq('id', session.user_id);
        await supabase.from('suppliers').update({ company_name: req.body.company_name, phone, address }).eq('user_id', session.user_id);
        return res.json({ success: true, message: 'Profile updated successfully' });
      }

      // ---------------- Orders: customer side ----------------
      case 'place_order':
      case 'place_refill_by_size':
      case 'buy_new_cylinder': {
        if (!session || session.role !== 'customer') return res.status(403).json({ success: false, message: 'Unauthorized' });
        const customer = await getCustomerByUserId(session.user_id);
        const quantity = parseInt(req.body.quantity);
        const payment_method = req.body.payment_method || '';
        const payment_network = req.body.payment_network || '';
        let supplierId, cylinderId = null, total, notes = 'refill', status = undefined;

        if (action === 'place_order') {
          cylinderId = parseInt(req.body.cylinder_id);
          supplierId = parseInt(req.body.supplier_id);
          const { data: cyl } = await supabase.from('gas_cylinders').select('*').eq('id', cylinderId).single();
          if (!cyl || quantity <= 0) return res.json({ success: false, message: 'Invalid cylinder or quantity' });
          total = cyl.price_per_refill * quantity;
        } else if (action === 'place_refill_by_size') {
          supplierId = parseInt(req.body.supplier_id);
          const price = parseFloat(req.body.price_per_refill);
          if (!(supplierId > 0 && quantity > 0 && price > 0)) return res.json({ success: false, message: 'Invalid size, supplier or quantity' });
          total = price * quantity;
          notes = `refill_by_size:${req.body.size_kg}`;
        } else {
          const newCylinderId = parseInt(req.body.new_cylinder_id);
          supplierId = parseInt(req.body.supplier_id);
          const { data: nc } = await supabase.from('new_cylinders').select('*').eq('id', newCylinderId).single();
          if (!nc || !(supplierId > 0 && quantity > 0)) return res.json({ success: false, message: 'Invalid cylinder, supplier or quantity' });
          total = nc.price_ugx * quantity;
          notes = 'new_cylinder';
          status = 'pending';
        }

        const insertRow = {
          customer_id: customer.id, supplier_id: supplierId, cylinder_id: cylinderId,
          quantity, total_amount: total,
          delivery_address: customer.address, delivery_lat: customer.latitude, delivery_lng: customer.longitude,
          notes, payment_method, payment_network,
        };
        if (status) insertRow.status = status;

        const { data: order, error } = await supabase.from('orders').insert(insertRow).select().single();
        if (error) return res.json({ success: false, message: 'Failed to place order: ' + error.message });

        const { data: supplier } = await supabase.from('suppliers').select('user_id, company_name').eq('id', supplierId).single();
        // Real-time notification to both sides the moment an order is placed.
        await notify(supplier.user_id, 'New Order Received', `New order #${order.id} received from ${session.full_name} - UGX ${total.toLocaleString()}`, 'order');
        await notify(session.user_id, 'Order Placed Successfully', `Your order #${order.id} to ${supplier ? supplier.company_name : 'the supplier'} has been placed and is awaiting approval.`, 'success');
        return res.json({ success: true, message: 'Order placed successfully' });
      }

      case 'cancel_order': {
        if (!session || session.role !== 'customer') return res.status(403).json({ success: false, message: 'Unauthorized' });
        const customer = await getCustomerByUserId(session.user_id);
        const orderId = parseInt(req.body.order_id);
        const { data: order } = await supabase.from('orders').select('*').eq('id', orderId).eq('customer_id', customer.id).in('status', ['pending', 'approved']).single();
        if (!order) return res.json({ success: false, message: 'Cannot cancel this order' });
        await supabase.from('orders').update({ status: 'cancelled' }).eq('id', orderId);
        const { data: supplier } = await supabase.from('suppliers').select('user_id').eq('id', order.supplier_id).single();
        await notify(supplier.user_id, 'Order Cancelled', `Order #${orderId} has been cancelled by the customer`, 'order');
        return res.json({ success: true, message: 'Order cancelled' });
      }

      case 'edit_order': {
        if (!session || session.role !== 'customer') return res.status(403).json({ success: false, message: 'Unauthorized' });
        const newQty = parseInt(req.body.quantity);
        if (newQty < 1) return res.json({ success: false, message: 'Quantity must be at least 1' });
        const customer = await getCustomerByUserId(session.user_id);
        const orderId = parseInt(req.body.order_id);
        const { data: order } = await supabase.from('orders').select('*').eq('id', orderId).eq('customer_id', customer.id).single();
        if (!order) return res.json({ success: false, message: 'Order not found' });
        if (order.status !== 'pending') return res.json({ success: false, message: 'Only pending orders can be edited' });
        const newTotal = (order.total_amount / order.quantity) * newQty;
        await supabase.from('orders').update({ quantity: newQty, total_amount: newTotal }).eq('id', orderId);
        return res.json({ success: true, message: 'Order updated' });
      }

      case 'mark_delivered': {
        if (!session || session.role !== 'customer') return res.status(403).json({ success: false, message: 'Unauthorized' });
        const customer = await getCustomerByUserId(session.user_id);
        const orderId = parseInt(req.body.order_id);
        const { data: order } = await supabase.from('orders').select('*').eq('id', orderId).eq('customer_id', customer.id).in('status', ['approved', 'in_delivery']).single();
        if (!order) return res.json({ success: false, message: 'Order not found or not eligible for delivery' });
        await supabase.from('orders').update({ status: 'delivered' }).eq('id', orderId);
        const { data: supplier } = await supabase.from('suppliers').select('user_id').eq('id', order.supplier_id).single();
        await notify(supplier.user_id, 'Order Delivered', `Order #${orderId} has been marked as delivered by the customer`, 'success');
        return res.json({ success: true, message: 'Order marked as delivered' });
      }

      case 'get_cylinders': {
        const supplierId = parseInt(req.body.supplier_id);
        const { data } = await supabase
          .from('gas_cylinders')
          .select('id, size_kg, gas_type, price_per_refill, quantity_in_stock')
          .eq('supplier_id', supplierId).gt('quantity_in_stock', 0);
        return res.json({ success: true, cylinders: data || [] });
      }

      // ---------------- Shared: profile / notifications ----------------
      case 'update_profile':
      case 'update_admin_profile': {
        if (!session) return res.status(401).json({ success: false, message: 'Unauthorized' });
        const { full_name, email, phone, address, customer_name } = req.body;
        const current_password = req.body.current_password || '';
        const new_password = req.body.new_password || '';
        const confirm_password = req.body.confirm_password || '';

        if (new_password || current_password) {
          if (!current_password || !new_password || !confirm_password) {
            return res.json({ success: false, message: 'Please fill in all password fields' });
          }
          if (new_password !== confirm_password) return res.json({ success: false, message: 'New passwords do not match' });
          if (new_password.length < 6) return res.json({ success: false, message: 'New password must be at least 6 characters' });
          const { data: u } = await supabase.from('users').select('password').eq('id', session.user_id).single();
          const ok = u.password.startsWith('$2') ? await bcrypt.compare(current_password, u.password) : current_password === u.password;
          if (!ok) return res.json({ success: false, message: 'Current password is incorrect' });
          await supabase.from('users').update({ password: await bcrypt.hash(new_password, 10) }).eq('id', session.user_id);
        }

        await supabase.from('users').update({ full_name, email }).eq('id', session.user_id);
        if (session.role === 'customer') {
          await supabase.from('customers').update({ customer_name, phone, address }).eq('user_id', session.user_id);
        } else if (session.role === 'supplier') {
          await supabase.from('suppliers').update({ phone, address }).eq('user_id', session.user_id);
        }
        return res.json({ success: true, message: 'Profile updated successfully' });
      }

      case 'upload_profile_picture': {
        if (!session) return res.status(401).json({ success: false, message: 'Unauthorized' });
        const image_data = req.body.image_data;
        if (!image_data) return res.json({ success: false, message: 'No image data received' });
        await supabase.from('users').update({ profile_picture: image_data }).eq('id', session.user_id);
        return res.json({ success: true, message: 'Profile picture updated' });
      }

      case 'mark_notifications_read': {
        if (!session) return res.status(401).json({ success: false, message: 'Unauthorized' });
        await supabase.from('notifications').update({ is_read: true }).eq('user_id', session.user_id);
        return res.json({ success: true });
      }

      case 'mark_notification_read_one': {
        if (!session) return res.status(401).json({ success: false, message: 'Unauthorized' });
        await supabase.from('notifications').update({ is_read: true }).eq('id', req.body.notification_id).eq('user_id', session.user_id);
        return res.json({ success: true });
      }

      // ---------------- Google sign-in (mock, same as the original) ----------------
      case 'google_login': {
        const { email, name, google_id } = req.body;
        const { data: existing } = await supabase.from('users').select('*').eq('google_id', google_id).single();
        if (existing) {
          return res.json({ success: true, redirect: `/${existing.role}.html` });
        }
        const { data: user, error } = await supabase
          .from('users')
          .insert({ email, password: await bcrypt.hash(Math.random().toString(36), 10), full_name: name, role: 'customer', google_id })
          .select().single();
        if (error) return res.json({ success: false, message: 'Failed to create account' });
        await supabase.from('customers').insert({ user_id: user.id, customer_name: name, phone: 'N/A', address: 'Not provided' });
        return res.json({ success: true, redirect: '/customer.html' });
      }

      default:
        return res.json({ success: false, message: 'Unknown action' });
    }
  } catch (e) {
    return res.status(500).json({ success: false, message: e.message });
  }
}
