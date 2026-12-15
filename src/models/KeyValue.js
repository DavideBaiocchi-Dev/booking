/** Piccoli valori della piattaforma da conservare (es. chiavi VAPID generate al primo avvio). */
const mongoose = require('mongoose');

const keyValueSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  value: { type: mongoose.Schema.Types.Mixed },
});

module.exports = mongoose.model('KeyValue', keyValueSchema);
