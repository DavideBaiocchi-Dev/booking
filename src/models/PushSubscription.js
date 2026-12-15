/**
 * Telefono (o computer) del titolare su cui arrivano le notifiche push.
 * Solo gli utenti del pannello: i clienti non ricevono mai notifiche push.
 */
const mongoose = require('mongoose');

const pushSubscriptionSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true, index: true },
    adminId: { type: String, default: '' },
    endpoint: { type: String, required: true, unique: true },
    keys: { p256dh: { type: String, required: true }, auth: { type: String, required: true } },
    device: { type: String, trim: true, maxlength: 120, default: '' },
    lastOkAt: { type: Date },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PushSubscription', pushSubscriptionSchema);
