/**
 * Richieste di prodotti dallo shop ("borsa"): il cliente lascia nome,
 * telefono ed email facoltativa, ritira e paga in salone.
 *
 * Avvisi al titolare: notifica push sull'app del pannello e, come riserva,
 * un'email all'indirizzo scelto nel pannello (Shop → Email per gli ordini,
 * altrimenti quello degli avvisi). Niente SMS né WhatsApp.
 */
const mongoose = require('mongoose');
const config = require('../config');
const mailer = require('./mailer');
const { Order, Product, Booking, KeyValue } = require('../models');
const { parseCustomer, phoneKey } = require('./bookingService');
const { notifyShop } = require('./pushService');
const { renderEmail, formatPrice, formatDate, publicUrl, whatsappUrl } = require('./notifications/layout');
const { badRequest, notFound } = require('../utils/errors');
const { ORDER_STATUS } = require('../models/Order');

const MAX_LINES = 20;

function serializeOrder(o) {
  return {
    id: String(o._id),
    number: o.number,
    customer: { name: o.customer.name, phone: o.customer.phone, email: o.customer.email || '' },
    items: o.items.map((i) => ({
      productId: i.productId ? String(i.productId) : null, name: i.name, brand: i.brand, variant: i.variant, price: i.priceCents / 100, qty: i.qty,
    })),
    total: o.totalCents / 100,
    notes: o.notes || '',
    pickupDate: o.pickupDate || '',
    source: o.source,
    status: o.status,
    createdAt: o.createdAt,
  };
}

async function nextNumber(businessId) {
  const doc = await KeyValue.findOneAndUpdate(
    { key: `orders:${businessId}` }, { $inc: { value: 1 } }, { upsert: true, new: true }
  );
  return doc.value;
}

async function parseItems(businessId, rawItems) {
  if (!Array.isArray(rawItems) || !rawItems.length) throw badRequest('La borsa è vuota');
  if (rawItems.length > MAX_LINES) throw badRequest('Troppi prodotti in una sola richiesta');
  const ids = rawItems.map((i) => i && i.id).filter((id) => mongoose.isValidObjectId(id));
  const products = await Product.find({ businessId, _id: { $in: ids } });
  const byId = new Map(products.map((p) => [String(p._id), p]));
  return rawItems.map((raw) => {
    const product = byId.get(String(raw && raw.id));
    if (!product) throw badRequest('Uno dei prodotti non è più disponibile: ricarica la pagina');
    if (!product.available) throw badRequest(`"${product.name}" è esaurito: toglilo dalla borsa`);
    const qty = Math.round(Number(raw.qty) || 1);
    if (qty < 1 || qty > 20) throw badRequest('Quantità non valida');
    const variant = String(raw.variant || '').trim().slice(0, 60);
    if (variant && !product.variants.includes(variant)) throw badRequest(`Variante non valida per "${product.name}"`);
    return { productId: product._id, name: product.name, brand: product.brand, variant, priceCents: product.priceCents, qty };
  });
}

/**
 * Crea una richiesta. `manageToken` (facoltativo) = ordine aggiunto alla fine
 * di una prenotazione: i dati del cliente sono quelli della prenotazione e i
 * prodotti si ritirano all'appuntamento.
 */
async function createOrder(business, body = {}, { source = 'shop' } = {}) {
  let customer;
  let booking = null;
  if (body.manageToken) {
    if (!/^[a-f0-9]{32}$/.test(String(body.manageToken))) throw badRequest('Prenotazione non valida');
    booking = await Booking.findOne({ manageToken: body.manageToken, businessId: business.slug, status: 'confirmed' });
    if (!booking) throw notFound('Prenotazione non trovata');
    const c = booking.customer;
    customer = { name: c.name, phone: c.phone, email: c.email || '', phoneKey: c.phoneKey || phoneKey(c.phone) };
  } else {
    customer = parseCustomer(body.customer || {});
  }
  const items = await parseItems(business.slug, body.items);
  const order = await Order.create({
    businessId: business.slug,
    number: await nextNumber(business.slug),
    customer,
    items,
    totalCents: items.reduce((sum, i) => sum + i.priceCents * i.qty, 0),
    notes: String(body.notes || '').trim().slice(0, 500),
    bookingId: booking ? booking._id : undefined,
    pickupDate: booking ? booking.date : '',
    source: booking ? 'booking' : source,
  });
  if (source !== 'admin') {
    // Avvisi in background: la risposta al cliente non aspetta
    Promise.resolve().then(() => notifyNewOrder(business, order)).catch((err) => console.error('[ordini]', err.message));
  }
  return order;
}

function itemLine(i) {
  return `${i.qty > 1 ? `${i.qty} × ` : ''}${i.brand ? `${i.brand} ` : ''}${i.name}${i.variant ? ` (${i.variant})` : ''}`;
}

