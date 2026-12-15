/**
 * Negozio (attività cliente). Ogni dato dell'app (servizi, prenotazioni,
 * blocchi, impostazioni, admin) è legato a un negozio tramite `businessId`,
 * che coincide con lo `slug` del negozio (es. "barberia-mario").
 *
 * Lo slug è il "codice negozio" che il cliente mette nel widget
 * (data-shop="barberia-mario") e non va cambiato dopo la creazione.
 */
const mongoose = require('mongoose');

const highlightSchema = new mongoose.Schema(
  { title: { type: String, trim: true, maxlength: 60 }, text: { type: String, trim: true, maxlength: 160 } },
  { _id: false }
);

// Persona del team mostrata sul sito (solo vetrina: le agende sono i collaboratori, vedi Staff)
const memberSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, maxlength: 60 },
    role: { type: String, trim: true, maxlength: 60, default: '' },
    photo: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const businessSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    type: { type: String, default: 'generico' }, // modello di partenza (barbiere, estetista…)
    tagline: { type: String, trim: true, maxlength: 140, default: '' },
    description: { type: String, trim: true, maxlength: 1200, default: '' },
    logo: { type: String, trim: true, default: '' },
    address: { type: String, trim: true, maxlength: 160, default: '' },
    phone: { type: String, trim: true, maxlength: 30, default: '' },
    email: { type: String, trim: true, maxlength: 120, default: '' },
    instagram: { type: String, trim: true, maxlength: 120, default: '' },
    // Sito del negozio, se ne ha uno suo ("Vedi sito" nel pannello, link nelle email)
    website: { type: String, trim: true, maxlength: 200, default: '' },
    primaryColor: { type: String, default: '#1c1917' },
    accentColor: { type: String, default: '#b08a4e' },
    timezone: { type: String, default: 'Europe/Rome' },
    currency: { type: String, default: 'EUR' },
    locale: { type: String, default: 'it-IT' },
    // Contenuti della pagina pubblica /s/<slug>
    site: {
      heroImage: { type: String, default: '' },
      aboutImage: { type: String, default: '' },
      aboutTitle: { type: String, trim: true, maxlength: 80, default: '' },
      highlights: { type: [highlightSchema], default: [] },
      gallery: { type: [String], default: [] },
      team: { type: [memberSchema], default: [] }, // "Il team" (home e Chi siamo)
      brands: { type: [String], default: [] }, // "I prodotti che usiamo"
      demoNotice: { type: String, trim: true, maxlength: 300, default: '' },
    },
    // Recensioni Google: valutazione mostrata sulla pagina (inserita dal titolare),
    // link per leggerle e link per lasciarne una (usato nell'email "Com'è andata?")
    reviews: {
      rating: { type: Number, min: 0, max: 5, default: 0 },
      count: { type: Number, min: 0, default: 0 },
      url: { type: String, trim: true, default: '' },
      writeUrl: { type: String, trim: true, default: '' },
      // Recensioni scelte dal titolare (es. copiate dalla sua scheda Google), mostrate sul sito
      items: {
        type: [new mongoose.Schema({
          author: { type: String, trim: true, maxlength: 60 },
          rating: { type: Number, min: 1, max: 5, default: 5 },
          text: { type: String, trim: true, maxlength: 600 },
          when: { type: String, trim: true, maxlength: 40, default: '' },
        }, { _id: false })],
        default: [],
      },
    },
    // Scheda Google collegata: valutazione e recensioni vere arrivano da lì
    // (cache aggiornata ogni 24 ore, vedi services/googleReviews.js)
    google: {
      placeId: { type: String, trim: true, default: '' },
      cache: { type: mongoose.Schema.Types.Mixed },
      errorAt: { type: Date },
    },
    // Indirizzo che riceve un'email a ogni prenotazione online (vuoto = nessun avviso)
    notifyEmail: { type: String, trim: true, lowercase: true, maxlength: 120, default: '' },
    // Shop prodotti (ritiro e pagamento in salone)
    shop: {
      // Email che riceve le richieste di prodotti (vuoto = notifyEmail)
      orderEmail: { type: String, trim: true, lowercase: true, maxlength: 120, default: '' },
      brands: { type: [String], default: [] },
      categories: { type: [String], default: [] },
      // Testo del badge dei prodotti consigliati (es. "Consigliato da Ida")
      recommendedLabel: { type: String, trim: true, maxlength: 40, default: 'Consigliato da noi' },
      // Abbinamenti servizio → prodotti suggeriti dopo la prenotazione
      // { "<categoria o nome del servizio>": ["<codice prodotto>", …] } (dal file del negozio)
      pairings: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
    // Icona dell'app del pannello sul telefono (PNG quadrato, vuoto = logo)
    appIcon: { type: String, trim: true, default: '' },
    active: { type: Boolean, default: true }, // se false widget e pagina mostrano "non disponibile"
    notes: { type: String, trim: true, maxlength: 1000, default: '' }, // note interne (solo super admin)
    // Versione del file shops/<slug>.json gia' applicata (vedi services/shopFiles.js)
    shopFileVersion: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Business', businessSchema);
