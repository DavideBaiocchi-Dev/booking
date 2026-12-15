/**
 * Configurazione dell'applicazione Express (separata da server.js così
 * può essere riutilizzata nei test).
 */
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const session = require('express-session');
const { MongoStore } = require('connect-mongo');
const mongoose = require('mongoose');

const config = require('./config');
const publicRoutes = require('./routes/public');
const adminRoutes = require('./routes/admin');
const manageRoutes = require('./routes/manage');
const requireAdmin = require('./middleware/requireAdmin');
const requireJson = require('./middleware/requireJson');
const publicCors = require('./middleware/publicCors');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const { getBusiness } = require('./services/businessService');
const { renderLanding, renderPrivacy, renderShopPage, SHOP_PAGES } = require('./services/landing');

const PUBLIC_DIR = path.join(config.ROOT, 'public');
// Versione in esecuzione (commit git): /health la mostra, per controllare che gli aggiornamenti arrivino
const VERSION = (() => {
  try { return require('child_process').execSync('git rev-parse --short HEAD', { cwd: config.ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; }
})();
const SESSION_MAX_AGE = 8 * 60 * 60 * 1000; // 8 ore

// Ogni accesso alla demo crea una sessione: limite per IP contro gli abusi
const demoLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false });

/* ------------------------- Header di sicurezza -------------------------- */

const baseCsp = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'"],
  styleSrc: ["'self'", "'unsafe-inline'"],
  imgSrc: ["'self'", 'data:', 'https:'],
  connectSrc: ["'self'"],
  frameSrc: ["'self'"],
  objectSrc: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"],
  frameAncestors: ["'self'"],
  // In locale (http://localhost) non forzare l'HTTPS
  upgradeInsecureRequests: config.env.isProduction ? [] : null,
};

// Sito e admin: non incorporabili in altri siti
const defaultHelmet = helmet({
  contentSecurityPolicy: { directives: baseCsp },
  frameguard: false, // sostituito da CSP frame-ancestors
});

// Widget: deve poter essere incorporato (iframe) e caricato (script) da altri domini
const widgetHelmet = helmet({
  contentSecurityPolicy: {
    directives: { ...baseCsp, frameAncestors: config.env.widgetAllowedOrigins.map((o) => (o === '*' ? '*' : o)) },
  },
  frameguard: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
});

