/**
 * Schede cliente: nascono da sole dalle prenotazioni e dalle richieste di
 * prodotti (stesso numero di telefono = stesso cliente). Il titolare può
 * aggiungere note libere (es. la formula del colore).
 */
const { Booking, Order, CustomerNote } = require('../models');
const { phoneKey } = require('./bookingService');
const { serializeBooking } = require('./bookingService');
const { serializeOrder } = require('./orderService');
const { nowInTimezone } = require('../utils/time');
const { badRequest, notFound } = require('../utils/errors');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function listCustomers(business, q = '') {
  const businessId = business.slug;
  const today = nowInTimezone(business.timezone).date;
  const text = String(q || '').trim().slice(0, 60);
  const match = { businessId, 'customer.phoneKey': { $nin: ['', null] } };
  if (text) {
    const digits = text.replace(/\D/g, '');
    match.$or = [{ 'customer.name': { $regex: escapeRegex(text), $options: 'i' } }];
    if (digits.length >= 3) match.$or.push({ 'customer.phoneKey': { $regex: escapeRegex(digits) } });
  }
  const [fromBookings, fromOrders] = await Promise.all([
    Booking.aggregate([
      { $match: match },
      { $sort: { date: 1, startMinutes: 1 } },
      {
        $group: {
          _id: '$customer.phoneKey',
          name: { $last: '$customer.name' },
          phone: { $last: '$customer.phone' },
          email: { $max: '$customer.email' },
          visits: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'confirmed'] }, { $lt: ['$date', today] }] }, 1, 0] } },
          lastDate: { $max: { $cond: [{ $and: [{ $eq: ['$status', 'confirmed'] }, { $lt: ['$date', today] }] }, '$date', null] } },
          nextDate: { $min: { $cond: [{ $and: [{ $eq: ['$status', 'confirmed'] }, { $gte: ['$date', today] }] }, '$date', null] } },
        },
      },
    ]),
    Order.aggregate([
      { $match: match },
      { $group: { _id: '$customer.phoneKey', name: { $last: '$customer.name' }, phone: { $last: '$customer.phone' }, email: { $max: '$customer.email' }, orders: { $sum: 1 } } },
    ]),
  ]);
  const map = new Map();
  for (const c of fromBookings) map.set(c._id, { key: c._id, name: c.name, phone: c.phone, email: c.email || '', visits: c.visits, lastDate: c.lastDate || '', nextDate: c.nextDate || '', orders: 0 });
  for (const o of fromOrders) {
    const c = map.get(o._id) || { key: o._id, name: o.name, phone: o.phone, email: o.email || '', visits: 0, lastDate: '', nextDate: '', orders: 0 };
    c.orders = o.orders;
    if (!c.email && o.email) c.email = o.email;
    map.set(o._id, c);
  }
  return [...map.values()]
    .sort((a, b) => (b.nextDate || b.lastDate || '').localeCompare(a.nextDate || a.lastDate || '') || a.name.localeCompare(b.name))
    .slice(0, 80);
}

async function getCustomer(business, key) {
  const k = phoneKey(key);
  if (k.length < 5) throw notFound('Cliente non trovato');
  const businessId = business.slug;
  const [bookings, orders, note] = await Promise.all([
    Booking.find({ businessId, 'customer.phoneKey': k }).sort({ date: -1, startMinutes: -1 }).limit(200),
    Order.find({ businessId, 'customer.phoneKey': k }).sort({ createdAt: -1 }).limit(100),
    CustomerNote.findOne({ businessId, phoneKey: k }).lean(),
  ]);
  if (!bookings.length && !orders.length && !note) throw notFound('Cliente non trovato');
  const latest = bookings[0] || orders[0];
  const email = [...bookings, ...orders].map((x) => x.customer.email).find(Boolean) || '';
  return {
    key: k,
    name: latest ? latest.customer.name : '',
    phone: latest ? latest.customer.phone : '',
    email,
    notes: note ? note.notes : '',
    bookings: bookings.map(serializeBooking),
    orders: orders.map(serializeOrder),
  };
}

async function saveNotes(business, key, notes) {
  const k = phoneKey(key);
  if (k.length < 5) throw badRequest('Cliente non valido');
  const text = String(notes ?? '').slice(0, 5000);
  await CustomerNote.updateOne({ businessId: business.slug, phoneKey: k }, { $set: { notes: text } }, { upsert: true });
  return { notes: text };
}

module.exports = { listCustomers, getCustomer, saveNotes };
