/**
 * Conservazione dei dati dei clienti (GDPR).
 *
 * Una volta al giorno, per le prenotazioni più vecchie di
 * privacy.retentionMonths (config.json, default 24 mesi) cancella nome,
 * telefono, email e note del cliente. La prenotazione resta, anonima, così
 * lo storico e i conteggi del negozio non cambiano.
 */
const config = require('../config');
const { Booking, Order, CustomerNote } = require('../models');
const { nowInTimezone, addDays } = require('../utils/time');

const DAY_MS = 24 * 60 * 60 * 1000;

/** Data (YYYY-MM-DD) prima della quale i dati vanno cancellati. */
function cutoffDate(months = config.privacy.retentionMonths) {
  return addDays(nowInTimezone('Europe/Rome').date, -Math.round(months * 30.44));
}

async function anonymizeOldBookings(months = config.privacy.retentionMonths) {
  if (!months || months <= 0) return 0;
  const res = await Booking.updateMany(
    { date: { $lt: cutoffDate(months) }, anonymizedAt: null },
    {
      $set: {
        'customer.name': 'Cliente',
        'customer.phone': '-',
        'customer.email': '',
        'customer.phoneKey': '',
        notes: '',
        anonymizedAt: new Date(),
      },
      $unset: { manageToken: 1 },
    }
  );
  if (res.modifiedCount) console.log(`[privacy] Anonimizzate ${res.modifiedCount} prenotazioni più vecchie di ${months} mesi`);
  return res.modifiedCount;
}

/**
 * Stessa regola per le richieste di prodotti (dalla data della richiesta) e
 * per le note delle schede cliente: si cancellano quando il cliente non ha
 * più appuntamenti né richieste nel periodo di conservazione.
 */
async function anonymizeOldShopData(months = config.privacy.retentionMonths) {
  if (!months || months <= 0) return 0;
  const cutoff = cutoffDate(months);
  const res = await Order.updateMany(
    { createdAt: { $lt: new Date(`${cutoff}T00:00:00Z`) }, anonymizedAt: null },
    { $set: { 'customer.name': 'Cliente', 'customer.phone': '-', 'customer.email': '', 'customer.phoneKey': '', notes: '', anonymizedAt: new Date() } }
  );
  let removed = 0;
  const notes = await CustomerNote.find({ updatedAt: { $lt: new Date(`${cutoff}T00:00:00Z`) } }, { businessId: 1, phoneKey: 1 }).lean();
  for (const n of notes) {
    const recent = await Booking.exists({ businessId: n.businessId, 'customer.phoneKey': n.phoneKey, date: { $gte: cutoff } })
      || await Order.exists({ businessId: n.businessId, 'customer.phoneKey': n.phoneKey, createdAt: { $gte: new Date(`${cutoff}T00:00:00Z`) } });
    if (!recent) { await CustomerNote.deleteOne({ _id: n._id }); removed += 1; }
  }
  if (res.modifiedCount || removed) console.log(`[privacy] Anonimizzate ${res.modifiedCount} richieste prodotti, cancellate ${removed} note cliente`);
  return res.modifiedCount + removed;
}

function startPrivacyJob() {
  const run = () => Promise.all([anonymizeOldBookings(), anonymizeOldShopData()]).catch((err) => console.error('[privacy]', err));
  setTimeout(run, 60 * 1000).unref();
  setInterval(run, DAY_MS).unref();
}

module.exports = { anonymizeOldShopData, anonymizeOldBookings, cutoffDate, startPrivacyJob };