function createApp() {
  const app = express();

  // Render (e la maggior parte degli hosting) sta dietro un proxy HTTPS
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((req, res, next) => (req.path.startsWith('/widget/') ? widgetHelmet : defaultHelmet)(req, res, next));
  // Foto dei prodotti e loghi: le mostrano anche i siti dei negozi (altro dominio) e le email
  app.use((req, res, next) => {
    if (/^\/(img|uploads)\//.test(req.path)) res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
  });
  app.use(express.json({ limit: '50kb' }));

  /* ------------------------------ Sessione ------------------------------ */
  app.use(
    session({
      name: 'bt.sid',
      secret: config.env.sessionSecret,
      resave: false,
      saveUninitialized: false,
      rolling: true,
      store: MongoStore.create({
        client: mongoose.connection.getClient(),
        collectionName: 'sessions',
        ttl: SESSION_MAX_AGE / 1000,
      }),
      cookie: {
        httpOnly: true,
        sameSite: 'strict',
        secure: config.env.isProduction,
        maxAge: SESSION_MAX_AGE,
      },
    })
  );

  /* -------------------------------- API --------------------------------- */
  app.use('/api/manage', requireJson, manageRoutes);
  app.use('/api', publicCors, requireJson, publicRoutes);
  app.use('/admin/api', requireJson, adminRoutes);
  app.use(['/api', '/admin/api'], notFoundHandler);

  /* ------------------------------- Pagine -------------------------------- */
  // Per i servizi di monitoraggio: 503 se il database non risponde
  app.get('/health', (req, res) => {
    const dbOk = mongoose.connection.readyState === 1;
    res.status(dbOk ? 200 : 503).json({ ok: dbOk, version: VERSION });
  });

  app.get('/admin/login', (req, res) => {
    if (req.session.adminId) return res.redirect('/admin');
    return res.sendFile(path.join(PUBLIC_DIR, 'admin', 'login.html'));
  });
  // Link "scegli una nuova password" (la pagina di login mostra il modulo giusto)
  app.get('/admin/reset/:token', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'admin', 'login.html')));
  // Demo del pannello per il portfolio: entra come titolare del negozio demo,
  // senza password. Funziona solo con la modalità demo attiva.
  app.get('/admin/demo', demoLimiter, (req, res, next) => {
    if (!config.demo.enabled) return res.redirect('/admin/login');
    if (req.session.adminId) return res.redirect('/admin'); // già loggato davvero: non lo scollego
    return req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.demo = true;
      return res.redirect('/admin');
    });
  });
  // Pannello semplice (app per il telefono) e, per le funzioni meno usate,
  // il pannello completo in "Impostazioni avanzate"
  app.get(['/admin', '/admin/'], requireAdmin, (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(PUBLIC_DIR, 'admin', 'app.html'));
  });
  app.get('/admin/avanzate', requireAdmin, (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(PUBLIC_DIR, 'admin', 'index.html'));
  });
  // App installabile: nome, colori e icona del negozio di chi è loggato (o di ?shop=)
  app.get('/admin/manifest.webmanifest', async (req, res) => {
    let business = null;
    try {
      const { AdminUser } = require('./models');
      if (req.session.adminId) {
        const user = await AdminUser.findById(req.session.adminId).lean();
        if (user) business = await getBusiness(user.role === 'super' ? (req.session.businessId || user.businessId) : user.businessId);
      } else if (req.session.demo) business = await getBusiness(config.platform.demoShop);
      if (!business && req.query.shop) business = await getBusiness(String(req.query.shop).toLowerCase());
    } catch { business = null; }
    const icon = (business && (business.appIcon || business.logo)) || '/img/app-icon-512.png';
    const type = /\.png$/i.test(icon) ? 'image/png' : /\.webp$/i.test(icon) ? 'image/webp' : 'image/jpeg';
    res.setHeader('Cache-Control', 'no-cache');
    res.type('application/manifest+json').send(JSON.stringify({
      name: business ? `${business.name} · Agenda` : 'Agenda',
      short_name: business ? business.name.slice(0, 12) : 'Agenda',
      start_url: '/admin',
      scope: '/admin',
      id: '/admin',
      display: 'standalone',
      orientation: 'portrait',
      background_color: (business && business.primaryColor) || '#1c1917',
      theme_color: (business && business.primaryColor) || '#1c1917',
      icons: [
        { src: icon, sizes: '192x192', type, purpose: 'any' },
        { src: icon, sizes: '512x512', type, purpose: 'any' },
      ],
    }));
  });
  // Service worker dell'app: deve stare sotto /admin per controllare quelle pagine
  app.get('/admin/sw.js', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Service-Worker-Allowed', '/admin');
    res.sendFile(path.join(PUBLIC_DIR, 'admin', 'sw.js'));
  });

  // Sito di ogni negozio: /s/<codice> (home), /s/<codice>/servizi, /chi-siamo, /contatti.
  // Negozio inesistente o disattivato: la pagina dice "non disponibile" e risponde 404,
  // così i motori di ricerca non la indicizzano.
  const shopPage = (page) => async (req, res) => {
    const slug = String(req.params.slug || '').toLowerCase();
    const business = await getBusiness(slug);
    const ok = business && business.active;
    res.status(ok ? 200 : 404).setHeader('Cache-Control', 'no-cache');
    res.type('html').send(renderShopPage(ok ? business : null, page, slug));
  };
  app.get('/s/:slug', shopPage('home'));
  for (const page of Object.keys(SHOP_PAGES).filter((p) => p !== 'home')) app.get(`/s/:slug/${page}`, shopPage(page));

  // Link personale del cliente per vedere o disdire l'appuntamento
  app.get('/disdici/:token', (req, res) => {
    res.setHeader('X-Robots-Tag', 'noindex');
    res.sendFile(path.join(PUBLIC_DIR, 'manage.html'));
  });

  // Informativa privacy: della piattaforma e di ogni negozio
  app.get('/privacy', (req, res) => res.type('html').send(renderPrivacy(null)));
  app.get('/s/:slug/privacy', async (req, res) => {
    const business = await getBusiness(req.params.slug);
    if (!business || !business.active) return res.status(404).type('html').send(renderPrivacy(null));
    return res.type('html').send(renderPrivacy(business));
  });

  // Logo e foto caricati dai negozi (nomi casuali: si possono tenere in cache a lungo)
  app.use('/uploads', express.static(config.env.uploadDir, { index: false, maxAge: '30d', immutable: true }));

  // La pagina admin si raggiunge solo da /admin (che verifica il login)
  app.get(['/admin/index.html', '/admin/app.html'], (req, res) => res.redirect('/admin'));

  // File statici. HTML, CSS e JS vengono sempre ricontrollati (risposta 304
  // se non sono cambiati): dopo un aggiornamento nessuno resta con la
  // versione vecchia del widget. Immagini e font invece cambiano di rado.
  app.use(express.static(PUBLIC_DIR, {
    index: false,
    setHeaders(res, filePath) {
      if (/\.(html|css|js)$/.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
      else res.setHeader('Cache-Control', config.env.isProduction ? 'public, max-age=604800' : 'no-cache');
    },
  }));
  // "/" = presentazione della piattaforma (oppure il negozio predefinito, se platform.landing è false)
  app.get('/', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    if (!config.platform.landing) return res.redirect(`/s/${config.business.id}`);
    return res.type('html').send(renderLanding());
  });

  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
