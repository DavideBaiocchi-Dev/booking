/**
 * Notifiche push al titolare: nuova prenotazione online, disdetta o
 * spostamento fatti dal cliente. (Gli ordini dello shop le mandano da
 * orderService.) Niente notifiche per quello che fa il titolare stesso.
 */
const { BOOKING_EVENTS, onBookingEvent } = require('../events');
const { notifyShop } = require('../pushService');
const { getBusiness } = require('../businessService');
const { formatDate } = require('./layout');
const { fromMinutes } = require('../../utils/time');

async function line(booking) {
  const business = await getBusiness(booking.businessId);
  const day = formatDate(booking.date, (business && business.locale) || 'it-IT');
  return `${booking.customer.name} · ${booking.serviceName}\n${day} alle ${fromMinutes(booking.startMinutes)}`;
}

const agendaUrl = (booking) => `/admin#agenda/${booking.date}`;

function registerPushNotifications() {
  onBookingEvent(BOOKING_EVENTS.CREATED, async (booking) => {
    if (booking.source !== 'online' || booking.isDemo) return;
    await notifyShop(booking.businessId, { title: 'Nuova prenotazione', body: await line(booking), url: agendaUrl(booking), tag: `b-${booking._id}` });
  });
  onBookingEvent(BOOKING_EVENTS.CANCELLED, async (booking) => {
    if (booking.cancelledBy !== 'customer' || booking.isDemo) return;
    await notifyShop(booking.businessId, { title: 'Disdetta', body: await line(booking), url: agendaUrl(booking), tag: `b-${booking._id}` });
  });
  onBookingEvent(BOOKING_EVENTS.UPDATED, async (booking, previous, { by } = {}) => {
    if (by !== 'customer' || booking.isDemo) return;
    await notifyShop(booking.businessId, { title: 'Appuntamento spostato dal cliente', body: await line(booking), url: agendaUrl(booking), tag: `b-${booking._id}` });
  });
}

module.exports = { registerPushNotifications };
