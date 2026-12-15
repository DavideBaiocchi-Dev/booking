/**
 * CORS per le sole API pubbliche di LETTURA (dati negozio, servizi, recensioni,
 * orari di apertura). Servono ai siti dei clienti che vogliono mostrare
 * listino e orari aggiornati leggendoli dalla piattaforma: cosi' il titolare
 * cambia un prezzo nel pannello e il sito si aggiorna da solo.
 *
 * Le prenotazioni NON passano di qui: restano nell'iframe del widget
 * (stesso dominio della piattaforma), quindi questa apertura non permette
 * di scrivere nulla. I siti autorizzati sono quelli di WIDGET_ALLOWED_ORIGINS.
 */
const config = require('../config');

const READ_ONLY_PATHS = new Set(['/business', '/services', '/reviews', '/opening-hours', '/products']);
// Unica scrittura aperta ai siti: la richiesta di prodotti dello shop (nessun
// cookie, nessun dato letto: crea solo una richiesta che il titolare vede)
const WRITE_PATHS = new Set(['/orders']);

function publicCors(req, res, next) {
  const write = WRITE_PATHS.has(req.path) && ['POST', 'OPTIONS'].includes(req.method);
  if (!write && (!READ_ONLY_PATHS.has(req.path) || !['GET', 'OPTIONS'].includes(req.method))) return next();
  const origin = req.get('Origin');
  const allowed = config.env.widgetAllowedOrigins;
  if (origin && (allowed.includes('*') || allowed.includes(origin))) {
    res.setHeader('Access-Control-Allow-Origin', allowed.includes('*') ? '*' : origin);
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', write ? 'POST' : 'GET');
    if (write) res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '86400');
    return res.status(204).end();
  }
  return next();
}

module.exports = publicCors;
