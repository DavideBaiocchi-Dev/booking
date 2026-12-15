/**
 * App del pannello per il titolare (pensata per il telefono).
 *
 *   Agenda       appuntamenti del giorno (o della settimana), nuovo appuntamento
 *   Shop         richieste dei clienti e prodotti (disponibile/esaurito con un tocco)
 *   Clienti      schede con storico e note (es. formula del colore)
 *   Numeri       statistiche del mese
 *   Impostazioni orari, ferie, servizi, promemoria, notifiche… e le avanzate
 *
 * Le funzioni meno usate restano nel pannello completo (/admin/avanzate).
 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var view = $('view');
  var S = { me: null, business: null, services: null, settings: null, products: null };
  var DAYS = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
  var WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
  var COLORS = ['#c48a6c', '#d9a3a0', '#b88fc4', '#7f9cc9', '#6fb3a8', '#8fbf6f', '#e0b453', '#9b948d'];

  /* ------------------------------ Utility ------------------------------- */

  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else if (k === 'style') n.setAttribute('style', v);
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else if (v === true) n.setAttribute(k, '');
      else n.setAttribute(k, v);
    });
    [].concat(children || []).forEach(function (c) {
      if (c == null || c === false) return;
      n.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    });
    return n;
  }

  function api(method, path, body) {
    var init = { method: method, headers: { Accept: 'application/json' }, credentials: 'same-origin' };
    if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
    return fetch('/admin/api' + path, init).then(function (res) {
      if (res.status === 401) { window.location.href = '/admin/login'; throw new Error('Accesso richiesto'); }
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new Error((data.error && data.error.message) || 'Qualcosa non ha funzionato. Riprova.');
        return data;
      });
    });
  }
  var GET = function (p) { return api('GET', p); };

  var toastTimer;
  function toast(text, error) {
    var t = $('toast');
    t.textContent = text;
    t.className = 'toast' + (error ? ' toast--error' : '');
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, error ? 4500 : 2600);
  }
  function fail(err) { toast(err.message || String(err), true); }

  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  var toMin = function (t) { var p = t.split(':'); return +p[0] * 60 + +p[1]; };
  var fromMin = function (m) { return pad(Math.floor(m / 60)) + ':' + pad(m % 60); };
  var parseDate = function (d) { return new Date(d + 'T12:00:00'); };
  function addDays(d, n) { var x = parseDate(d); x.setDate(x.getDate() + n); return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate()); }
  function tz() { return (S.business && S.business.timezone) || 'Europe/Rome'; }
  function nowParts() {
    var p = new Intl.DateTimeFormat('en-CA', { timeZone: tz(), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
    var g = function (t) { return p.find(function (x) { return x.type === t; }).value; };
    return { date: g('year') + '-' + g('month') + '-' + g('day'), minutes: +g('hour') * 60 + +g('minute') };
  }
  var today = function () { return nowParts().date; };
  function longDate(d) { return parseDate(d).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }); }
  function shortDate(d) { return parseDate(d).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' }); }
  function relDay(d) {
    var t = today();
    if (d === t) return 'Oggi';
    if (d === addDays(t, 1)) return 'Domani';
    if (d === addDays(t, -1)) return 'Ieri';
    return null;
  }
  function money(v) { return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', minimumFractionDigits: v % 1 ? 2 : 0 }).format(v || 0); }
  function weekday(d) { return parseDate(d).getDay(); }
  function telHref(p) { return 'tel:' + String(p || '').replace(/[^+\d]/g, ''); }
  function waHref(p) {
    var d = String(p || '').replace(/\D/g, '').replace(/^00/, '');
    if (!/^(39)?3/.test(d)) return '';
    if (d.length <= 10) d = '39' + d;
    return 'https://wa.me/' + d;
  }
  function phoneKey(p) { return String(p || '').replace(/\D/g, '').slice(-10); }
  function serviceColor(id) {
    var s = (S.services || []).find(function (x) { return x.id === id; });
    return (s && s.color) || '';
  }
  function setTitle(t) { $('top-title').textContent = t; document.title = t + ' · ' + ((S.business && S.business.name) || 'Agenda'); }
  function busy() { view.innerHTML = ''; view.appendChild(el('div', { class: 'loading' }, el('span', { class: 'spinner' }))); }
  function isDemo() { return S.me && S.me.role === 'demo'; }

  /* ------------------------------ Finestra ------------------------------ */

  function openSheet(title, content) {
    $('sheet-title').textContent = title;
    var body = $('sheet-body');
    body.innerHTML = '';
    [].concat(content).forEach(function (c) { if (c) body.appendChild(c); });
    $('sheet').hidden = false;
    document.body.style.overflow = 'hidden';
    body.scrollTop = 0;
  }
  function closeSheet() { $('sheet').hidden = true; document.body.style.overflow = ''; }
  document.addEventListener('click', function (e) { if (e.target.closest('[data-close]')) closeSheet(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('sheet').hidden) closeSheet(); });

  /** Conferma chiara prima di eliminare/annullare (mai un clic per sbaglio). */
  function confirmBox(question, yesLabel, onYes) {
    var yes = el('button', { type: 'button', class: 'btn btn--danger-full btn--block', text: yesLabel });
    yes.addEventListener('click', function () {
      yes.disabled = true;
      Promise.resolve(onYes()).then(closeSheet).catch(function (err) { yes.disabled = false; fail(err); });
    });
    openSheet('Sei sicura?', [
      el('p', { class: 'confirm-text', text: question }),
      el('div', { class: 'stack' }, [yes, el('button', { type: 'button', class: 'btn btn--block', 'data-close': true, text: 'No, lascia stare' })]),
    ]);
  }

  function field(label, input, hint) {
    return el('label', { class: 'field' }, [el('span', { text: label }), input, hint ? el('small', { text: hint }) : null]);
  }
  function input(attrs) { return el('input', Object.assign({ class: 'input' }, attrs)); }
  function switchBtn(on, labelOn, labelOff, onChange) {
    var b = el('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': on ? 'true' : 'false' }, [el('i'), el('span', { text: on ? labelOn : labelOff })]);
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      var next = b.getAttribute('aria-checked') !== 'true';
      b.setAttribute('aria-checked', next ? 'true' : 'false');
      b.lastChild.textContent = next ? labelOn : labelOff;
      if (onChange) onChange(next, b);
    });
    return b;
  }
  function switchRow(title, sub, on, onChange) {
    var sw = switchBtn(on, 'Sì', 'No', onChange);
    return { row: el('div', { class: 'switch-row' }, [el('span', null, [title, sub ? el('small', { text: sub }) : null]), sw]), sw: sw };
  }
  function seg(options, current, onPick) {
    var box = el('div', { class: 'seg', role: 'group' });
    options.forEach(function (o) {
      var b = el('button', { type: 'button', 'aria-pressed': o.value === current ? 'true' : 'false' }, [o.label, o.badge ? el('b', { text: o.badge }) : null]);
      b.addEventListener('click', function () {
        Array.prototype.forEach.call(box.children, function (c) { c.setAttribute('aria-pressed', c === b ? 'true' : 'false'); });
        onPick(o.value);
      });
      box.appendChild(b);
    });
    return box;
  }
  function backRow(label, hash) {
    return el('a', { class: 'btn btn--small', href: hash, style: 'margin-bottom:12px' }, '‹ ' + label);
  }

  /* ------------------------------ Dati base ----------------------------- */

  function loadServices(force) {
    if (S.services && !force) return Promise.resolve(S.services);
    return GET('/services').then(function (l) { S.services = l; return l; });
  }
  function loadSettings(force) {
    if (S.settings && !force) return Promise.resolve(S.settings);
    return GET('/settings').then(function (s) { S.settings = s; return s; });
  }
  function intervalsOf(date) { return ((S.settings && S.settings.openingHours[weekday(date)]) || []).map(function (i) { return { start: toMin(i.start), end: toMin(i.end) }; }); }

  /* ================================ AGENDA ================================ */

  var agendaMode = 'giorno';

  function renderAgenda(date) {
    date = date || today();
    busy();
    var weekMode = agendaMode === 'settimana';
    var from = weekMode ? addDays(date, -((weekday(date) + 6) % 7)) : date;
    var to = weekMode ? addDays(from, 6) : date;
    return Promise.all([loadServices(), loadSettings(), GET('/bookings?from=' + from + '&to=' + to), GET('/blocks?from=' + from + '&to=' + to)])
      .then(function (r) {
        var bookings = r[2];
        var blocks = r[3];
        view.innerHTML = '';
        setTitle(weekMode ? 'Settimana' : (relDay(date) || 'Agenda'));
        view.appendChild(seg([{ value: 'giorno', label: 'Giorno' }, { value: 'settimana', label: 'Settimana' }], agendaMode, function (v) {
          agendaMode = v;
          renderAgenda(date);
        }));
        if (weekMode) renderWeek(from, bookings, blocks);
        else renderDay(date, bookings, blocks);
        view.appendChild(el('button', { type: 'button', class: 'fab', onclick: function () { openBookingForm(null, weekMode ? today() : date); } }, [el('span', { text: '+' }), 'Appuntamento']));
      })
      .catch(fail);
  }

  function dayBar(date, step, label, sub) {
    var go = function (d) { window.location.hash = (agendaMode === 'settimana' ? '#agenda/' : '#agenda/') + d; };
    var lbl = el('div', { class: 'daybar__label' }, [el('strong', { text: label })]);
    if (date !== today() || agendaMode === 'settimana') lbl.appendChild(el('button', { type: 'button', text: 'Torna a oggi', onclick: function () { go(today()); } }));
    else if (sub) lbl.appendChild(el('span', { class: 'muted', text: sub }));
    return el('div', { class: 'daybar' }, [
      el('button', { type: 'button', class: 'daybar__arrow', 'aria-label': 'Indietro', text: '‹', onclick: function () { go(addDays(date, -step)); } }),
      lbl,
      el('button', { type: 'button', class: 'daybar__arrow', 'aria-label': 'Avanti', text: '›', onclick: function () { go(addDays(date, step)); } }),
    ]);
  }

  function renderDay(date, bookings, blocks) {
    var rel = relDay(date);
    view.appendChild(dayBar(date, 1, rel ? rel + ', ' + parseDate(date).getDate() + ' ' + parseDate(date).toLocaleDateString('it-IT', { month: 'long' }) : longDate(date), rel ? DAYS[weekday(date)] : ''));
    var open = intervalsOf(date);
    var dayBookings = bookings.filter(function (b) { return b.date === date; });
    var dayBlocks = blocks.filter(function (b) { return b.date === date; });
    var total = dayBookings.reduce(function (s, b) { return s + b.price; }, 0);
    view.appendChild(el('p', { class: 'daysum', text: dayBookings.length
      ? dayBookings.length + (dayBookings.length === 1 ? ' appuntamento' : ' appuntamenti') + ' · ' + money(total)
      : (open.length ? 'Nessun appuntamento' : '') }));

    var allDayBlock = dayBlocks.find(function (b) { return b.allDay; });
    if (!open.length && !dayBookings.length) {
      view.appendChild(el('div', { class: 'closed', text: 'Il salone è chiuso questo giorno.' }));
      return;
    }
    if (allDayBlock) view.appendChild(el('div', { class: 'closed', text: 'Giornata chiusa' + (allDayBlock.reason ? ': ' + allDayBlock.reason : '') + '.' }));

    var items = dayBookings.map(function (b) { return { kind: 'b', start: toMin(b.start), end: toMin(b.end), b: b }; })
      .concat(dayBlocks.filter(function (b) { return !b.allDay; }).map(function (b) { return { kind: 'x', start: toMin(b.start), end: toMin(b.end), b: b }; }))
      .sort(function (a, b) { return a.start - b.start; });

    var now = nowParts();
    var isToday = date === now.date;
    var list = el('div', { class: 'stack' });
    // Spazi liberi di almeno 30 minuti dentro l'orario di apertura
    var cursor = null;
    var gapsBefore = function (until) {
      open.forEach(function (iv) {
        var s = Math.max(iv.start, cursor == null ? iv.start : cursor);
        var e = Math.min(iv.end, until);
        if (isToday) s = Math.max(s, Math.ceil(now.minutes / 15) * 15);
        if (e - s >= 30 && !allDayBlock) list.appendChild(el('div', { class: 'gap', text: 'Libero ' + fromMin(s) + ' – ' + fromMin(e) }));
      });
    };
    items.forEach(function (it) {
      gapsBefore(it.start);
      cursor = Math.max(cursor || 0, it.end);
      if (it.kind === 'x') {
        list.appendChild(el('button', { type: 'button', class: 'appt appt--block', onclick: function () { openBlock(it.b); } }, [
          el('div', { class: 'appt__time' }, [el('strong', { text: it.b.start }), el('small', { text: it.b.end })]),
          el('div', { class: 'appt__who' }, [el('strong', { text: 'Orario bloccato' }), el('span', { text: it.b.reason || 'Nessuna prenotazione' })]),
        ]));
        return;
      }
      var b = it.b;
      var past = isToday ? it.end <= now.minutes : date < now.date;
      var current = isToday && it.start <= now.minutes && it.end > now.minutes;
      var color = serviceColor(b.serviceId);
      list.appendChild(el('button', {
        type: 'button', class: 'appt' + (past ? ' appt--past' : '') + (current ? ' appt--now' : ''),
        style: color ? '--c:' + color : null, onclick: function () { openBooking(b); },
      }, [
        el('div', { class: 'appt__time' }, [el('strong', { text: b.start }), el('small', { text: b.end })]),
        el('div', { class: 'appt__who' }, [
          el('strong', { text: b.customer.name }),
          el('span', { text: b.serviceName + (b.staffName ? ' · ' + b.staffName : '') }),
          b.source === 'online' && b.createdAt && Date.now() - new Date(b.createdAt).getTime() < 36 * 3600 * 1000 ? el('span', { class: 'appt__tag', text: 'Nuova dal sito' }) : null,
        ]),
      ]));
    });
    gapsBefore(24 * 60);
    view.appendChild(list);
  }

  function renderWeek(from, bookings, blocks) {
    var to = addDays(from, 6);
    var a = parseDate(from); var z = parseDate(to);
    view.appendChild(dayBar(from, 7, a.getDate() + (a.getMonth() !== z.getMonth() ? ' ' + a.toLocaleDateString('it-IT', { month: 'short' }) : '') + ' – ' + z.getDate() + ' ' + z.toLocaleDateString('it-IT', { month: 'long' })));
    var list = el('div', { class: 'stack' });
    for (var i = 0; i < 7; i += 1) {
      (function (d) {
        var dayB = bookings.filter(function (b) { return b.date === d; });
        var closed = !intervalsOf(d).length || blocks.some(function (b) { return b.date === d && b.allDay; });
        var box = el('div', { class: 'week-day' + (d === today() ? ' week-day--today' : '') });
        box.appendChild(el('button', { type: 'button', class: 'week-day__head', onclick: function () { agendaMode = 'giorno'; window.location.hash = '#agenda/' + d; } }, [
          el('strong', { text: (relDay(d) ? relDay(d) + ' · ' : '') + shortDate(d) }),
          el('span', { text: dayB.length ? dayB.length + (dayB.length === 1 ? ' appuntamento ›' : ' appuntamenti ›') : (closed ? 'Chiuso' : 'Libero ›') }),
        ]));
        dayB.forEach(function (b) {
          var c = serviceColor(b.serviceId);
          box.appendChild(el('button', { type: 'button', class: 'week-row', style: c ? '--c:' + c : null, onclick: function () { openBooking(b); } }, [
            el('b', { text: b.start }), el('i'), el('span', { text: b.customer.name + ' · ' + b.serviceName }),
          ]));
        });
        list.appendChild(box);
      })(addDays(from, i));
    }
    view.appendChild(list);
  }

  function openBooking(b) {
    var wa = waHref(b.customer.phone);
    var kv = el('dl', { class: 'kv' }, [
      el('div', null, [el('dt', { text: 'Quando' }), el('dd', { text: (relDay(b.date) || shortDate(b.date)) + ', ' + b.start + ' – ' + b.end })]),
      el('div', null, [el('dt', { text: 'Prezzo' }), el('dd', { text: money(b.price) })]),
      el('div', null, [el('dt', { text: 'Telefono' }), el('dd', { text: b.customer.phone })]),
      b.customer.email ? el('div', null, [el('dt', { text: 'Email' }), el('dd', { text: b.customer.email })]) : null,
      b.notes ? el('div', null, [el('dt', { text: 'Note' }), el('dd', { text: b.notes })]) : null,
      el('div', null, [el('dt', { text: 'Prenotato' }), el('dd', { text: b.source === 'online' ? 'dal sito' : 'in salone' })]),
    ]);
    openSheet(b.customer.name, [
      el('div', { class: 'detail' }, [el('span', { text: b.serviceName })]),
      el('div', { class: 'btn-row', style: 'margin-bottom:14px' }, [
        el('a', { class: 'btn btn--primary', href: telHref(b.customer.phone), text: 'Chiama' }),
        wa ? el('a', { class: 'btn', href: wa, target: '_blank', rel: 'noopener', text: 'WhatsApp' }) : null,
      ]),
      kv,
      el('div', { class: 'stack' }, [
        el('button', { type: 'button', class: 'btn btn--block', text: 'Sposta o modifica', onclick: function () { openBookingForm(b); } }),
        el('a', { class: 'btn btn--block', href: '#clienti/' + phoneKey(b.customer.phone), onclick: closeSheet, text: 'Scheda cliente' }),
        el('button', { type: 'button', class: 'btn btn--danger btn--block', text: 'Annulla appuntamento', onclick: function () {
          confirmBox('Annullare l\'appuntamento di ' + b.customer.name + ' (' + b.serviceName + ', ' + (relDay(b.date) || shortDate(b.date)) + ' alle ' + b.start + ')?' +
            (b.customer.email ? ' Le arriverà un\'email di avviso.' : ''), 'Sì, annulla l\'appuntamento', function () {
            return api('DELETE', '/bookings/' + b.id).then(function () { toast('Appuntamento annullato'); route(); });
          });
        } }),
      ]),
    ]);
  }

  function openBlock(x) {
    openSheet('Orario bloccato', [
      el('p', { class: 'confirm-text', text: shortDate(x.date) + ', ' + x.start + ' – ' + x.end + (x.reason ? ' · ' + x.reason : '') }),
      el('button', { type: 'button', class: 'btn btn--danger btn--block', text: 'Sblocca questo orario', onclick: function () {
        confirmBox('Rendere di nuovo prenotabile questo orario?', 'Sì, sblocca', function () {
          return api('DELETE', '/blocks/' + x.id).then(function () { toast('Orario sbloccato'); route(); });
        });
      } }),
    ]);
  }

  /** Nuovo appuntamento (preso in salone o al telefono) o modifica di uno esistente. */
  function openBookingForm(existing, date) {
    var state = { serviceId: existing ? existing.serviceId : '', date: existing ? existing.date : (date || today()), time: existing ? existing.start : '' };
    var svc = el('select', { class: 'input' }, [el('option', { value: '', text: 'Scegli il servizio…' })]);
    var cats = {};
    (S.services || []).forEach(function (s) {
      var c = s.category || 'Servizi';
      if (!cats[c]) { cats[c] = el('optgroup', { label: c }); svc.appendChild(cats[c]); }
      cats[c].appendChild(el('option', { value: s.id, text: s.name + ' · ' + s.durationMinutes + ' min · ' + money(s.price) }));
    });
    svc.value = state.serviceId || '';
    var dateIn = input({ type: 'date', value: state.date });
    var times = el('div', { class: 'chips' });
    var other = input({ type: 'time', step: 300, value: state.time || '' });
    var name = input({ autocomplete: 'off', value: existing ? existing.customer.name : '', placeholder: 'Nome e cognome' });
    var found = el('div', { class: 'chips', style: 'margin:-6px 0 14px' });
    var phone = input({ type: 'tel', inputmode: 'tel', value: existing ? existing.customer.phone : '', placeholder: 'Cellulare' });
    var email = input({ type: 'email', inputmode: 'email', value: existing ? existing.customer.email : '', placeholder: 'Facoltativa' });
    var notes = el('textarea', { class: 'input', rows: 2, placeholder: 'Facoltative' });
    notes.value = existing ? existing.notes : '';
    var save = el('button', { type: 'button', class: 'btn btn--primary btn--block', text: existing ? 'Salva le modifiche' : 'Salva appuntamento' });

    function pickTime(t) {
      state.time = t;
      other.value = t;
      Array.prototype.forEach.call(times.children, function (c) { c.setAttribute('aria-pressed', c.textContent === t ? 'true' : 'false'); });
    }
    function refreshTimes() {
      times.innerHTML = '';
      var s = (S.services || []).find(function (x) { return x.id === svc.value; });
      if (!s || !dateIn.value) { times.appendChild(el('p', { class: 'hint', text: 'Scegli prima servizio e giorno.' })); return; }
      var d = dateIn.value;
      Promise.all([GET('/bookings?from=' + d + '&to=' + d), GET('/blocks?from=' + d + '&to=' + d)]).then(function (r) {
        times.innerHTML = '';
        var taken = r[0].filter(function (b) { return !existing || b.id !== existing.id; }).map(function (b) { return [toMin(b.start), toMin(b.end)]; })
          .concat(r[1].map(function (b) { return [toMin(b.start), toMin(b.end)]; }));
        var open = intervalsOf(d);
        var step = (S.settings && S.settings.slotStepMinutes) || 15;
        var now = nowParts();
        var any = false;
        open.forEach(function (iv) {
          for (var t = iv.start; t + s.durationMinutes <= iv.end; t += step) {
            var clash = taken.some(function (x) { return t < x[1] && t + s.durationMinutes > x[0]; });
            var gone = d < now.date || (d === now.date && t < now.minutes - 30);
            if (gone) continue;
            any = true;
            var label = fromMin(t);
            times.appendChild(el('button', { type: 'button', class: 'chip', disabled: clash, 'aria-pressed': label === state.time ? 'true' : 'false', text: label, onclick: (function (l) { return function () { pickTime(l); }; })(label) }));
          }
        });
        if (!any) times.appendChild(el('p', { class: 'hint', text: open.length ? 'Nessun orario libero: puoi scriverne uno qui sotto.' : 'Il salone è chiuso questo giorno: se vuoi, scrivi tu l\'orario qui sotto.' }));
      }).catch(fail);
    }
    var searchTimer;
    name.addEventListener('input', function () {
      clearTimeout(searchTimer);
      var q = name.value.trim();
      found.innerHTML = '';
      if (q.length < 2 || existing) return;
      searchTimer = setTimeout(function () {
        GET('/customers?q=' + encodeURIComponent(q)).then(function (list) {
          found.innerHTML = '';
          list.slice(0, 3).forEach(function (c) {
            found.appendChild(el('button', { type: 'button', class: 'chip', text: c.name + ' · ' + c.phone, onclick: function () {
              name.value = c.name; phone.value = c.phone; email.value = c.email || ''; found.innerHTML = '';
            } }));
          });
        }).catch(function () {});
      }, 250);
    });
    svc.addEventListener('change', refreshTimes);
    dateIn.addEventListener('change', function () { state.time = ''; refreshTimes(); });
    other.addEventListener('change', function () { pickTime(other.value); });
    save.addEventListener('click', function () {
      if (!svc.value) return toast('Scegli il servizio', true);
      if (!state.time) return toast('Scegli l\'orario', true);
      if (name.value.trim().length < 2) return toast('Scrivi il nome del cliente', true);
      if (phone.value.replace(/\D/g, '').length < 6) return toast('Scrivi il numero di telefono', true);
      var body = { serviceId: svc.value, date: dateIn.value, time: state.time, customer: { name: name.value.trim(), phone: phone.value.trim(), email: email.value.trim() }, notes: notes.value };
      save.disabled = true;
      (existing ? api('PUT', '/bookings/' + existing.id, body) : api('POST', '/bookings', body))
        .then(function (b) {
          closeSheet();
          toast(existing ? 'Appuntamento aggiornato' : 'Appuntamento salvato');
          agendaMode = 'giorno';
          if (window.location.hash === '#agenda/' + b.date) route(); else window.location.hash = '#agenda/' + b.date;
        })
        .catch(function (err) { save.disabled = false; fail(err); });
    });
    openSheet(existing ? 'Modifica appuntamento' : 'Nuovo appuntamento', [
      field('Servizio', svc),
      field('Giorno', dateIn),
      el('div', { class: 'field' }, [el('span', { text: 'Orario' }), times, el('small', { text: 'Altro orario:' }), other]),
      field('Nome del cliente', name), found,
      field('Telefono', phone),
      field('Email', email, 'Se la scrivi, il cliente riceve conferma e promemoria.'),
      field('Note', notes),
      save,
    ]);
    refreshTimes();
  }

  /* ================================= SHOP ================================= */

  var shopTab = 'richieste';

  function renderShop(sub) {
    if (sub === 'prodotti') shopTab = 'prodotti';
    if (sub === 'richieste') shopTab = 'richieste';
    busy();
    setTitle('Shop');
    return Promise.all([GET('/orders?status=aperti'), GET('/products')]).then(function (r) {
      S.products = r[1];
      updateBadge(r[0]);
      view.innerHTML = '';
      var openCount = r[0].filter(function (o) { return o.status === 'nuovo'; }).length;
      view.appendChild(seg([
        { value: 'richieste', label: 'Richieste', badge: openCount ? String(openCount) : '' },
        { value: 'prodotti', label: 'Prodotti' },
      ], shopTab, function (v) { shopTab = v; window.location.hash = '#shop/' + v; }));
      var box = el('div', { style: 'margin-top:14px' });
      view.appendChild(box);
      if (shopTab === 'richieste') renderOrders(box, r[0]); else renderProducts(box);
    }).catch(fail);
  }

  function renderOrders(box, orders, all) {
    box.innerHTML = '';
    if (!orders.length) {
      box.appendChild(el('div', { class: 'empty' }, [el('strong', { text: all ? 'Nessuna richiesta' : 'Nessuna richiesta da preparare' }), 'Quando un cliente chiede dei prodotti dal sito, la trovi qui (e ti arriva una notifica).']));
    }
    var list = el('div', { class: 'stack' });
    orders.forEach(function (o) {
      var when = new Date(o.createdAt);
      var d = when.toISOString().slice(0, 10);
      var label = { nuovo: ['Da preparare', 'pill--warn'], pronto: ['Pronto per il ritiro', 'pill--ok'], ritirato: ['Ritirato', 'pill--muted'], annullato: ['Annullato', 'pill--muted'] }[o.status];
      var actions = el('div', { class: 'btn-row' });
      if (o.status === 'nuovo') actions.appendChild(el('button', { type: 'button', class: 'btn btn--accent', text: 'È pronto', onclick: function () { setOrder(o, 'pronto'); } }));
      if (o.status === 'nuovo' || o.status === 'pronto') actions.appendChild(el('button', { type: 'button', class: 'btn btn--ok', text: 'Ritirato', onclick: function () { setOrder(o, 'ritirato'); } }));
      actions.appendChild(el('a', { class: 'btn', href: telHref(o.customer.phone), text: 'Chiama' }));
      var card = el('div', { class: 'order order--' + o.status }, [
        el('div', { class: 'order__head' }, [el('strong', { text: o.customer.name }), el('small', { text: (relDay(d) || shortDate(d)) + ' ' + pad(when.getHours()) + ':' + pad(when.getMinutes()) })]),
        el('span', { class: 'pill ' + label[1], text: label[0] }),
        o.pickupDate ? el('p', { class: 'hint', style: 'margin:8px 0 0', text: 'Lo ritira all\'appuntamento di ' + (relDay(o.pickupDate) || shortDate(o.pickupDate)).toLowerCase() }) : null,
        el('ul', null, o.items.map(function (i) { return el('li', { text: (i.qty > 1 ? i.qty + ' × ' : '') + (i.brand ? i.brand + ' ' : '') + i.name + (i.variant ? ' (' + i.variant + ')' : '') }); })),
        el('div', { class: 'order__total', text: 'Totale ' + money(o.total) + ' · ' + o.customer.phone }),
        o.notes ? el('p', { class: 'hint', text: 'Note: ' + o.notes }) : null,
        actions,
        o.status === 'nuovo' || o.status === 'pronto' ? el('button', { type: 'button', class: 'btn btn--small btn--danger', style: 'margin-top:10px', text: 'Annulla richiesta', onclick: function () {
          confirmBox('Annullare la richiesta di ' + o.customer.name + '?', 'Sì, annulla', function () { return setOrder(o, 'annullato', true); });
        } }) : null,
      ]);
      list.appendChild(card);
    });
    box.appendChild(list);
    if (!all) {
      box.appendChild(el('button', { type: 'button', class: 'btn btn--block', style: 'margin-top:16px', text: 'Vedi anche quelle già ritirate', onclick: function () {
        GET('/orders').then(function (l) { renderOrders(box, l, true); }).catch(fail);
      } }));
    }
  }

  function setOrder(o, status, quiet) {
    return api('PUT', '/orders/' + o.id, { status: status }).then(function () {
      if (!quiet) toast(status === 'pronto' ? 'Segnato come pronto' : status === 'ritirato' ? 'Segnato come ritirato' : 'Fatto');
      route();
    }).catch(function (err) { fail(err); throw err; });
  }

  var productQuery = '';
  var productBrand = '';
  function renderProducts(box) {
    box.innerHTML = '';
    var search = input({ type: 'search', placeholder: 'Cerca un prodotto', value: productQuery });
    var brands = [];
    S.products.forEach(function (p) { if (p.brand && brands.indexOf(p.brand) < 0) brands.push(p.brand); });
    var brandChips = el('div', { class: 'chips chips--scroll', style: 'margin-bottom:12px' });
    [''].concat(brands).forEach(function (b) {
      brandChips.appendChild(el('button', { type: 'button', class: 'chip', 'aria-pressed': b === productBrand ? 'true' : 'false', text: b || 'Tutte', onclick: function () { productBrand = b; renderProducts(box); } }));
    });
    var list = el('div', { class: 'stack' });
    function draw() {
      list.innerHTML = '';
      var q = productQuery.trim().toLowerCase();
      var shown = S.products.filter(function (p) {
        return (!productBrand || p.brand === productBrand) && (!q || (p.name + ' ' + p.brand + ' ' + p.category).toLowerCase().indexOf(q) >= 0);
      });
      if (!shown.length) list.appendChild(el('div', { class: 'empty', text: 'Nessun prodotto trovato.' }));
      shown.forEach(function (p) {
        var sw = switchBtn(p.available, 'Disponibile', 'Esaurito', function (on, b) {
          api('PUT', '/products/' + p.id, { available: on })
            .then(function () { p.available = on; toast(on ? p.name + ': di nuovo disponibile' : p.name + ': segnato esaurito'); })
            .catch(function (err) { b.setAttribute('aria-checked', on ? 'false' : 'true'); b.lastChild.textContent = on ? 'Esaurito' : 'Disponibile'; fail(err); });
        });
        list.appendChild(el('div', { class: 'row', role: 'button', tabindex: '0', onclick: function () { openProductForm(p); } }, [
          p.photo ? el('img', { class: 'thumb', src: p.photo, alt: '', loading: 'lazy' }) : el('span', { class: 'thumb' }),
          el('div', { class: 'row__main' }, [
            el('strong', { text: p.name }),
            el('span', { text: [p.brand, money(p.price)].filter(Boolean).join(' · ') }),
            p.recommended ? el('span', { class: 'pill pill--star', style: 'margin-top:4px;display:inline-block', text: '★ Consigliato' }) : null,
          ]),
          sw,
        ]));
      });
    }
    search.addEventListener('input', function () { productQuery = search.value; draw(); });
    box.appendChild(el('div', { class: 'search' }, search));
    if (brands.length > 1) box.appendChild(brandChips);
    box.appendChild(list);
    draw();
    box.appendChild(el('div', { class: 'stack', style: 'margin-top:16px' }, [
      el('a', { class: 'btn btn--block', href: '#impostazioni/shop', text: 'Marche, categorie ed email degli ordini' }),
    ]));
    view.appendChild(el('button', { type: 'button', class: 'fab', onclick: function () { openProductForm(null); } }, [el('span', { text: '+' }), 'Prodotto']));
  }

  /** Riduce la foto del telefono (spesso 4–10 MB) a un JPEG leggero prima di caricarla. */
  function shrinkPhoto(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('Non riesco a leggere la foto')); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('Formato della foto non supportato')); };
        img.onload = function () {
          var max = 1200;
          var scale = Math.min(1, max / Math.max(img.width, img.height));
          var c = document.createElement('canvas');
          c.width = Math.round(img.width * scale);
          c.height = Math.round(img.height * scale);
          var ctx = c.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          c.toBlob(function (blob) { blob ? resolve({ blob: blob, preview: c.toDataURL('image/jpeg', 0.6) }) : reject(new Error('Foto non valida')); }, 'image/jpeg', 0.85);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  function uploadPhoto(blob) {
    return fetch('/admin/api/uploads', { method: 'POST', headers: { 'Content-Type': 'image/jpeg', Accept: 'application/json' }, body: blob, credentials: 'same-origin' })
      .then(function (res) { return res.json().then(function (d) { if (!res.ok) throw new Error((d.error && d.error.message) || 'Caricamento non riuscito'); return d.url; }); });
  }

  function optionList(values, current, placeholder) {
    var sel = el('select', { class: 'input' }, [el('option', { value: '', text: placeholder })]);
    var list = values.slice();
    if (current && list.indexOf(current) < 0) list.push(current);
    list.forEach(function (v) { sel.appendChild(el('option', { value: v, text: v })); });
    sel.appendChild(el('option', { value: '__nuova', text: '+ Aggiungi nuova…' }));
    sel.value = current || '';
    sel.addEventListener('change', function () {
      if (sel.value !== '__nuova') return;
      var v = (window.prompt('Scrivi il nome') || '').trim();
      if (!v) { sel.value = current || ''; return; }
      sel.insertBefore(el('option', { value: v, text: v }), sel.lastChild);
      sel.value = v;
    });
    return sel;
  }

  function openProductForm(p) {
    var shop = (S.business && S.business.shop) || { brands: [], categories: [] };
    var brands = shop.brands.slice();
    var cats = shop.categories.slice();
    (S.products || []).forEach(function (x) {
      if (x.brand && brands.indexOf(x.brand) < 0) brands.push(x.brand);
      if (x.category && cats.indexOf(x.category) < 0) cats.push(x.category);
    });
    var photo = p ? p.photo : '';
    var pending = null;
    var preview = photo ? el('img', { src: photo, alt: '' }) : el('span', { class: 'ph', text: '📷' });
    var file = el('input', { type: 'file', accept: 'image/*' });
    var pickLabel = el('label', { class: 'btn btn--block' }, [photo ? 'Cambia foto' : 'Scatta o scegli una foto', file]);
    file.addEventListener('change', function () {
      if (!file.files[0]) return;
      shrinkPhoto(file.files[0]).then(function (r) {
        pending = r.blob;
        var img = el('img', { src: r.preview, alt: '' });
        preview.replaceWith(img);
        preview = img;
      }).catch(fail);
    });
    var name = input({ value: p ? p.name : '' });
    var brand = optionList(brands, p ? p.brand : '', 'Scegli la marca…');
    var cat = optionList(cats, p ? p.category : '', 'Scegli la categoria…');
    var price = input({ inputmode: 'decimal', value: p ? String(p.price).replace('.', ',') : '', placeholder: 'es. 24,50' });
    var size = input({ value: p ? p.size : '', placeholder: 'es. 250 ml' });
    var desc = el('textarea', { class: 'input', rows: 4 }); desc.value = p ? p.description : '';
    var ingr = el('textarea', { class: 'input', rows: 3 }); ingr.value = p ? p.ingredients : '';
    var variants = el('textarea', { class: 'input', rows: 2, placeholder: 'Una per riga (es. tonalità o formati). Lascia vuoto se non ci sono.' }); variants.value = p ? p.variants.join('\n') : '';
    var avail = switchRow('Disponibile', 'Se è esaurito, sul sito non si può chiedere', p ? p.available : true);
    var star = switchRow((shop.recommendedLabel || 'Consigliato'), 'Etichetta in evidenza sul sito', p ? p.recommended : false);
    var save = el('button', { type: 'button', class: 'btn btn--primary btn--block', text: p ? 'Salva' : 'Aggiungi prodotto' });
    save.addEventListener('click', function () {
      if (!name.value.trim()) return toast('Scrivi il nome del prodotto', true);
      if (!price.value.trim()) return toast('Scrivi il prezzo', true);
      save.disabled = true;
      save.textContent = 'Salvataggio…';
      (pending ? uploadPhoto(pending) : Promise.resolve(photo)).then(function (url) {
        var body = {
          name: name.value, brand: brand.value === '__nuova' ? '' : brand.value, category: cat.value === '__nuova' ? '' : cat.value,
          price: price.value, size: size.value, description: desc.value, ingredients: ingr.value, variants: variants.value,
          photo: url || '', available: avail.sw.getAttribute('aria-checked') === 'true', recommended: star.sw.getAttribute('aria-checked') === 'true',
        };
        return p ? api('PUT', '/products/' + p.id, body) : api('POST', '/products', body);
      }).then(function () {
        closeSheet();
        toast(p ? 'Prodotto aggiornato' : 'Prodotto aggiunto');
        shopTab = 'prodotti';
        route();
      }).catch(function (err) { save.disabled = false; save.textContent = p ? 'Salva' : 'Aggiungi prodotto'; fail(err); });
    });
    openSheet(p ? 'Modifica prodotto' : 'Nuovo prodotto', [
      el('div', { class: 'photo-pick' }, [preview, pickLabel]),
      field('Nome', name),
      el('div', { class: 'two' }, [field('Marca', brand), field('Categoria', cat)]),
      el('div', { class: 'two' }, [field('Prezzo (€)', price), field('Formato', size)]),
      el('div', { class: 'stack', style: 'margin-bottom:16px' }, [avail.row, star.row]),
      field('Descrizione', desc),
      field('Ingredienti', ingr),
      field('Varianti', variants),
      save,
      p ? el('button', { type: 'button', class: 'btn btn--danger btn--block', style: 'margin-top:12px', text: 'Elimina prodotto', onclick: function () {
        confirmBox('Eliminare "' + p.name + '" dallo shop? Non si può annullare.', 'Sì, elimina', function () {
          return api('DELETE', '/products/' + p.id).then(function () { toast('Prodotto eliminato'); route(); });
        });
      } }) : null,
    ]);
  }

  function updateBadge(orders) {
    var n = (orders || []).filter(function (o) { return o.status === 'nuovo'; }).length;
    var b = $('badge-shop');
    b.textContent = String(n);
    b.hidden = !n;
  }

  /* ================================ CLIENTI =============================== */

  var customerQuery = '';
  function renderCustomers(key) {
    if (key) return renderCustomer(decodeURIComponent(key));
    setTitle('Clienti');
    view.innerHTML = '';
    var search = input({ type: 'search', placeholder: 'Cerca per nome o telefono', value: customerQuery });
    var list = el('div', { class: 'stack' });
    var timer;
    function load() {
      GET('/customers?q=' + encodeURIComponent(customerQuery)).then(function (rows) {
        list.innerHTML = '';
        if (!rows.length) list.appendChild(el('div', { class: 'empty' }, [el('strong', { text: customerQuery ? 'Nessun cliente trovato' : 'Ancora nessun cliente' }), 'Le schede si creano da sole quando un cliente prenota o chiede un prodotto.']));
        rows.forEach(function (c) {
          var info = c.nextDate ? 'Prossimo: ' + (relDay(c.nextDate) || shortDate(c.nextDate)) : c.lastDate ? 'Ultima volta: ' + shortDate(c.lastDate) : (c.orders ? c.orders + ' richieste shop' : '');
          list.appendChild(el('a', { class: 'row', href: '#clienti/' + c.key }, [
            el('span', { class: 'row__icon', text: (c.name || '?').charAt(0).toUpperCase() }),
            el('div', { class: 'row__main' }, [el('strong', { text: c.name }), el('span', { text: c.phone + (info ? ' · ' + info : '') })]),
            el('span', { class: 'row__go', text: '›' }),
          ]));
        });
      }).catch(fail);
    }
    search.addEventListener('input', function () { customerQuery = search.value; clearTimeout(timer); timer = setTimeout(load, 250); });
    view.appendChild(el('div', { class: 'search' }, search));
    view.appendChild(list);
    load();
  }

  function renderCustomer(key) {
    busy();
    GET('/customers/' + encodeURIComponent(key)).then(function (c) {
      view.innerHTML = '';
      setTitle(c.name);
      var wa = waHref(c.phone);
      var notes = el('textarea', { class: 'input', rows: 5, placeholder: 'Es. formula del colore, preferenze, allergie…' });
      notes.value = c.notes;
      var saveNotes = el('button', { type: 'button', class: 'btn btn--primary btn--block', text: 'Salva note', onclick: function () {
        saveNotes.disabled = true;
        api('PUT', '/customers/' + c.key + '/notes', { notes: notes.value }).then(function () { toast('Note salvate'); }).catch(fail).finally(function () { saveNotes.disabled = false; });
      } });
      var t = today();
      var next = c.bookings.filter(function (b) { return b.status === 'confirmed' && b.date >= t; }).reverse();
      var past = c.bookings.filter(function (b) { return !(b.status === 'confirmed' && b.date >= t); });
      var bookingRow = function (b) {
        return el('button', { type: 'button', class: 'row', onclick: function () { b.status === 'confirmed' ? openBooking(b) : null; } }, [
          el('div', { class: 'row__main' }, [
            el('strong', { text: b.serviceName }),
            el('span', { text: shortDate(b.date) + ' · ' + b.start + (b.status === 'cancelled' ? ' · annullato' : ' · ' + money(b.price)) }),
          ]),
        ]);
      };
      [
        backRow('Tutti i clienti', '#clienti'),
        el('div', { class: 'detail' }, [el('strong', { text: c.name }), el('span', { text: c.phone + (c.email ? ' · ' + c.email : '') })]),
        el('div', { class: 'btn-row' }, [
          el('a', { class: 'btn btn--primary', href: telHref(c.phone), text: 'Chiama' }),
          wa ? el('a', { class: 'btn', href: wa, target: '_blank', rel: 'noopener', text: 'WhatsApp' }) : null,
          el('button', { type: 'button', class: 'btn', text: 'Nuovo appuntamento', onclick: function () {
            openBookingForm(null, today());
            setTimeout(function () {
              var inputs = $('sheet-body').querySelectorAll('input');
              inputs[2].value = c.name; inputs[3].value = c.phone; inputs[4].value = c.email || '';
            }, 0);
          } }),
        ]),
        el('h3', { class: 'section-title', text: 'Note' }),
        el('div', { class: 'stack' }, [notes, saveNotes]),
        next.length ? el('h3', { class: 'section-title', text: 'Prossimi appuntamenti' }) : null,
        next.length ? el('div', { class: 'stack' }, next.map(bookingRow)) : null,
        el('h3', { class: 'section-title', text: 'Storico appuntamenti (' + past.length + ')' }),
        past.length ? el('div', { class: 'stack' }, past.map(bookingRow)) : el('p', { class: 'hint', text: 'Nessun appuntamento passato.' }),
        el('h3', { class: 'section-title', text: 'Prodotti' }),
        c.orders.length ? el('div', { class: 'stack' }, c.orders.map(function (o) {
          var d = String(o.createdAt).slice(0, 10);
          return el('div', { class: 'row' }, [el('div', { class: 'row__main' }, [
            el('strong', { text: o.items.map(function (i) { return (i.qty > 1 ? i.qty + ' × ' : '') + i.name; }).join(', ') }),
            el('span', { text: shortDate(d) + ' · ' + money(o.total) + ' · ' + ({ nuovo: 'da preparare', pronto: 'pronto', ritirato: 'ritirato', annullato: 'annullato' })[o.status] }),
          ])]);
        })) : el('p', { class: 'hint', text: 'Nessun prodotto richiesto.' }),
      ].forEach(function (n) { if (n) view.appendChild(n); });
    }).catch(function (err) { fail(err); window.location.hash = '#clienti'; });
  }

  /* ================================ NUMERI ================================ */

  function renderStats(month) {
    busy();
    setTitle('Numeri del mese');
    GET('/stats' + (month ? '?month=' + month : '')).then(function (s) {
      view.innerHTML = '';
      var label = function (m) { return new Date(m + '-15T12:00:00').toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }); };
      view.appendChild(el('div', { class: 'daybar' }, [
        el('a', { class: 'daybar__arrow', style: 'display:grid;place-items:center;text-decoration:none', href: '#numeri/' + s.prevMonth, 'aria-label': 'Mese prima', text: '‹' }),
        el('div', { class: 'daybar__label' }, el('strong', { text: label(s.month) })),
        el('a', { class: 'daybar__arrow', style: 'display:grid;place-items:center;text-decoration:none', href: '#numeri/' + s.nextMonth, 'aria-label': 'Mese dopo', text: '›' }),
      ]));
      var diff = function (now, before, isMoney) {
        if (!before && !now) return el('em', { class: 'same', text: 'come ' + label(s.prevMonth).split(' ')[0] });
        var d = now - before;
        if (!d) return el('em', { class: 'same', text: '= ' + label(s.prevMonth).split(' ')[0] });
        var txt = (d > 0 ? '▲ +' : '▼ ') + (isMoney ? money(d) : d) + ' rispetto a ' + label(s.prevMonth).split(' ')[0];
        return el('em', { class: d > 0 ? 'up' : 'down', text: txt });
      };
      var p = s.previous;
      view.appendChild(el('div', { class: 'tiles' }, [
        el('div', { class: 'tile tile--wide' }, [el('small', { text: 'Appuntamenti' }), el('strong', { text: s.appointments }), diff(s.appointments, p.appointments)]),
        el('div', { class: 'tile' }, [el('small', { text: 'Incasso servizi (stima)' }), el('strong', { text: money(s.revenue) }), diff(s.revenue, p.revenue, true)]),
        el('div', { class: 'tile' }, [el('small', { text: 'Clienti diversi' }), el('strong', { text: s.customers }), diff(s.customers, p.customers)]),
        el('div', { class: 'tile' }, [el('small', { text: 'Prenotati dal sito' }), el('strong', { text: s.online }), diff(s.online, p.online)]),
        el('div', { class: 'tile' }, [el('small', { text: 'Disdette' }), el('strong', { text: s.cancelled }), el('em', { class: 'same', text: p.cancelled + ' il mese prima' })]),
        el('div', { class: 'tile tile--wide' }, [el('small', { text: 'Prodotti richiesti dallo shop' }), el('strong', { text: s.orders + ' · ' + money(s.ordersTotal) }), diff(s.orders, p.orders)]),
      ]));
      var bars = function (title, list, empty) {
        view.appendChild(el('h3', { class: 'section-title', text: title }));
        if (!list.length) { view.appendChild(el('p', { class: 'hint', text: empty })); return; }
        var max = list[0].count;
        view.appendChild(el('div', { class: 'card bars' }, list.map(function (x) {
          return el('div', { class: 'bar' }, [el('div', null, [el('span', { text: x.name }), el('b', { text: x.count })]), el('i', { style: 'width:' + Math.max(4, Math.round(x.count / max * 100)) + '%' })]);
        })));
      };
      bars('Servizi più richiesti', s.topServices, 'Nessun appuntamento in questo mese.');
      bars('Prodotti più richiesti', s.topProducts, 'Nessun prodotto richiesto in questo mese.');
    }).catch(fail);
  }

  /* ============================= IMPOSTAZIONI ============================= */

  function renderSettings(page) {
    var pages = {
      notifiche: pageNotifications, orari: pageHours, chiusure: pageClosures, servizi: pageServices,
      promemoria: pageReminders, shop: pageShopSettings, negozi: pageShops, installa: pageInstall,
    };
    if (page && pages[page]) return pages[page]();
    setTitle('Impostazioni');
    view.innerHTML = '';
    var item = function (hash, icon, title, sub) {
      return el('a', { class: 'row', href: hash }, [el('span', { class: 'row__icon', text: icon }), el('div', { class: 'row__main' }, [el('strong', { text: title }), sub ? el('span', { text: sub }) : null]), el('span', { class: 'row__go', text: '›' })]);
    };
    var notifState = pushState();
    view.appendChild(el('h3', { class: 'section-title', text: 'Le più usate' }));
    view.appendChild(el('div', { class: 'stack' }, [
      item('#impostazioni/notifiche', '🔔', 'Notifiche su questo telefono', notifState),
      item('#impostazioni/chiusure', '🌴', 'Chiusure, ferie e orari bloccati', 'Giorni o ore in cui non si prenota'),
      item('#impostazioni/orari', '🕘', 'Orari di apertura', 'I giorni e le ore della settimana'),
      item('#impostazioni/servizi', '✂️', 'Servizi e prezzi', 'Nome, prezzo, durata e colore'),
      item('#impostazioni/promemoria', '✉️', 'Promemoria e recensioni', 'Email automatiche ai clienti'),
      item('#impostazioni/shop', '🛍️', 'Shop: email, marche e categorie', null),
      item('#impostazioni/installa', '📱', 'Metti l\'app sul telefono', 'Un\'icona nella schermata Home'),
    ]));
    view.appendChild(el('h3', { class: 'section-title', text: 'Altro' }));
    view.appendChild(el('div', { class: 'stack' }, [
      S.me.role === 'super' ? item('#impostazioni/negozi', '🏪', 'Tutti i negozi (gestore)', 'Negozio aperto: ' + S.business.name) : null,
      item('/admin/avanzate', '⚙️', 'Impostazioni avanzate', 'Dati del salone, sito, foto, recensioni, password…'),
      el('button', { type: 'button', class: 'row', onclick: function () {
        confirmBox('Uscire dall\'app? Per rientrare servirà la password.', 'Sì, esci', function () {
          return api('POST', '/logout').then(function () { window.location.href = '/admin/login'; });
        });
      } }, [el('span', { class: 'row__icon', text: '↩' }), el('div', { class: 'row__main' }, el('strong', { text: 'Esci' }))]),
    ].filter(Boolean)));
  }

  /* ---- Notifiche push ---- */
  var isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  function pushSupported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  function pushState() {
    if (!pushSupported()) return isIos && !isStandalone ? 'Prima metti l\'app sulla schermata Home' : 'Non disponibili su questo browser';
    if (Notification.permission === 'denied') return 'Bloccate nelle impostazioni del telefono';
    return Notification.permission === 'granted' ? 'Attive' : 'Spente: tocca per attivarle';
  }
  function b64ToBytes(b64) {
    var pad2 = '='.repeat((4 - (b64.length % 4)) % 4);
    var raw = atob((b64 + pad2).replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
    return out;
  }
  function registerSw() { return navigator.serviceWorker.register('/admin/sw.js', { scope: '/admin' }); }
  function enablePush() {
    return Notification.requestPermission().then(function (perm) {
      if (perm !== 'granted') throw new Error('Hai negato il permesso: puoi riattivarlo dalle impostazioni del telefono.');
      return Promise.all([registerSw().then(function () { return navigator.serviceWorker.ready; }), GET('/push')]);
    }).then(function (r) {
      var reg = r[0];
      return reg.pushManager.getSubscription().then(function (old) {
        return old || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(r[1].publicKey) });
      });
    }).then(function (sub) {
      return api('POST', '/push/subscribe', { subscription: sub.toJSON(), device: navigator.userAgent.slice(0, 120) });
    });
  }
  function pageNotifications() {
    setTitle('Notifiche');
    view.innerHTML = '';
    view.appendChild(backRow('Impostazioni', '#impostazioni'));
    var box = el('div', { class: 'stack' });
    view.appendChild(box);
    box.appendChild(el('div', { class: 'card' }, [
      el('p', { style: 'margin:0 0 8px', text: 'Con le notifiche attive, su questo telefono arriva un avviso quando:' }),
      el('ul', { style: 'margin:0;padding-left:20px' }, [el('li', { text: 'un cliente prenota dal sito' }), el('li', { text: 'un cliente disdice o sposta' }), el('li', { text: 'qualcuno chiede dei prodotti dallo shop' })]),
    ]));
    if (isIos && !isStandalone) {
      box.appendChild(el('div', { class: 'banner' }, [el('p', { text: 'Su iPhone le notifiche funzionano solo dall\'app sulla schermata Home. Prima installala, poi apri l\'app e torna qui.' })]));
      box.appendChild(el('a', { class: 'btn btn--primary btn--block', href: '#impostazioni/installa', text: 'Come metterla sulla schermata Home' }));
      return;
    }
    if (!pushSupported()) { box.appendChild(el('p', { class: 'hint', text: 'Questo browser non supporta le notifiche. Prova con Chrome o Safari aggiornati.' })); return; }
    var status = el('p', { class: 'confirm-text', style: 'margin:8px 4px', text: 'Stato: ' + pushState() });
    box.appendChild(status);
    var on = el('button', { type: 'button', class: 'btn btn--primary btn--block', text: Notification.permission === 'granted' ? 'Riattiva su questo telefono' : 'Attiva le notifiche' });
    on.addEventListener('click', function () {
      on.disabled = true;
      enablePush().then(function () { status.textContent = 'Stato: Attive'; toast('Notifiche attive!'); })
        .catch(fail).finally(function () { on.disabled = false; });
    });
    box.appendChild(on);
    box.appendChild(el('button', { type: 'button', class: 'btn btn--block', text: 'Manda una notifica di prova', onclick: function () {
      api('POST', '/push/test').then(function (r) { toast(r.sent ? 'Inviata: dovrebbe arrivare tra pochi secondi' : 'Nessun telefono con le notifiche attive', !r.sent); }).catch(fail);
    } }));
    if (S.me.features && !S.me.features.email) box.appendChild(el('p', { class: 'hint', text: 'Le email di riserva non partono: l\'invio email non è ancora configurato sul server.' }));
  }

  /* ---- Installa l'app ---- */
  var installPrompt = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installPrompt = e; });
  function pageInstall() {
    setTitle('App sul telefono');
    view.innerHTML = '';
    view.appendChild(backRow('Impostazioni', '#impostazioni'));
    if (isStandalone) { view.appendChild(el('div', { class: 'empty' }, [el('strong', { text: 'L\'app è già installata ✓' }), 'La trovi tra le icone del telefono.'])); return; }
    if (installPrompt) {
      view.appendChild(el('button', { type: 'button', class: 'btn btn--primary btn--block', text: 'Installa l\'app', onclick: function () { installPrompt.prompt(); } }));
      return;
    }
    var steps = isIos
      ? ['Apri questa pagina con Safari.', 'Tocca il pulsante Condividi (il quadrato con la freccia in su).', 'Scorri e tocca "Aggiungi alla schermata Home".', 'Tocca "Aggiungi". Da ora apri l\'agenda dall\'icona.']
      : ['Apri questa pagina con Chrome.', 'Tocca i tre puntini in alto a destra.', 'Tocca "Installa app" (o "Aggiungi a schermata Home").', 'Conferma. Da ora apri l\'agenda dall\'icona.'];
    view.appendChild(el('div', { class: 'card' }, el('ol', { style: 'margin:0;padding-left:22px;display:grid;gap:10px;font-size:1.08rem' }, steps.map(function (s) { return el('li', { text: s }); }))));
  }

  /* ---- Orari di apertura ---- */
  function pageHours() {
    setTitle('Orari di apertura');
    busy();
    loadSettings(true).then(function (s) {
      view.innerHTML = '';
      view.appendChild(backRow('Impostazioni', '#impostazioni'));
      view.appendChild(el('p', { class: 'hint', style: 'margin:0 4px 12px', text: 'Gli orari prenotabili online si aggiornano da soli. Per una chiusura di un giorno solo usa "Chiusure e ferie".' }));
      var hours = JSON.parse(JSON.stringify(s.openingHours));
      var list = el('div', { class: 'stack' });
      WEEK_ORDER.forEach(function (d) {
        var box = el('div', { class: 'hours-day' });
        var rows = el('div', { class: 'hours-day__rows' });
        function draw() {
          rows.innerHTML = '';
          (hours[d] || []).forEach(function (iv, i) {
            var a = el('input', { type: 'time', step: 900, value: iv.start });
            var b = el('input', { type: 'time', step: 900, value: iv.end });
            a.addEventListener('change', function () { iv.start = a.value; });
            b.addEventListener('change', function () { iv.end = b.value; });
            rows.appendChild(el('div', { class: 'hours-line' }, [a, el('span', { text: '–' }), b]));
            if (i === hours[d].length - 1 && hours[d].length > 1) rows.appendChild(el('button', { type: 'button', class: 'btn btn--small', text: 'Togli la pausa pranzo', onclick: function () { hours[d] = [{ start: hours[d][0].start, end: hours[d][hours[d].length - 1].end }]; draw(); } }));
          });
          if ((hours[d] || []).length === 1) rows.appendChild(el('button', { type: 'button', class: 'btn btn--small', text: '+ Aggiungi pausa pranzo', onclick: function () {
            var iv = hours[d][0];
            hours[d] = [{ start: iv.start, end: '13:00' }, { start: '14:30', end: iv.end }];
            draw();
          } }));
        }
        var sw = switchBtn((hours[d] || []).length > 0, 'Aperto', 'Chiuso', function (on) {
          hours[d] = on ? [{ start: '09:00', end: '19:00' }] : [];
          draw();
        });
        box.appendChild(el('div', { class: 'hours-day__head' }, [el('strong', { text: DAYS[d] }), sw]));
        box.appendChild(rows);
        draw();
        list.appendChild(box);
      });
      view.appendChild(list);
      var save = el('button', { type: 'button', class: 'btn btn--primary btn--block', style: 'margin-top:16px', text: 'Salva gli orari' });
      save.addEventListener('click', function () {
        save.disabled = true;
        api('PUT', '/settings', { openingHours: hours }).then(function (r) { S.settings = r; toast('Orari salvati'); }).catch(fail).finally(function () { save.disabled = false; });
      });
      view.appendChild(save);
    }).catch(fail);
  }

  /* ---- Chiusure e ferie ---- */
  function pageClosures() {
    setTitle('Chiusure e ferie');
    busy();
    var from = today();
    GET('/blocks?from=' + from + '&to=' + addDays(from, 365)).then(function (blocks) {
      view.innerHTML = '';
      view.appendChild(backRow('Impostazioni', '#impostazioni'));
      view.appendChild(el('button', { type: 'button', class: 'btn btn--primary btn--block', text: '+ Aggiungi una chiusura', onclick: openClosureForm }));
      view.appendChild(el('h3', { class: 'section-title', text: 'In programma' }));
      if (!blocks.length) { view.appendChild(el('div', { class: 'empty', text: 'Nessuna chiusura in programma.' })); return; }
      // Giorni interi consecutivi con lo stesso motivo = un solo periodo (es. ferie)
      var groups = [];
      blocks.forEach(function (b) {
        var last = groups[groups.length - 1];
        if (last && b.allDay && last.allDay && last.reason === b.reason && addDays(last.to, 1) === b.date) { last.to = b.date; last.items.push(b); return; }
        groups.push({ allDay: b.allDay, reason: b.reason, from: b.date, to: b.date, start: b.start, end: b.end, items: [b] });
      });
      view.appendChild(el('div', { class: 'stack' }, groups.map(function (g) {
        var when = g.from === g.to ? longDate(g.from) : 'dal ' + shortDate(g.from) + ' al ' + shortDate(g.to);
        return el('div', { class: 'row' }, [
          el('div', { class: 'row__main' }, [el('strong', { text: g.reason || (g.allDay ? 'Chiuso' : 'Orario bloccato') }), el('span', { text: when + (g.allDay ? '' : ', ' + g.start + ' – ' + g.end) })]),
          el('button', { type: 'button', class: 'btn btn--small btn--danger', text: 'Togli', onclick: function () {
            confirmBox('Togliere questa chiusura (' + when + ')? I clienti potranno di nuovo prenotare.', 'Sì, togli', function () {
              return Promise.all(g.items.map(function (b) { return api('DELETE', '/blocks/' + b.id); })).then(function () { toast('Chiusura tolta'); pageClosures(); });
            });
          } }),
        ]);
      })));
    }).catch(fail);
  }
  function openClosureForm() {
    var kind = 'giorno';
    var from = input({ type: 'date', value: today() });
    var to = input({ type: 'date', value: today() });
    var start = input({ type: 'time', step: 900, value: '13:00' });
    var end = input({ type: 'time', step: 900, value: '15:00' });
    var reason = input({ placeholder: 'es. Ferie, Corso di aggiornamento', maxlength: 120 });
    var toField = field('Fino al giorno (compreso)', to);
    var hoursBox = el('div', { class: 'two' }, [field('Dalle', start), field('Alle', end)]);
    var fromLabel = el('span', { text: 'Giorno' });
    function sync() {
      toField.hidden = kind !== 'ferie';
      hoursBox.hidden = kind !== 'ore';
      fromLabel.textContent = kind === 'ferie' ? 'Dal giorno' : 'Giorno';
    }
    var save = el('button', { type: 'button', class: 'btn btn--primary btn--block', text: 'Salva chiusura' });
    save.addEventListener('click', function () {
      var body = { fromDate: from.value, toDate: kind === 'ferie' ? to.value : from.value, allDay: kind !== 'ore', start: start.value, end: end.value, reason: reason.value };
      save.disabled = true;
      api('POST', '/blocks', body).then(function (r) {
        closeSheet();
        if (r.conflicts && r.conflicts.length) {
          openSheet('Attenzione', [
            el('p', { class: 'confirm-text', text: 'Chiusura salvata, ma in quel periodo ci sono già ' + r.conflicts.length + ' appuntamenti. Avvisa i clienti o annullali dall\'agenda:' }),
            el('div', { class: 'stack' }, r.conflicts.map(function (b) { return el('button', { type: 'button', class: 'row', onclick: function () { openBooking(b); } }, el('div', { class: 'row__main' }, [el('strong', { text: b.customer.name }), el('span', { text: shortDate(b.date) + ' ' + b.start + ' · ' + b.customer.phone })])); })),
          ]);
        } else toast('Chiusura salvata');
        if (window.location.hash === '#impostazioni/chiusure') pageClosures();
      }).catch(function (err) { save.disabled = false; fail(err); });
    });
    var fromField = el('label', { class: 'field' }, [fromLabel, from]);
    openSheet('Nuova chiusura', [
      el('div', { style: 'margin-bottom:16px' }, seg([{ value: 'giorno', label: 'Un giorno' }, { value: 'ferie', label: 'Più giorni' }, { value: 'ore', label: 'Alcune ore' }], kind, function (v) { kind = v; sync(); })),
      fromField, toField, hoursBox,
      field('Motivo (facoltativo)', reason, 'Lo vedi solo tu.'),
      save,
    ]);
    sync();
  }

  /* ---- Servizi ---- */
  function pageServices() {
    setTitle('Servizi e prezzi');
    busy();
    Promise.all([loadServices(true), loadSettings()]).then(function (r) {
      view.innerHTML = '';
      view.appendChild(backRow('Impostazioni', '#impostazioni'));
      var colorMode = switchRow('Orari a colori sul sito', 'I clienti vedono in grigio gli orari già occupati e colorati quelli liberi', Boolean(r[1].showBusySlots), function (on) {
        api('PUT', '/settings', { showBusySlots: on }).then(function (s) { S.settings = s; toast(on ? 'Calendario a colori attivo' : 'Calendario a colori spento'); }).catch(fail);
      });
      view.appendChild(colorMode.row);
      var durMode = switchRow('Mostra la durata ai clienti', 'Nel modulo di prenotazione, nella pagina dell\'appuntamento e nelle email', r[1].showDuration !== false, function (on) {
        api('PUT', '/settings', { showDuration: on }).then(function (s) { S.settings = s; toast(on ? 'La durata ora è visibile ai clienti' : 'Durata nascosta ai clienti'); }).catch(fail);
      });
      durMode.row.style.marginTop = '12px';
      view.appendChild(durMode.row);
      view.appendChild(el('h3', { class: 'section-title', text: 'Servizi' }));
      var list = el('div', { class: 'stack' });
      r[0].forEach(function (s) {
        list.appendChild(el('button', { type: 'button', class: 'row', onclick: function () { openServiceForm(s); } }, [
          el('span', { class: 'row__icon', style: 'background:' + (s.color || '#efe9e2') }),
          el('div', { class: 'row__main' }, [el('strong', { text: s.name }), el('span', { text: money(s.price) + ' · ' + s.durationMinutes + ' min' + (s.active ? '' : ' · non prenotabile online') })]),
          el('span', { class: 'row__go', text: '›' }),
        ]));
      });
      view.appendChild(list);
      view.appendChild(el('button', { type: 'button', class: 'btn btn--primary btn--block', style: 'margin-top:16px', text: '+ Aggiungi servizio', onclick: function () { openServiceForm(null); } }));
      view.appendChild(el('p', { class: 'hint', text: 'Ogni appuntamento occupa l\'agenda per tutta la durata del servizio.' }));
    }).catch(fail);
  }
  function openServiceForm(s) {
    var name = input({ value: s ? s.name : '', maxlength: 80 });
    var cats = [];
    (S.services || []).forEach(function (x) { if (x.category && cats.indexOf(x.category) < 0) cats.push(x.category); });
    var cat = optionList(cats, s ? s.category : '', 'Nessuna');
    var price = input({ inputmode: 'decimal', value: s ? String(s.price).replace('.', ',') : '' });
    var dur = el('select', { class: 'input' });
    for (var m = 15; m <= 300; m += 15) dur.appendChild(el('option', { value: m, text: m < 60 ? m + ' minuti' : Math.floor(m / 60) + (m % 60 ? ' h ' + (m % 60) + ' min' : (m === 60 ? ' ora' : ' ore')) }));
    dur.value = String(s ? s.durationMinutes : 30);
    if (!dur.value) { dur.appendChild(el('option', { value: s.durationMinutes, text: s.durationMinutes + ' minuti' })); dur.value = String(s.durationMinutes); }
    var color = s ? s.color : '';
    var sw = el('div', { class: 'swatches' });
    [''].concat(COLORS).forEach(function (c) {
      sw.appendChild(el('button', { type: 'button', class: 'swatch', style: '--c:' + (c || '#fff'), 'aria-label': c ? 'Colore' : 'Nessun colore', 'aria-pressed': c === color ? 'true' : 'false', text: c ? '' : '∅', onclick: function (e) {
        color = c;
        Array.prototype.forEach.call(sw.children, function (x) { x.setAttribute('aria-pressed', x === e.currentTarget ? 'true' : 'false'); });
      } }));
    });
    var active = switchRow('Prenotabile online', 'Se spento, lo puoi segnare solo tu dall\'agenda', s ? s.active : true);
    var save = el('button', { type: 'button', class: 'btn btn--primary btn--block', text: s ? 'Salva' : 'Aggiungi servizio' });
    save.addEventListener('click', function () {
      var body = { name: name.value, category: cat.value === '__nuova' ? '' : cat.value, price: String(price.value).replace(',', '.'), durationMinutes: Number(dur.value), color: color, active: active.sw.getAttribute('aria-checked') === 'true' };
      if (!body.name.trim()) return toast('Scrivi il nome del servizio', true);
      save.disabled = true;
      (s ? api('PUT', '/services/' + s.id, body) : api('POST', '/services', body))
        .then(function () { closeSheet(); toast('Servizio salvato'); pageServices(); })
        .catch(function (err) { save.disabled = false; fail(err); });
    });
    openSheet(s ? 'Modifica servizio' : 'Nuovo servizio', [
      field('Nome', name),
      el('div', { class: 'two' }, [field('Prezzo (€)', price), field('Durata', dur)]),
      field('Categoria', cat),
      el('div', { class: 'field' }, [el('span', { text: 'Colore nell\'agenda' }), sw]),
      el('div', { style: 'margin-bottom:16px' }, active.row),
      save,
      s ? el('button', { type: 'button', class: 'btn btn--danger btn--block', style: 'margin-top:12px', text: 'Elimina servizio', onclick: function () {
        confirmBox('Eliminare "' + s.name + '"? Gli appuntamenti già presi restano.', 'Sì, elimina', function () {
          return api('DELETE', '/services/' + s.id).then(function () { toast('Servizio eliminato'); pageServices(); });
        });
      } }) : null,
    ]);
  }

  /* ---- Promemoria e recensioni ---- */
  function pageReminders() {
    setTitle('Promemoria e recensioni');
    busy();
    Promise.all([loadSettings(true), GET('/business')]).then(function (r) {
      var s = r[0];
      var b = r[1];
      view.innerHTML = '';
      view.appendChild(backRow('Impostazioni', '#impostazioni'));
      if (S.me.features && !S.me.features.email) view.appendChild(el('div', { class: 'banner' }, el('p', { text: 'Attenzione: l\'invio delle email non è ancora configurato sul server, quindi per ora non parte nulla.' })));
      var times = el('select', { class: 'input' });
      for (var m = 8 * 60; m <= 21 * 60; m += 30) times.appendChild(el('option', { value: fromMin(m), text: 'alle ' + fromMin(m) }));
      times.value = s.reminderAt || '18:00';
      var rem = switchRow('Promemoria il giorno prima', 'Email con giorno, ora, servizio e il link per spostare o disdire', s.reminderHours > 0);
      var delay = el('select', { class: 'input' });
      [[60, '1 ora dopo'], [120, '2 ore dopo'], [180, '3 ore dopo'], [240, '4 ore dopo'], [360, '6 ore dopo']].forEach(function (o) { delay.appendChild(el('option', { value: o[0], text: o[1] })); });
      delay.value = String(s.reviewDelayMinutes > 0 ? s.reviewDelayMinutes : 180);
      if (!delay.value) delay.value = '180';
      var rev = switchRow('Chiedi una recensione', 'Email "Com\'è andata?" con il link a Google', s.reviewDelayMinutes > 0);
      var link = input({ type: 'url', inputmode: 'url', value: (b.reviews && b.reviews.writeUrl) || '', placeholder: 'https://g.page/r/…/review' });
      var save = el('button', { type: 'button', class: 'btn btn--primary btn--block', text: 'Salva' });
      save.addEventListener('click', function () {
        var remOn = rem.sw.getAttribute('aria-checked') === 'true';
        var revOn = rev.sw.getAttribute('aria-checked') === 'true';
        if (revOn && !link.value.trim()) return toast('Incolla il link per le recensioni Google', true);
        save.disabled = true;
        Promise.all([
          api('PUT', '/settings', { reminderHours: remOn ? 24 : 0, reminderAt: times.value, reviewDelayMinutes: revOn ? Number(delay.value) : 0 }),
          api('PUT', '/business', { reviews: { writeUrl: link.value.trim() } }),
        ]).then(function (res) { S.settings = res[0]; toast('Salvato'); }).catch(fail).finally(function () { save.disabled = false; });
      });
      [
        el('h3', { class: 'section-title', text: 'Promemoria' }),
        rem.row,
        field('Quando mandarlo', times, 'Il giorno prima dell\'appuntamento. Solo ai clienti che hanno lasciato l\'email.'),
        el('h3', { class: 'section-title', text: 'Recensioni Google' }),
        rev.row,
        field('Dopo quanto tempo', delay, 'Calcolato dalla fine dell\'appuntamento.'),
        field('Link per lasciare una recensione', link, 'Su Google Maps apri la scheda del salone → "Chiedi recensioni" → copia il link.'),
        save,
      ].forEach(function (n) { view.appendChild(n); });
    }).catch(fail);
  }

  /* ---- Shop: email, marche, categorie ---- */
  function pageShopSettings() {
    setTitle('Impostazioni shop');
    busy();
    GET('/business').then(function (b) {
      S.business = b;
      var shop = b.shop;
      view.innerHTML = '';
      view.appendChild(backRow('Shop', '#shop/prodotti'));
      var orderEmail = input({ type: 'email', inputmode: 'email', value: shop.orderEmail, placeholder: b.notifyEmail || 'la-tua@email.it' });
      var notifyEmail = input({ type: 'email', inputmode: 'email', value: b.notifyEmail || '', placeholder: 'la-tua@email.it' });
      var label = input({ value: shop.recommendedLabel, maxlength: 40 });
      var lists = { brands: shop.brands.slice(), categories: shop.categories.slice() };
      function editor(key, title, placeholder) {
        var box = el('div', { class: 'stack' });
        var add = input({ placeholder: placeholder });
        function draw() {
          box.innerHTML = '';
          lists[key].forEach(function (v, i) {
            box.appendChild(el('div', { class: 'row' }, [el('div', { class: 'row__main' }, el('strong', { text: v })), el('button', { type: 'button', class: 'btn btn--small btn--danger', text: 'Togli', onclick: function () {
              confirmBox('Togliere "' + v + '" dall\'elenco? I prodotti restano.', 'Sì, togli', function () { lists[key].splice(i, 1); draw(); });
            } })]));
          });
          box.appendChild(el('div', { class: 'two' }, [add, el('button', { type: 'button', class: 'btn', text: '+ Aggiungi', onclick: function () {
            var v = add.value.trim();
            if (v && lists[key].indexOf(v) < 0) { lists[key].push(v); add.value = ''; draw(); }
          } })]));
        }
        draw();
        return [el('h3', { class: 'section-title', text: title }), box];
      }
      var save = el('button', { type: 'button', class: 'btn btn--primary btn--block', style: 'margin-top:20px', text: 'Salva' });
      save.addEventListener('click', function () {
        save.disabled = true;
        api('PUT', '/business', { notifyEmail: notifyEmail.value.trim(), shop: { orderEmail: orderEmail.value.trim(), recommendedLabel: label.value, brands: lists.brands, categories: lists.categories } })
          .then(function (nb) { S.business = nb; toast('Salvato'); }).catch(fail).finally(function () { save.disabled = false; });
      });
      [
        el('h3', { class: 'section-title', text: 'Email' }),
        field('Email per le richieste di prodotti', orderEmail, 'Riceve nome, telefono e prodotti di ogni richiesta (oltre alla notifica sul telefono). Vuota = la stessa delle prenotazioni.'),
        field('Email per le prenotazioni', notifyEmail, 'Riceve un avviso per ogni prenotazione e disdetta dal sito.'),
        field('Etichetta dei prodotti consigliati', label, 'Es. "Consigliato da Ida".'),
      ].concat(editor('brands', 'Marche', 'Nuova marca')).concat(editor('categories', 'Categorie', 'Nuova categoria')).concat([save])
        .forEach(function (n) { view.appendChild(n); });
    }).catch(fail);
  }

  /* ---- Negozi (solo gestore della piattaforma) ---- */
  function pageShops() {
    if (S.me.role !== 'super') { window.location.hash = '#impostazioni'; return; }
    setTitle('Tutti i negozi');
    busy();
    GET('/platform/shops').then(function (shops) {
      view.innerHTML = '';
      view.appendChild(backRow('Impostazioni', '#impostazioni'));
      view.appendChild(el('div', { class: 'stack' }, shops.map(function (s) {
        return el('button', { type: 'button', class: 'row', onclick: function () {
          api('POST', '/platform/shops/' + encodeURIComponent(s.slug) + '/enter').then(function () { window.location.hash = '#agenda'; window.location.reload(); }).catch(fail);
        } }, [
          el('div', { class: 'row__main' }, [el('strong', { text: s.name + (s.slug === S.business.slug ? ' (aperto)' : '') }), el('span', { text: s.upcoming + ' prenotazioni in arrivo' + (s.active ? '' : ' · disattivato') })]),
          el('span', { class: 'row__go', text: '›' }),
        ]);
      })));
      view.appendChild(el('a', { class: 'btn btn--block', style: 'margin-top:16px', href: '/admin/avanzate', text: 'Crea o gestisci negozi (pannello completo)' }));
    }).catch(fail);
  }

  /* ================================ ROUTER ================================ */

  function route() {
    var parts = (window.location.hash.replace(/^#/, '') || 'agenda').split('/');
    var tab = parts[0];
    Array.prototype.forEach.call(document.querySelectorAll('.tabs a'), function (a) {
      if (a.getAttribute('data-tab') === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    closeSheet();
    window.scrollTo(0, 0);
    if (tab === 'shop') return renderShop(parts[1]);
    if (tab === 'clienti') return renderCustomers(parts[1]);
    if (tab === 'numeri') return renderStats(parts[1]);
    if (tab === 'impostazioni') return renderSettings(parts[1]);
    var d = /^\d{4}-\d{2}-\d{2}$/.test(parts[1] || '') ? parts[1] : null;
    return renderAgenda(d);
  }

  function applyShop(b) {
    var root = document.documentElement.style;
    if (b.primaryColor) root.setProperty('--ink', b.primaryColor);
    if (b.accentColor) root.setProperty('--accent', b.accentColor);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && b.primaryColor) meta.setAttribute('content', b.primaryColor);
    $('top-shop').textContent = b.name;
    var icon = b.appIcon || b.logo;
    if (icon) { $('top-logo').src = icon; $('app-touch-icon').href = icon; $('app-favicon').href = icon; }
    if (b.website) { $('top-site').href = b.website; $('top-site').hidden = false; }
    document.querySelector('meta[name="apple-mobile-web-app-title"]').setAttribute('content', b.name.slice(0, 14));
    try { localStorage.setItem('bt-shop', b.slug); } catch (e) { /* storage non disponibile */ }
  }

  function refreshQuietly() {
    if (document.hidden || !$('sheet').hidden) return;
    var tab = (window.location.hash.replace(/^#/, '') || 'agenda').split('/')[0];
    GET('/orders?status=aperti').then(updateBadge).catch(function () {});
    if (tab === 'agenda') route();
  }

  function start() {
    GET('/me').then(function (me) {
      S.me = me;
      S.business = me.business;
      applyShop(me.business);
      window.addEventListener('hashchange', route);
      route();
      GET('/orders?status=aperti').then(updateBadge).catch(function () {});
      // Aggiorna da sola l'agenda: nuove prenotazioni senza dover ricaricare
      setInterval(refreshQuietly, 60 * 1000);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) refreshQuietly(); });
      if ('serviceWorker' in navigator) {
        registerSw().catch(function () {});
        navigator.serviceWorker.addEventListener('message', function (e) {
          if (e.data && e.data.type === 'open') {
            var u = new URL(e.data.url, window.location.origin);
            if (u.hash) window.location.hash = u.hash; else route();
          }
        });
      }
    }).catch(fail);
  }

  start();
})();
