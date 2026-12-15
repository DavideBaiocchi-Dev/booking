/**
 * Notifiche push (Web Push, gratuite) sui telefoni del titolare che hanno
 * installato l'app del pannello e premuto "Attiva le notifiche".
 *
 * Chiavi VAPID: da .env (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY) oppure, se
 * mancano, generate al primo uso e salvate nel database. Nessun servizio a
 * pagamento: i messaggi passano dai server push di Apple/Google/Mozilla.
 */
const webpush = require('web-push');
const config = require('../config');
const { PushSubscription, KeyValue } = require('../models');
const { badRequest } = require('../utils/errors');

let ready = null;

async function loadKeys() {
  let publicKey = process.env.VAPID_PUBLIC_KEY;
  let privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) {
    let saved = await KeyValue.findOne({ key: 'vapid' }).lean();
    if (!saved) {
      const keys = webpush.generateVAPIDKeys();
      // upsert: con due processi in parallelo vince il primo, l'altro rilegge
      await KeyValue.updateOne({ key: 'vapid' }, { $setOnInsert: { value: keys } }, { upsert: true });
      saved = await KeyValue.findOne({ key: 'vapid' }).lean();
    }
    ({ publicKey, privateKey } = saved.value);
  }
  const subject = process.env.VAPID_SUBJECT
    || (process.env.ADMIN_EMAIL ? `mailto:${process.env.ADMIN_EMAIL}` : '')
    || (process.env.PUBLIC_URL && /^https:/.test(process.env.PUBLIC_URL) ? process.env.PUBLIC_URL : 'mailto:noreply@example.com');
  webpush.setVapidDetails(subject, publicKey, privateKey);
  return { publicKey };
}

function keys() {
  if (!ready) ready = loadKeys().catch((err) => { ready = null; throw err; });
  return ready;
}

async function publicKey() {
  return (await keys()).publicKey;
}

async function subscribe(business, admin, body = {}) {
  const sub = body.subscription || {};
  const endpoint = String(sub.endpoint || '');
  if (!/^https:\/\/[^\s]+$/.test(endpoint) || endpoint.length > 1000) throw badRequest('Iscrizione alle notifiche non valida');
  const k = sub.keys || {};
  if (!k.p256dh || !k.auth) throw badRequest('Iscrizione alle notifiche non valida');
  await PushSubscription.updateOne(
    { endpoint },
    {
      $set: {
        businessId: business.slug,
        adminId: String(admin._id || admin.username || ''),
        keys: { p256dh: String(k.p256dh).slice(0, 200), auth: String(k.auth).slice(0, 100) },
        device: String(body.device || '').slice(0, 120),
      },
    },
    { upsert: true }
  );
}

async function unsubscribe(business, endpoint) {
  await PushSubscription.deleteOne({ businessId: business.slug, endpoint: String(endpoint || '') });
}

async function countDevices(businessId) {
  return PushSubscription.countDocuments({ businessId });
}

/**
 * Manda una notifica a tutti i telefoni del negozio. Non lancia mai errori:
 * una notifica persa non deve bloccare una prenotazione o un ordine.
 * Le iscrizioni scadute (telefono cambiato, app disinstallata) si cancellano da sole.
 */
async function notifyShop(businessId, { title, body, url = '/admin', tag } = {}) {
  try {
    if (config.demo.enabled && businessId === config.platform.demoShop) return 0;
    const subs = await PushSubscription.find({ businessId }).lean();
    if (!subs.length) return 0;
    await keys();
    const { getBusiness } = require('./businessService');
    const business = await getBusiness(businessId);
    const icon = business ? (business.appIcon || business.logo || '') : '';
    const payload = JSON.stringify({ title, body, url, tag, icon: /^\//.test(icon) ? icon : undefined });
    let sent = 0;
    await Promise.all(subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, payload, { TTL: 24 * 3600, urgency: 'high' });
        sent += 1;
        await PushSubscription.updateOne({ _id: s._id }, { $set: { lastOkAt: new Date() } });
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) await PushSubscription.deleteOne({ _id: s._id });
        else console.error('[push] Invio non riuscito:', err.statusCode || '', err.message);
      }
    }));
    return sent;
  } catch (err) {
    console.error('[push]', err.message);
    return 0;
  }
}

module.exports = { publicKey, subscribe, unsubscribe, notifyShop, countDevices };
