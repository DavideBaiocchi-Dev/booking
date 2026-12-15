/**
 * Link personale del cliente (/disdici/<codice>), mandato nell'email di
 * conferma e mostrato a fine prenotazione.
 *
 *   GET  /api/manage/:token          dettagli dell'appuntamento
 *   POST /api/manage/:token/cancel   disdetta
 *   POST /api/manage/:token/move     sposta a un altro orario libero { date, time }
 *
 * Il codice è casuale (128 bit): chi lo conosce vede solo quell'appuntamento.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const bookingService = require('../services/bookingService');
const { getBusiness } = require('../services/businessService');
const { getSettings } = require('../services/settingsService');
const { getAvailability } = require('../services/availability');
const { Service } = require('../models');
const { fromMinutes, toMinutes, isValidDate, isValidTime } = require('../utils/time');
const { HttpError, notFound, badRequest } = require('../utils/errors');

const router = express.Router();

router.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Troppe richieste, riprova tra qualche minuto' } },
}));

async function load(token) {
  const booking = await bookingService.findByManageToken(token);
  const business = await getBusiness(booking.businessId);
  if (!business) throw notFound('Prenotazione non trovata');
  const settings = await getSettings(business.slug);
  return { booking, business, settings };
}

function serialize({ booking, business, settings }) {
  return {
    serviceName: booking.serviceName,
    staffName: booking.staffName || '',
    durationMinutes: booking.durationMinutes,
    price: booking.priceCents / 100,
    date: booking.date,
    start: fromMinutes(booking.startMinutes),
    end: fromMinutes(booking.endMinutes),
    customerName: booking.customer.name,
    status: booking.status,
    cancelledBy: booking.cancelledBy || null,
    past: bookingService.minutesUntil(business, booking) < 0,
    canCancel: bookingService.canCustomerCancel(business, settings, booking),
    // Spostare = stesse regole della disdetta (entro il preavviso), se il servizio esiste ancora
    canMove: bookingService.canCustomerCancel(business, settings, booking) && Boolean(booking.serviceId),
    serviceId: booking.serviceId ? String(booking.serviceId) : null,
    staffId: booking.staffId ? String(booking.staffId) : null,
    cancelNoticeMinutes: settings.cancelNoticeMinutes,
    showDuration: settings.showDuration !== false,
    business: {
      slug: business.slug,
      name: business.name,
      logo: business.logo,
      address: business.address,
      phone: business.phone,
      primaryColor: business.primaryColor,
      accentColor: business.accentColor,
      locale: business.locale,
      currency: business.currency,
    },
  };
}

router.get('/:token', async (req, res) => {
  res.json(serialize(await load(req.params.token)));
});

router.post('/:token/cancel', async (req, res) => {
  const ctx = await load(req.params.token);
  if (ctx.booking.status === 'cancelled') return res.json(serialize(ctx));
  if (!bookingService.canCustomerCancel(ctx.business, ctx.settings, ctx.booking)) {
    throw new HttpError(409, "Ormai è tardi per disdire online: chiama il negozio", 'TOO_LATE');
  }
  ctx.booking = await bookingService.cancelBooking(ctx.business, ctx.booking._id, { by: 'customer' });
  return res.json(serialize(ctx));
});

router.post('/:token/move', async (req, res) => {
  const ctx = await load(req.params.token);
  const { date, time } = req.body || {};
  if (!isValidDate(date) || !isValidTime(time)) throw badRequest('Scegli giorno e orario');
  if (!bookingService.canCustomerCancel(ctx.business, ctx.settings, ctx.booking) || !ctx.booking.serviceId) {
    throw new HttpError(409, 'Ormai è tardi per spostarlo online: chiama il negozio', 'TOO_LATE');
  }
  const service = await Service.findOne({ _id: ctx.booking.serviceId, businessId: ctx.business.slug });
  if (!service) throw new HttpError(409, 'Questo servizio non si prenota più online: chiama il negozio', 'TOO_LATE');
  // Il nuovo orario deve essere libero secondo le stesse regole delle prenotazioni online
  const options = { excludeBookingId: ctx.booking._id, staffId: ctx.booking.staffId ? String(ctx.booking.staffId) : undefined };
  const free = (await getAvailability(ctx.business, service, date, date, options)).get(date) || [];
  if (!free.includes(toMinutes(time))) throw new HttpError(409, "Quest'orario non è più libero: scegline un altro", 'SLOT_TAKEN');
  ctx.booking = await bookingService.updateBooking(ctx.business, ctx.booking._id, { date, time }, { by: 'customer' });
  return res.json(serialize(ctx));
});

module.exports = router;
