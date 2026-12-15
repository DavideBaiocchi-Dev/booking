/**
 * Scheda cliente: le note del titolare (es. formula del colore) legate a un
 * numero di telefono. Contatti, appuntamenti e prodotti della scheda si
 * ricavano da prenotazioni e ordini: la scheda "esiste" da sola appena il
 * cliente prenota, questo documento nasce solo quando si scrive una nota.
 */
const mongoose = require('mongoose');

const customerNoteSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true },
    phoneKey: { type: String, required: true },
    notes: { type: String, trim: true, maxlength: 5000, default: '' },
  },
  { timestamps: true }
);

customerNoteSchema.index({ businessId: 1, phoneKey: 1 }, { unique: true });

module.exports = mongoose.model('CustomerNote', customerNoteSchema);
