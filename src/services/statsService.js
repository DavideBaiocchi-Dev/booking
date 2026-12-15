/**
 * Statistiche semplici del mese per il pannello: appuntamenti, incasso
 * stimato (prezzi del listino), servizi e prodotti più richiesti, confronto
 * con il mese precedente. Escluse le prenotazioni finte della demo.
 */
const { Booking, Order } = require('../models');
const { nowInTimezone } = require('../utils/time');
const { badRequest } = require('../utils/errors');

function monthRange(month) {
  const [y, m] = month.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  return { from: `${month}-01`, to: `${next}-01`, prev, next };
}

async function monthStats(business, month) {
  const { from, to } = monthRange(month);
  const businessId = business.slug;
  const [bookings, cancelled, orders] = await Promise.all([
    Booking.find({ businessId, status: 'confirmed', date: { $gte: from, $lt: to } }, { serviceName: 1, priceCents: 1, 'customer.phoneKey': 1, source: 1 }).lean(),
    Booking.countDocuments({ businessId, status: 'cancelled', date: { $gte: from, $lt: to } }),
    Order.find({
      businessId, status: { $ne: 'annullato' },
      createdAt: { $gte: new Date(`${from}T00:00:00Z`), $lt: new Date(`${to}T00:00:00Z`) },
    }, { items: 1, totalCents: 1 }).lean(),
  ]);
  const services = new Map();
  for (const b of bookings) services.set(b.serviceName, (services.get(b.serviceName) || 0) + 1);
  const products = new Map();
  for (const o of orders) {
    for (const i of o.items) {
      const name = `${i.brand ? `${i.brand} ` : ''}${i.name}`;
      products.set(name, (products.get(name) || 0) + i.qty);
    }
  }
  const top = (map) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count }));
  return {
    month,
    appointments: bookings.length,
    online: bookings.filter((b) => b.source === 'online').length,
    cancelled,
    customers: new Set(bookings.map((b) => b.customer && b.customer.phoneKey).filter(Boolean)).size,
    revenue: bookings.reduce((s, b) => s + (b.priceCents || 0), 0) / 100,
    orders: orders.length,
    ordersTotal: orders.reduce((s, o) => s + (o.totalCents || 0), 0) / 100,
    topServices: top(services),
    topProducts: top(products),
  };
}

async function getStats(business, month) {
  const current = month || nowInTimezone(business.timezone).date.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(current)) throw badRequest('Mese non valido');
  const { prev, next } = monthRange(current);
  const [thisMonth, previous] = await Promise.all([monthStats(business, current), monthStats(business, prev)]);
  return { ...thisMonth, previous, prevMonth: prev, nextMonth: next };
}

module.exports = { getStats };
