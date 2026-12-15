/**
 * Shop (prodotti e richieste), abbinamenti, spostamento dal link, schede
 * cliente, statistiche, calendario a colori, app e notifiche del pannello.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongo;
let server;
let base;
const SUPER = { username: 'admin', password: 'password-di-test' };
const sent = [];

function client() {
  let cookie = '';
  return async function call(method, url, body) {
    const h = { Accept: 'application/json' };
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (cookie) h.Cookie = cookie;
    const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null) };
  };
}

const time = () => require('../src/utils/time');

function nextTuesday() {
  const { nowInTimezone, addDays, weekdayOf } = time();
  let d = addDays(nowInTimezone('Europe/Rome').date, 2);
  while (weekdayOf(d) !== 2) d = addDays(d, 1);
  return d;
}

/** Data e ora tra `minutes` minuti (fuso del negozio), arrotondate ai 5 minuti. */
function inMinutes(minutes) {
  const { nowInTimezone, addDays, fromMinutes } = time();
  const now = nowInTimezone('Europe/Rome');
  let total = Math.ceil((now.minutes + minutes) / 5) * 5;
  const date = addDays(now.date, Math.floor(total / 1440));
  total %= 1440;
  // Il servizio deve finire entro la mezzanotte
  if (total > 1440 - 60) total = 1440 - 60;
  return { date, time: fromMinutes(total) };
}

/** Le email partono in modo asincrono: aspetta che ne arrivino `n` (o che scada il tempo). */
async function waitForMails(n, ms = 2000) {
  const end = Date.now() + ms;
  while (sent.length < n && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
}
const mailsTo = (to) => sent.filter((m) => m.to === to);

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.CONFIG_PATH = path.join(__dirname, 'fixtures', 'config.json');
  process.env.MONGODB_URI = mongo.getUri('booking-shop');
  process.env.NODE_ENV = 'test';
  process.env.ADMIN_USERNAME = SUPER.username;
  process.env.ADMIN_PASSWORD = SUPER.password;
  process.env.BOOKING_RATE_LIMIT = '1000';
  process.env.SESSION_SECRET = 'test-secret';
  process.env.PUBLIC_URL = 'https://booking.example.com';
  require('../src/services/mailer').setTransport({ sendMail: async (msg) => { sent.push(msg); } });
  const { connectDb } = require('../src/db');
  const { bootstrap } = require('../src/services/bootstrap');
  const { registerIntegrations } = require('../src/services/integrations');
  const { createApp } = require('../src/app');
  await connectDb();
  await bootstrap();
  registerIntegrations();
  await new Promise((resolve) => {
    server = createApp().listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; resolve(); });
  });
});

test.after(async () => {
  await new Promise((r) => server.close(r));
  await require('mongoose').connection.close();
  await mongo.stop();
});


const superAdmin = client();
const owner = client();
const other = client(); // titolare di un altro negozio
const anon = client();
let service;
let tokenOf;

test('preparazione: due negozi, prodotti e abbinamenti', async () => {
  await superAdmin('POST', '/admin/api/login', SUPER);
  const a = (await superAdmin('POST', '/admin/api/platform/shops', { name: 'Salone Luna', type: 'parrucchiere' })).data;
  const b = (await superAdmin('POST', '/admin/api/platform/shops', { name: 'Salone Stella', type: 'parrucchiere' })).data;
  await owner('POST', '/admin/api/login', { username: a.owner.username, password: a.owner.password });
  await other('POST', '/admin/api/login', { username: b.owner.username, password: b.owner.password });
  service = (await anon('GET', '/api/services?shop=salone-luna')).data[0];
  const r = await owner('PUT', '/admin/api/business', {
    notifyEmail: 'avvisi@luna.example',
    shop: { orderEmail: 'ordini@luna.example', brands: ['Davines', 'davines', 'Framesi'], recommendedLabel: 'Consigliato da Ida', pairings: { [service.name]: ['x1', 'x2'] } },
  });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.shop.brands, ['Davines', 'Framesi'], 'niente doppioni');
  assert.equal((await owner('PUT', '/admin/api/business', { shop: { orderEmail: 'non-email' } })).status, 400);
});

