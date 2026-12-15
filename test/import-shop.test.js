/**
 * Import di un negozio da file JSON (scripts/import-shop.js) e CORS
 * delle API pubbliche di sola lettura, usate dai siti dei clienti.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongo;
let server;
let base;
const SHOP_FILE = path.join(__dirname, '..', 'shops', 'im-hair-studio.json');

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.CONFIG_PATH = path.join(__dirname, 'fixtures', 'config.json');
  process.env.MONGODB_URI = mongo.getUri('booking-import');
  process.env.NODE_ENV = 'test';
  process.env.ADMIN_USERNAME = 'admin';
  process.env.ADMIN_PASSWORD = 'password-di-test';
  process.env.SESSION_SECRET = 'test-secret';
  const { connectDb } = require('../src/db');
  const { bootstrap } = require('../src/services/bootstrap');
  const { createApp } = require('../src/app');
  await connectDb();
  await bootstrap();
  await new Promise((resolve) => {
    server = createApp().listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; resolve(); });
  });
});

test.after(async () => {
  await new Promise((r) => server.close(r));
  await require('mongoose').connection.close();
  await mongo.stop();
});

test('import crea il negozio con servizi, categorie, orari e titolare', async () => {
  const { importShop } = require('../scripts/import-shop');
  const data = require(SHOP_FILE);
  const first = await importShop(data);
  assert.ok(first.created);
  assert.equal(first.created.owner.username, 'imhairstudio');
  assert.ok(first.created.owner.password.length >= 8);

  const services = await (await fetch(`${base}/api/services?shop=im-hair-studio`)).json();
  assert.equal(services.length, data.services.length);
  assert.ok(services.some((s) => s.category === 'Trattamenti tricologici'));

  const hours = await (await fetch(`${base}/api/opening-hours?shop=im-hair-studio`)).json();
  assert.deepEqual(hours['1'], []); // lunedi' chiuso
  assert.equal(hours['2'][0].start, '09:00');

  // Secondo import: aggiorna, non duplica i servizi
  const again = await importShop(data);
  assert.equal(again.created, null);
  const after = await (await fetch(`${base}/api/services?shop=im-hair-studio`)).json();
  assert.equal(after.length, data.services.length);
});

test('CORS: le API di sola lettura sono leggibili dai siti dei clienti', async () => {
  const origin = { Origin: 'https://www.imhairstudio.it' };
  const res = await fetch(`${base}/api/services?shop=im-hair-studio`, { headers: origin });
  assert.equal(res.headers.get('access-control-allow-origin'), '*');

  const pre = await fetch(`${base}/api/services?shop=im-hair-studio`, { method: 'OPTIONS', headers: origin });
  assert.equal(pre.status, 204);

  // Disponibilita' e prenotazioni restano senza CORS (passano dal widget)
  const avail = await fetch(`${base}/api/availability/days?shop=im-hair-studio`, { headers: origin });
  assert.equal(avail.headers.get('access-control-allow-origin'), null);
});

test('file negozio: applicato una volta per versione, appuntamenti di esempio aggiunti e poi tolti', async () => {
  const { applyShopFiles, refreshShopDemo, importShop } = require('../src/services/shopFiles');
  const { Business, Booking } = require('../src/models');
  const data = require(SHOP_FILE);

  await applyShopFiles();
  const b = await Business.findOne({ slug: data.slug }).lean();
  assert.equal(b.shopFileVersion, data.version);

  // Un servizio cambiato dal pannello non viene sovrascritto finché la versione non sale
  const { Service } = require('../src/models');
  await Service.updateOne({ businessId: data.slug, name: 'Taglio uomo' }, { $set: { priceCents: 2200 } });
  await applyShopFiles();
  assert.equal((await Service.findOne({ businessId: data.slug, name: 'Taglio uomo' })).priceCents, 2200);

  const added = await refreshShopDemo({ ...data, demo: { enabled: true, daysToFill: 7, fillRatio: 0.5, profile: 'salone' } });
  assert.ok(added > 0);
  const demo = await Booking.countDocuments({ businessId: data.slug, isDemo: true });
  assert.equal(demo, added);
  // Nessuna email per gli appuntamenti di esempio: non hanno link personale
  assert.equal(await Booking.countDocuments({ businessId: data.slug, isDemo: true, manageToken: { $exists: true } }), 0);

  await importShop({ ...data, demo: { enabled: false } });
  assert.equal(await Booking.countDocuments({ businessId: data.slug, isDemo: true }), 0);
});
