/**
 * Prodotto in vendita nel negozio (shop del sito). Niente pagamento online:
 * il cliente lo prenota e lo paga al ritiro in salone (vedi Order).
 */
const mongoose = require('mongoose');

const productSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true, index: true },
    // Codice stabile (es. "p01") usato da import e abbinamenti; i prodotti nuovi ne ricevono uno da soli
    code: { type: String, trim: true, maxlength: 40, default: '' },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    brand: { type: String, trim: true, maxlength: 60, default: '' },
    category: { type: String, trim: true, maxlength: 60, default: '' },
    priceCents: { type: Number, required: true, min: 0, default: 0 },
    description: { type: String, trim: true, maxlength: 3000, default: '' },
    ingredients: { type: String, trim: true, maxlength: 3000, default: '' },
    size: { type: String, trim: true, maxlength: 40, default: '' }, // formato: "250 ml"
    variants: { type: [String], default: [] }, // es. tonalità o formati
    photo: { type: String, trim: true, default: '' },
    available: { type: Boolean, default: true }, // false = esaurito
    recommended: { type: Boolean, default: false }, // badge "Consigliato da …"
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

productSchema.index({ businessId: 1, code: 1 });

module.exports = mongoose.model('Product', productSchema);