let p1;
let p2;
test('prodotti: il titolare li gestisce, il sito li legge (anche da un altro dominio)', async () => {
  const created = await owner('POST', '/admin/api/products', { name: 'Shampoo Luce', brand: 'Davines', category: 'Shampoo', price: '24,40', size: '250 ml', variants: 'Piccolo, Grande', recommended: true });
  assert.equal(created.status, 201);
  assert.equal(created.data.price, 24.4);
  assert.deepEqual(created.data.variants, ['Piccolo', 'Grande']);
  p1 = created.data;
  p2 = (await owner('POST', '/admin/api/products', { name: 'Olio', brand: 'Framesi', price: 30 })).data;
  assert.equal((await owner('POST', '/admin/api/products', { name: '', price: 3 })).status, 400);
  assert.equal((await owner('POST', '/admin/api/products', { name: 'X', price: -1 })).status, 400);
  // Codici per gli abbinamenti
  const { Product } = require('../src/models');
  await Product.updateOne({ _id: p1.id }, { code: 'x1' });
  await Product.updateOne({ _id: p2.id }, { code: 'x2' });

  // Un altro negozio non vede né modifica i prodotti
  assert.equal((await other('GET', '/admin/api/products')).data.length, 0);
  assert.equal((await other('PUT', `/admin/api/products/${p1.id}`, { available: false })).status, 404);

  const res = await fetch(`${base}/api/products?shop=salone-luna`, { headers: { Origin: 'https://www.salone-luna.it' } });
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  const pub = await res.json();
  assert.equal(pub.recommendedLabel, 'Consigliato da Ida');
  assert.equal(pub.products.length, 2);
  assert.equal(pub.products[0].recommended, true);

  // Esaurito con un tocco
  const off = await owner('PUT', `/admin/api/products/${p2.id}`, { available: false });
  assert.equal(off.data.available, false);
});

test('richiesta prodotti dal sito: avviso al titolare, niente pagamento online', async () => {
  const pre = await fetch(`${base}/api/orders?shop=salone-luna`, { method: 'OPTIONS', headers: { Origin: 'https://www.salone-luna.it', 'Access-Control-Request-Method': 'POST' } });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-methods'), /POST/);

  const bad = await anon('POST', '/api/orders?shop=salone-luna', { customer: { name: 'Anna Blu', phone: '3331112222' }, items: [{ id: p2.id }] });
  assert.equal(bad.status, 400, 'un prodotto esaurito non si può chiedere');
  assert.equal((await anon('POST', '/api/orders?shop=salone-luna', { customer: { name: 'Anna Blu', phone: '3331112222' }, items: [] })).status, 400);
  assert.equal((await anon('POST', '/api/orders?shop=salone-luna', { customer: { name: 'Anna Blu', phone: '3331112222' }, items: [{ id: p1.id, variant: 'Enorme' }] })).status, 400);

  const before = sent.length;
  const ok = await anon('POST', '/api/orders?shop=salone-luna', {
    customer: { name: 'Anna Blu', phone: '333 111 2222', email: 'anna@example.com' }, items: [{ id: p1.id, qty: 2, variant: 'Grande' }],
  });
  assert.equal(ok.status, 201);
  assert.equal(ok.data.total, 48.8);
  assert.equal(ok.data.number, 1);
  assert.equal(ok.data.customer, undefined, 'la risposta pubblica non ripete i dati del cliente');
  await waitForMails(before + 2);
  const toShop = sent.find((m) => m.to === 'ordini@luna.example');
  assert.ok(toShop, "email all'indirizzo per gli ordini");
  assert.match(toShop.text, /Anna Blu/);
  assert.match(toShop.text, /333 111 2222/);
  assert.match(toShop.text, /Shampoo Luce/);
  assert.ok(sent.find((m) => m.to === 'anna@example.com'), 'conferma al cliente');

  const list = await owner('GET', '/admin/api/orders?status=aperti');
  assert.equal(list.data.length, 1);
  const done = await owner('PUT', `/admin/api/orders/${list.data[0].id}`, { status: 'ritirato' });
  assert.equal(done.data.status, 'ritirato');
  assert.equal((await owner('GET', '/admin/api/orders?status=aperti')).data.length, 0);
  assert.equal((await other('GET', '/admin/api/orders')).data.length, 0);
});

test('dopo la prenotazione: prodotti abbinati e ritiro all\'appuntamento', async () => {
  const { nowInTimezone, addDays, weekdayOf } = time();
  let d = addDays(nowInTimezone('Europe/Rome').date, 2);
  while (weekdayOf(d) !== 2) d = addDays(d, 1);
  const res = await anon('POST', '/api/bookings?shop=salone-luna', { serviceId: service.id, date: d, time: '10:00', customer: { name: 'Anna Blu', phone: '3331112222' } });
  assert.equal(res.status, 201);
  assert.deepEqual(res.data.suggestions.map((p) => p.code), ['x1'], 'solo i prodotti disponibili');
  const token = res.data.manageUrl.split('/').pop();
  tokenOf = { token, date: d };
  const order = await anon('POST', '/api/orders?shop=salone-luna', { manageToken: token, items: [{ id: p1.id }] });
  assert.equal(order.status, 201);
  assert.equal(order.data.pickupDate, d);
  assert.equal((await anon('POST', '/api/orders?shop=salone-stella', { manageToken: token, items: [{ id: p1.id }] })).status, 404);
});

test('il cliente sposta l\'appuntamento dal suo link', async () => {
  const info = await anon('GET', `/api/manage/${tokenOf.token}`);
  assert.equal(info.data.canMove, true);
  const taken = await anon('POST', `/api/manage/${tokenOf.token}/move`, { date: tokenOf.date, time: '03:00' });
  assert.equal(taken.status, 409, 'fuori orario: non si può');
  const moved = await anon('POST', `/api/manage/${tokenOf.token}/move`, { date: tokenOf.date, time: '11:00' });
  assert.equal(moved.status, 200);
  assert.equal(moved.data.start, '11:00');
});

