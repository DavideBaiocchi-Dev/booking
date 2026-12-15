/**
 * Richiesta di prodotti dallo shop: il cliente li ritira e paga in salone.
 * Nessun account cliente: bastano nome, telefono ed email facoltativa.
 * I dati dei prodotti sono copiati al momento dell'ordine (storico coerente).
 */
const mongoose = require('mongoose');

const ORDER_STATUS = ['nuovo', 'pronto', 'ritirato', 'annullato'];

const itemSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    name: { type: String, required: true },
    brand: { type: String, default: '' },
    variant: { type: String, default: '' },
    priceCents: { type: Number, default: 0 },
    qty: { type: Number, default: 1, min: 1, max: 20 },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true },
    number: { type: Number, default: 0 }, // numero progressivo per negozio (#12)
    customer: {
      name: { type: String, required: true, trim: true, maxlength: 80 },
      phone: { type: String, required: true, trim: true, maxlength: 25 },
      email: { type: String, trim: true, lowercase: true, maxlength: 120, default: '' },
      phoneKey: { type: String, default: '' },
    },
    items: { type: [itemSchema], default: [] },
    totalCents: { type: Number, default: 0 },
    notes: { type: String, trim: true, maxlength: 500, default: '' },
    // Ordine aggiunto alla fine di una prenotazione: si ritira all'appuntamento
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking' },
    pickupDate: { type: String, default: '' },
    source: { type: String, enum: ['shop', 'booking', 'admin'], default: 'shop' },
    status: { type: String, enum: ORDER_STATUS, default: 'nuovo' },
    statusAt: { type: Date },
    anonymizedAt: { type: Date },
  },
  { timestamps: true }
);

orderSchema.index({ businessId: 1, createdAt: -1 });
orderSchema.index({ businessId: 1, 'customer.phoneKey': 1 });

module.exports = mongoose.model('Order', orderSchema);
module.exports.ORDER_STATUS = ORDER_STATUS;
