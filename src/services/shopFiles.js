/**
 * Negozi preparati da file: shops/<codice>.json
 *
 * Permettono di preparare un cliente (dati, servizi con categorie, orari,
 * regole) nella repo e di metterlo online con un semplice push: sulla VM
 * l'aggiornamento automatico riavvia il server e all'avvio il file viene
 * applicato. Il pannello resta il posto dove il titolare cambia le cose:
 * un file viene riapplicato SOLO quando il suo "version" aumenta.
 *
 * Campi principali del file:
 *   "slug", "name", "type", "ownerUsername"   negozio e titolare
 *   "version": 2          aumentalo per riapplicare il file
 *   "business": {…}       dati e colori (come nel pannello → Negozio)
 *   "openingHours": {…}   orari, "rules": {…} regole di prenotazione
 *   "services": […]       listino (sostituisce quello esistente)
 *   "demo": { "enabled": true, "daysToFill": 14, "fillRatio": 0.4, "profile": "salone" }
 *       appuntamenti di esempio (isDemo, senza notifiche) per mostrare il
 *       pannello e il widget "vivi" PRIMA che il negozio parta davvero.
 *       Con "enabled": false (e version aumentata) vengono cancellati.
 *
 * Per lanciarlo a mano: node scripts/import-shop.js shops/<codice>.json
 */
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { importProducts } = require('./productService');
const { Business, Service } = require('../models');
const { createBusiness, updateBusiness, getBusiness } = require('./businessService');
const { getSettings, updateSettings } = require('./settingsService');
const { createService } = require('./catalogService');
const { clearDemoBookings, fillDay } = require('./demoService');
const { Booking } = require('../models');
const { addDays, nowInTimezone } = require('../utils/time');

const SHOPS_DIR = path.join(config.ROOT, 'shops');
const DEMO_REFRESH_MS = 6 * 60 * 60 * 1000;

function readShopFiles() {
  if (!fs.existsSync(SHOPS_DIR)) return [];
  return fs.readdirSync(SHOPS_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(SHOPS_DIR, f), 'utf8'));
      } catch (err) {
        console.error(`[negozi] ${f} non valido:`, err.message);
        return null;
      }
    })
    .filter((d) => d && d.slug);
}

async function replaceServices(slug, services) {
  await Service.deleteMany({ businessId: slug });
  for (const [i, s] of services.entries()) {
    // eslint-disable-next-line no-await-in-loop
    await createService(slug, { ...s, sortOrder: i });
  }
}

/**
 * Crea o aggiorna un negozio dai dati del file.
 * replace: sostituisce anche i servizi (sempre, per un negozio nuovo).
 */
async function importShop(data, { replace = false } = {}) {
  const { slug, name, type, ownerUsername, ownerPassword, business = {}, openingHours, rules = {}, services = [] } = data;
  let created = null;
  if (!(await Business.exists({ slug }))) {
    created = await createBusiness({ name, slug, type, ownerUsername, ownerPassword });
    replace = true;
  }
  await updateBusiness(slug, { name, ...business });
  await updateSettings(slug, { ...rules, ...(openingHours ? { openingHours } : {}) });
  if (replace && services.length) await replaceServices(slug, services);
  // Prodotti dello shop: aggiunge solo quelli nuovi (le modifiche del titolare restano)
  if (Array.isArray(data.products) && data.products.length) await importProducts(slug, data.products);
  if (!(data.demo && data.demo.enabled)) await clearDemoBookings(undefined, slug);
  return { created, servicesReplaced: replace && services.length > 0 };
}

/** Riempie di appuntamenti di esempio i prossimi giorni che non ne hanno ancora. */
async function refreshShopDemo(data) {
  const demo = data.demo || {};
  if (!demo.enabled) return 0;
  const business = await getBusiness(data.slug, { fresh: true });
  if (!business) return 0;
  const settings = await getSettings(data.slug);
  const services = await Service.find({ businessId: data.slug, active: true });
  if (!services.length) return 0;
  const today = nowInTimezone(business.timezone).date;
  let total = 0;
  for (let i = 0; i <= (demo.daysToFill || 14); i += 1) {
    const date = addDays(today, i);
    // eslint-disable-next-line no-await-in-loop
    if (await Booking.exists({ businessId: data.slug, isDemo: true, date })) continue;
    // eslint-disable-next-line no-await-in-loop
    total += await fillDay(business, date, services, settings, { fillRatio: demo.fillRatio || 0.4, profile: demo.profile });
  }
  return total;
}

/** All'avvio: applica i file con "version" più alta di quella già applicata. */
async function applyShopFiles() {
  for (const data of readShopFiles()) {
    const version = Number(data.version) || 0;
    if (!version) continue; // senza "version" il file si applica solo a mano
    // eslint-disable-next-line no-await-in-loop
    const current = await Business.findOne({ slug: data.slug }, { shopFileVersion: 1 }).lean();
    if (current && (current.shopFileVersion || 0) >= version) continue;
    try {
      // eslint-disable-next-line no-await-in-loop
      const { created } = await importShop(data, { replace: true });
      // eslint-disable-next-line no-await-in-loop
      await Business.updateOne({ slug: data.slug }, { $set: { shopFileVersion: version } });
      console.log(`[negozi] ${data.slug}: file versione ${version} applicato${created ? ` (creato, titolare "${created.owner.username}", password "${created.owner.password}")` : ''}`);
    } catch (err) {
      console.error(`[negozi] ${data.slug}: file non applicato:`, err.message);
    }
  }
}

async function refreshShopDemos() {
  for (const data of readShopFiles()) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const n = await refreshShopDemo(data);
      if (n) console.log(`[negozi] ${data.slug}: aggiunti ${n} appuntamenti di esempio`);
    } catch (err) {
      console.error(`[negozi] ${data.slug}: appuntamenti di esempio non creati:`, err.message);
    }
  }
}

function startShopFiles() {
  const run = () => applyShopFiles().then(refreshShopDemos).catch((err) => console.error('[negozi] Errore:', err));
  run();
  setInterval(() => refreshShopDemos(), DEMO_REFRESH_MS).unref();
}

module.exports = { importShop, applyShopFiles, refreshShopDemo, refreshShopDemos, startShopFiles, readShopFiles };