test('scheda cliente: creata da sola, con note e storico', async () => {
  const list = await owner('GET', '/admin/api/customers?q=anna');
  assert.equal(list.data.length, 1);
  assert.equal(list.data[0].orders, 2);
  const byPhone = await owner('GET', '/admin/api/customers?q=1112');
  assert.equal(byPhone.data.length, 1);
  const key = list.data[0].key;
  assert.equal((await owner('PUT', `/admin/api/customers/${key}/notes`, { notes: 'Colore: 6.3 + 7.43, 20 vol' })).status, 200);
  const card = await owner('GET', `/admin/api/customers/${key}`);
  assert.equal(card.data.notes, 'Colore: 6.3 + 7.43, 20 vol');
  assert.equal(card.data.bookings.length, 1);
  assert.equal(card.data.orders.length, 2);
  assert.equal(card.data.email, 'anna@example.com');
  assert.equal((await other('GET', `/admin/api/customers/${key}`)).status, 404, 'un altro negozio non la vede');
});

test('statistiche del mese con il confronto', async () => {
  const st = await owner('GET', `/admin/api/stats?month=${tokenOf.date.slice(0, 7)}`);
  assert.equal(st.status, 200);
  assert.equal(st.data.appointments, 1);
  assert.equal(st.data.topServices[0].name, service.name);
  assert.ok(st.data.previous);
  assert.equal((await owner('GET', '/admin/api/stats?month=2026-13')).status, 400);
});

test('calendario a colori: il widget riceve anche gli orari occupati', async () => {
  const q = `/api/availability?shop=salone-luna&serviceId=${service.id}&date=${tokenOf.date}`;
  assert.equal((await anon('GET', q)).data.busy, undefined);
  await owner('PUT', '/admin/api/settings', { showBusySlots: true });
  const r = await anon('GET', q);
  assert.ok(r.data.busy.includes('11:00'));
  assert.ok(!r.data.slots.includes('11:00'));
});

test('promemoria e recensioni si impostano dal pannello', async () => {
  const s = await owner('PUT', '/admin/api/settings', { reminderAt: '19:30', reminderHours: 24, reviewDelayMinutes: 180 });
  assert.equal(s.data.reminderAt, '19:30');
  assert.equal(s.data.reviewDelayMinutes, 180);
  assert.equal((await owner('PUT', '/admin/api/settings', { reminderAt: '25:00' })).status, 400);
});

test('app del pannello: manifest con il nome del negozio e chiave per le notifiche', async () => {
  const res = await fetch(`${base}/admin/manifest.webmanifest?shop=salone-luna`);
  const m = await res.json();
  assert.equal(m.name, 'Salone Luna · Agenda');
  assert.equal(m.display, 'standalone');
  const push = await owner('GET', '/admin/api/push');
  assert.match(push.data.publicKey, /^[A-Za-z0-9_-]{80,}$/);
  assert.equal(push.data.devices, 0);
  const sub = await owner('POST', '/admin/api/push/subscribe', { subscription: { endpoint: 'https://push.example.com/abc', keys: { p256dh: 'k', auth: 'a' } } });
  assert.equal(sub.data.devices, 1);
  assert.equal((await owner('POST', '/admin/api/push/subscribe', { subscription: { endpoint: 'javascript:x' } })).status, 400);
  assert.equal((await owner('POST', '/admin/api/push/unsubscribe', { endpoint: 'https://push.example.com/abc' })).data.devices, 0);
  assert.equal((await anon('GET', '/admin/api/push')).status, 401);
});

test('durata nascosta ai clienti: niente minuti in widget ed email', async () => {
  assert.equal((await owner('PUT', '/admin/api/settings', { showDuration: false })).data.showDuration, false);
  assert.equal((await anon('GET', '/api/business?shop=salone-luna')).data.showDuration, false);
  const { nowInTimezone, addDays, weekdayOf } = time();
  let d = addDays(nowInTimezone('Europe/Rome').date, 9);
  while (weekdayOf(d) !== 2) d = addDays(d, 1);
  const before = sent.length;
  const res = await anon('POST', '/api/bookings?shop=salone-luna', { serviceId: service.id, date: d, time: '15:00', customer: { name: 'Rita Gialli', phone: '3339998887', email: 'rita@example.com' } });
  assert.equal(res.status, 201);
  await waitForMails(before + 1);
  const mail = sent.find((m) => m.to === 'rita@example.com');
  assert.ok(mail, 'conferma inviata');
  assert.doesNotMatch(mail.text, /Durata/);
  const token = res.data.manageUrl.split('/').pop();
  assert.equal((await anon('GET', `/api/manage/${token}`)).data.showDuration, false);
});
