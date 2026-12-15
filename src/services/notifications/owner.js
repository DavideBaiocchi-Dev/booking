/**
 * Avvisi al titolare: un'email quando un cliente prenota online e quando
 * disdice dal suo link.
 *
 * L'indirizzo si imposta nel pannello (Negozio → Avvisi). Niente avviso per
 * le operazioni fatte dal pannello (le ha appena fatte il titolare), per le
 * prenotazioni finte della demo e per il negozio dimostrativo.
 */
const config = require('../../config');
const mailer = require('../mailer');
const { getBusiness } = require('../businessService');
const { fromMinutes } = require('../../utils/time');
const { BOOKING_EVENTS, onBookingEvent } = require('../events');
const { renderEmail, formatPrice, when, publicUrl, whatsappUrl } = require('./layout');

const FOOTER = "Ricevi questa email perché l'indirizzo è impostato negli avvisi del pannello.";

function detailRows(business, booking) {
  const rows = [
    ['Cliente', booking.customer.name],
    ['Telefono', booking.customer.phone],
    ['Durata', `${booking.durationMinutes} min, fino alle ${fromMinutes(booking.endMinutes)}`],
    ['Prezzo', formatPrice(booking.priceCents, business)],
  ];
  if (booking.staffName) rows.unshift(['Con', booking.staffName]);
  if (booking.customer.email) rows.push(['Email', booking.customer.email]);
  if (booking.notes) rows.push(['Note', booking.notes]);
  return rows;
}

function message(business, booking, { eyebrow, subject, title, intro }) {
  const panel = publicUrl('/admin');
  const tel = `tel:${booking.customer.phone.replace(/[^+\d]/g, '')}`;
  const links = { Telefono: tel };
  if (booking.customer.email) links.Email = `mailto:${booking.customer.email}`;
  const { html, text } = renderEmail({
    business,
    eyebrow,
    title,
    intro,
    highlight: { date: booking.date, time: fromMinutes(booking.startMinutes), service: booking.serviceName },
    rows: detailRows(business, booking),
    button: panel ? { href: panel, label: 'Apri il calendario' } : null,
    actions: [
      { href: tel, label: 'Chiama' },
      { href: whatsappUrl(booking.customer.phone), label: 'WhatsApp' },
    ],
    footer: FOOTER,
    links,
  });
  return { subject, text, html, replyTo: booking.customer.email || undefined, fromName: `Prenotazioni ${business.name}` };
}

function buildNewBookingEmail(business, booking) {
  return message(business, booking, {
    eyebrow: 'Nuova prenotazione online',
    subject: `Nuova prenotazione: ${booking.customer.name}, ${when(business, booking)}`,
    title: booking.customer.name,
    intro: 'ha appena prenotato dal sito. È già nel tuo calendario.',
  });
}

function buildCancelledEmail(business, booking) {
  return message(business, booking, {
    eyebrow: 'Disdetta',
    subject: `Disdetta: ${booking.customer.name}, ${when(business, booking)}`,
    title: booking.customer.name,
    intro: "ha disdetto questo appuntamento dal suo link. L'orario è di nuovo libero per le prenotazioni online.",
  });
}

/** Negozio a cui mandare l'avviso, oppure null se non va mandato. */
async function recipientShop(booking) {
  if (booking.isDemo || !mailer.isEnabled()) return null;
  if (config.demo.enabled && booking.businessId === config.platform.demoShop) return null;
  const business = await getBusiness(booking.businessId);
  return business && business.notifyEmail ? business : null;
}

async function notifyNewBooking(booking) {
  if (booking.source !== 'online') return false;
  const business = await recipientShop(booking);
  if (!business) return false;
  return mailer.sendMail({ to: business.notifyEmail, ...buildNewBookingEmail(business, booking) });
}

async function notifyCancelled(booking) {
  if (booking.cancelledBy !== 'customer') return false;
  const business = await recipientShop(booking);
  if (!business) return false;
  return mailer.sendMail({ to: business.notifyEmail, ...buildCancelledEmail(business, booking) });
}

function buildMovedEmail(business, booking) {
  return message(business, booking, {
    eyebrow: 'Appuntamento spostato',
    subject: `Spostato: ${booking.customer.name}, ora ${when(business, booking)}`,
    title: booking.customer.name,
    intro: 'ha spostato il suo appuntamento dal suo link. Questo è il nuovo orario (il vecchio è di nuovo libero).',
  });
}

async function notifyMoved(booking, previous, { by } = {}) {
  if (by !== 'customer') return false;
  const business = await recipientShop(booking);
  if (!business) return false;
  return mailer.sendMail({ to: business.notifyEmail, ...buildMovedEmail(business, booking) });
}

function registerOwnerNotifications() {
  onBookingEvent(BOOKING_EVENTS.UPDATED, notifyMoved);
  onBookingEvent(BOOKING_EVENTS.CREATED, notifyNewBooking);
  onBookingEvent(BOOKING_EVENTS.CANCELLED, notifyCancelled);
}

module.exports = { registerOwnerNotifications, notifyNewBooking, notifyCancelled, buildNewBookingEmail };
