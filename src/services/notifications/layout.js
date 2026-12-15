/**
 * Aspetto comune delle email (titolare e clienti): intestazione scura con il
 * nome del negozio, tabella dei dettagli, un pulsante facoltativo.
 * Restituisce sia la versione HTML sia quella di solo testo.
 */
const { escapeHtml } = require('../landing');
const { fromMinutes } = require('../../utils/time');

function formatDate(date, locale) {
  return new Intl.DateTimeFormat(locale || 'it-IT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(`${date}T00:00:00Z`));
}

function formatPrice(cents, b) {
  return new Intl.NumberFormat(b.locale || 'it-IT', { style: 'currency', currency: b.currency || 'EUR', minimumFractionDigits: 0 })
    .format((cents || 0) / 100);
}

/** "martedì 20 ottobre alle 09:00" */
function when(business, booking) {
  return `${formatDate(booking.date, business.locale)} alle ${fromMinutes(booking.startMinutes)}`;
}

/** Indirizzo pubblico del sito (PUBLIC_URL), senza barra finale. Vuoto = niente link nelle email. */
function publicUrl(pathname = '') {
  const base = String(process.env.PUBLIC_URL || '').replace(/\/+$/, '');
  return base ? base + pathname : '';
}

/** URL assoluto di un'immagine del negozio (logo): le email non capiscono i percorsi relativi. */
function absoluteUrl(src) {
  if (!src) return '';
  if (/^https:\/\//.test(src)) return src;
  return src.startsWith('/') ? publicUrl(src) : '';
}

/** "mar" · "18" · "novembre" per il riquadro della data. */
function dateParts(date, locale) {
  const d = new Date(`${date}T00:00:00Z`);
  const fmt = (o) => new Intl.DateTimeFormat(locale || 'it-IT', { ...o, timeZone: 'UTC' }).format(d);
  return { weekday: fmt({ weekday: 'long' }), day: fmt({ day: 'numeric' }), month: fmt({ month: 'long' }) };
}

/** Link "Aggiungi a Google Calendar" (funziona anche da iPhone nel browser). */
function googleCalendarUrl(business, booking) {
  const stamp = (min) => `${booking.date.replace(/-/g, '')}T${fromMinutes(min).replace(':', '')}00`;
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${booking.serviceName} · ${business.name}`,
    dates: `${stamp(booking.startMinutes)}/${stamp(booking.endMinutes)}`,
    ctz: business.timezone || 'Europe/Rome',
    location: business.address || '',
    details: business.phone ? `Per spostare o disdire: ${business.phone}` : '',
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

/** Link a Google Maps per le indicazioni stradali. */
function mapsUrl(business) {
  return business.address
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${business.name}, ${business.address}`)}`
    : '';
}

/** Numero per wa.me: solo cifre, con il prefisso italiano se manca. */
function whatsappUrl(phone, text = '') {
  let digits = String(phone || '').replace(/\D/g, '').replace(/^00/, '');
  if (!digits) return '';
  if (digits.length <= 10 && /^3/.test(digits)) digits = `39${digits}`;
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

/** Testo più scuro/chiaro leggibile sopra un colore di sfondo (#rrggbb). */
function readableOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#1c1917' : '#ffffff';
}

const SERIF = "Georgia,'Times New Roman',serif";
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/**
 * Email con l'aspetto del negozio: intestazione con logo e colori, titolo,
 * riquadro con la data, dettagli, pulsanti. Struttura a tabelle e stili in
 * linea: è l'unico modo per avere lo stesso aspetto su Gmail, Outlook e iPhone.
 *
 * @param {object} p
 * @param {object} p.business  negozio (nome, colori, logo, indirizzo)
 * @param {string} p.eyebrow   riga piccola sopra il titolo (es. "Prenotazione confermata")
 * @param {string} [p.title]   titolo grande (es. "A presto, Giulia!")
 * @param {string} [p.intro]   paragrafo sotto il titolo
 * @param {{date:string,time:string,service?:string}} [p.highlight]  riquadro con la data
 * @param {[string,string][]} p.rows  dettagli (etichetta, valore)
 * @param {{href:string,label:string}} [p.button]   pulsante principale
 * @param {{href:string,label:string}[]} [p.actions] pulsanti secondari
 * @param {string} [p.outro]   paragrafo dopo i dettagli
 * @param {string} p.footer    nota in fondo (perché si riceve l'email)
 * @param {Object<string,string>} [p.links]  etichetta → href per trasformare un valore in link (es. telefono)
 */
function renderEmail({ business, eyebrow, title, intro, highlight, rows, button, actions = [], outro, footer, links = {} }) {
  const ink = business.primaryColor || '#1c1917';
  const accent = business.accentColor || '#b08a4e';
  const onInk = readableOn(ink);
  const e = escapeHtml;
  const logo = absoluteUrl(business.logo);
  const cell = (k, v) => (links[k]
    ? `<a href="${e(links[k])}" style="color:${e(ink)};text-decoration:none;border-bottom:1px solid ${e(accent)}">${e(v)}</a>`
    : e(v).replace(/\n/g, '<br>'));

  const header = `
    <tr><td align="center" style="background:${e(ink)};padding:32px 24px 28px">
      ${logo ? `<img src="${e(logo)}" width="72" height="72" alt="" style="display:block;width:72px;height:72px;border-radius:50%;margin:0 auto 14px">` : ''}
      <div style="font-family:${SERIF};font-size:24px;line-height:1.2;color:${onInk};letter-spacing:.5px">${e(business.name)}</div>
      ${business.tagline ? `<div style="font-family:${SANS};font-size:13px;color:${onInk};opacity:.7;margin-top:6px">${e(business.tagline)}</div>` : ''}
    </td></tr>
    <tr><td style="height:4px;background:${e(accent)};line-height:4px;font-size:0">&nbsp;</td></tr>`;

  let card = '';
  if (highlight) {
    const p = dateParts(highlight.date, business.locale);
    card = `
    <tr><td style="padding:4px 28px 8px">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #eadfce;border-radius:16px;background:#fbf8f3">
        <tr>
          <td width="96" align="center" valign="middle" style="padding:18px 8px;border-right:1px solid #eadfce">
            <div style="font-family:${SANS};font-size:12px;letter-spacing:2px;text-transform:uppercase;color:${e(accent)};font-weight:bold">${e(p.weekday.slice(0, 3))}</div>
            <div style="font-family:${SERIF};font-size:40px;line-height:1;color:${e(ink)};margin:4px 0">${e(p.day)}</div>
            <div style="font-family:${SANS};font-size:13px;color:#6f655b">${e(p.month)}</div>
          </td>
          <td valign="middle" style="padding:18px 20px">
            <div style="font-family:${SANS};font-size:13px;color:#6f655b;text-transform:capitalize">${e(p.weekday)}</div>
            <div style="font-family:${SERIF};font-size:26px;line-height:1.2;color:${e(ink)}">ore ${e(highlight.time)}</div>
            ${highlight.service ? `<div style="font-family:${SANS};font-size:15px;color:#1c1917;margin-top:4px;font-weight:bold">${e(highlight.service)}</div>` : ''}
          </td>
        </tr>
      </table>
    </td></tr>`;
  }

  const table = rows.length ? `
    <tr><td style="padding:8px 28px">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-family:${SANS};font-size:15px">
        ${rows.map(([k, v]) => `<tr>
          <td valign="top" style="padding:11px 0;border-bottom:1px solid #f0e9df;color:#8a7f73;font-size:13px;text-transform:uppercase;letter-spacing:1px;width:110px">${e(k)}</td>
          <td valign="top" style="padding:11px 0;border-bottom:1px solid #f0e9df;color:#1c1917">${cell(k, v)}</td>
        </tr>`).join('')}
      </table>
    </td></tr>` : '';

  const btn = (b, primary) => `<a href="${e(b.href)}" style="display:inline-block;margin:0 6px 10px 0;padding:${primary ? '14px 26px' : '11px 18px'};border-radius:999px;font-family:${SANS};font-size:${primary ? '15px' : '14px'};font-weight:bold;text-decoration:none;${primary
    ? `background:${e(accent)};color:${readableOn(accent)}`
    : `background:#ffffff;color:${e(ink)};border:1.5px solid ${e(ink)}`}">${e(b.label)}</a>`;
  const buttons = (button || actions.length) ? `
    <tr><td style="padding:18px 28px 8px">
      ${button ? btn(button, true) : ''}${actions.filter((a) => a && a.href).map((a) => btn(a, false)).join('')}
    </td></tr>` : '';

  const contact = [business.address, business.phone].filter(Boolean).map(e).join(' · ');

  const html = `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${e(business.name)}</title></head>
<body style="margin:0;padding:0;background:#f3eee6">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3eee6"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden;box-shadow:0 8px 30px rgba(28,25,23,.08)">
    ${header}
    <tr><td style="padding:28px 28px 8px">
      <div style="font-family:${SANS};font-size:12px;letter-spacing:2.5px;text-transform:uppercase;color:${e(accent)};font-weight:bold">${e(eyebrow)}</div>
      ${title ? `<div style="font-family:${SERIF};font-size:30px;line-height:1.2;color:${e(ink)};margin-top:8px">${e(title)}</div>` : ''}
      ${intro ? `<p style="font-family:${SANS};font-size:16px;line-height:1.6;color:#3d3833;margin:12px 0 8px">${e(intro)}</p>` : ''}
    </td></tr>
    ${card}
    ${table}
    ${buttons}
    ${outro ? `<tr><td style="padding:6px 28px 8px"><p style="font-family:${SANS};font-size:14px;line-height:1.6;color:#6f655b;margin:0">${e(outro)}</p></td></tr>` : ''}
    <tr><td style="padding:22px 28px 26px">
      <div style="border-top:1px solid #f0e9df;padding-top:16px;font-family:${SANS};font-size:13px;line-height:1.6;color:#8a7f73">
        <strong style="color:${e(ink)}">${e(business.name)}</strong>${contact ? `<br>${contact}` : ''}
      </div>
    </td></tr>
  </table>
  <p style="font-family:${SANS};font-size:12px;line-height:1.5;color:#8a7f73;max-width:520px;margin:16px auto 0">${e(footer)}</p>
</td></tr></table>
</body></html>`;

  const text = [
    eyebrow.toUpperCase() + ' · ' + business.name,
    '',
    title || null,
    intro || '',
    intro ? '' : null,
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    button ? `${button.label}: ${button.href}` : '',
    ...actions.filter((a) => a && a.href).map((a) => `${a.label}: ${a.href}`),
    outro || '',
    '',
    footer,
  ].filter((l) => l !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();

  return { html, text };
}

module.exports = { renderEmail, formatDate, formatPrice, when, publicUrl, googleCalendarUrl, mapsUrl, whatsappUrl };