function buildOrderEmail(business, order) {
  const tel = `tel:${order.customer.phone.replace(/[^+\d]/g, '')}`;
  const rows = [
    ['Cliente', order.customer.name],
    ['Telefono', order.customer.phone],
  ];
  if (order.customer.email) rows.push(['Email', order.customer.email]);
  order.items.forEach((i, n) => rows.push([n ? '' : 'Prodotti', `${itemLine(i)} · ${formatPrice(i.priceCents * i.qty, business)}`]));
  rows.push(['Totale', `${formatPrice(order.totalCents, business)} (si paga in salone)`]);
  if (order.pickupDate) rows.push(['Ritiro', `all'appuntamento di ${formatDate(order.pickupDate, business.locale)}`]);
  if (order.notes) rows.push(['Note', order.notes]);
  const panel = publicUrl('/admin#shop');
  const { html, text } = renderEmail({
    business,
    eyebrow: `Richiesta prodotti n. ${order.number}`,
    title: order.customer.name,
    intro: 'vuole ritirare questi prodotti in salone. Preparali e, se serve, chiamalo per confermare.',
    rows,
    button: panel ? { href: panel, label: 'Apri le richieste' } : null,
    actions: [{ href: tel, label: 'Chiama' }, { href: whatsappUrl(order.customer.phone), label: 'WhatsApp' }],
    footer: "Ricevi questa email perché l'indirizzo è impostato nel pannello (Shop → Email per gli ordini).",
    links: { Telefono: tel },
  });
  return {
    subject: `Richiesta prodotti: ${order.customer.name} (${order.items.length} ${order.items.length === 1 ? 'prodotto' : 'prodotti'})`,
    text, html, replyTo: order.customer.email || undefined, fromName: `Shop ${business.name}`,
  };
}

function buildCustomerOrderEmail(business, order) {
  const rows = order.items.map((i, n) => [n ? '' : 'Prodotti', `${itemLine(i)} · ${formatPrice(i.priceCents * i.qty, business)}`]);
  rows.push(['Totale', `${formatPrice(order.totalCents, business)}, si paga in salone`]);
  if (business.address) rows.push(['Dove', business.address]);
  const { html, text } = renderEmail({
    business,
    eyebrow: 'Richiesta ricevuta',
    title: `Grazie, ${order.customer.name.split(' ')[0]}!`,
    intro: order.pickupDate
      ? `Abbiamo ricevuto la tua richiesta: trovi i prodotti pronti al tuo appuntamento di ${formatDate(order.pickupDate, business.locale)}.`
      : 'Abbiamo ricevuto la tua richiesta: ti contattiamo appena i prodotti sono pronti per il ritiro in salone.',
    rows,
    footer: `Hai ricevuto questa email perché hai richiesto dei prodotti a ${business.name}.`,
  });
  return { subject: `Richiesta prodotti ricevuta · ${business.name}`, text, html, replyTo: business.email || undefined, fromName: business.name };
}

async function notifyNewOrder(business, order) {
  const count = order.items.reduce((n, i) => n + i.qty, 0);
  await notifyShop(business.slug, {
    title: 'Nuova richiesta prodotti',
    body: `${order.customer.name} · ${count} ${count === 1 ? 'prodotto' : 'prodotti'} · ${formatPrice(order.totalCents, business)}`,
    url: '/admin#shop',
    tag: `o-${order._id}`,
  });
  const isDemoShop = config.demo.enabled && business.slug === config.platform.demoShop;
  if (!mailer.isEnabled() || isDemoShop) return;
  const to = (business.shop && business.shop.orderEmail) || business.notifyEmail;
  if (to) await mailer.sendMail({ to, ...buildOrderEmail(business, order) }).catch((err) => console.error('[ordini] Email al negozio:', err.message));
  if (order.customer.email) {
    await mailer.sendMail({ to: order.customer.email, ...buildCustomerOrderEmail(business, order) })
      .catch((err) => console.error('[ordini] Email al cliente:', err.message));
  }
}

function listOrders(businessId, { status, limit = 100 } = {}) {
  const query = { businessId };
  if (status === 'aperti') query.status = { $in: ['nuovo', 'pronto'] };
  else if (ORDER_STATUS.includes(status)) query.status = status;
  return Order.find(query).sort({ createdAt: -1 }).limit(Math.min(Number(limit) || 100, 300));
}

async function updateOrderStatus(businessId, id, status) {
  if (!ORDER_STATUS.includes(status)) throw badRequest('Stato non valido');
  if (!mongoose.isValidObjectId(id)) throw notFound('Richiesta non trovata');
  const order = await Order.findOneAndUpdate({ _id: id, businessId }, { $set: { status, statusAt: new Date() } }, { new: true });
  if (!order) throw notFound('Richiesta non trovata');
  return order;
}

module.exports = { createOrder, listOrders, updateOrderStatus, serializeOrder, buildOrderEmail, notifyNewOrder };
