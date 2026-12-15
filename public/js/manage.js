/**
 * Pagina /disdici/<codice>: il cliente vede il suo appuntamento e può disdirlo.
 */
(function () {
  'use strict';

  var token = (window.location.pathname.match(/^\/disdici\/([a-f0-9]{32})\/?$/) || [])[1] || '';
  var $ = function (id) { return document.getElementById(id); };
  var data = null;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function api(path, method, payload) {
    var url = path.charAt(0) === '/' && path.indexOf('/api/') === 0 ? path : '/api/manage/' + token + path;
    return fetch(url, {
      method: method || 'GET',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: method === 'POST' ? JSON.stringify(payload || {}) : undefined,
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) throw new Error((body.error && body.error.message) || 'Errore di rete, riprova.');
        return body;
      });
    });
  }

  function longDate(d, locale) {
    return new Date(d + 'T12:00:00').toLocaleDateString(locale || 'it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  function price(v, b) {
    return new Intl.NumberFormat(b.locale || 'it-IT', { style: 'currency', currency: b.currency || 'EUR', minimumFractionDigits: v % 1 ? 2 : 0 }).format(v);
  }

  function noticeText(min) {
    if (min % 1440 === 0) return min / 1440 === 1 ? 'il giorno prima' : min / 1440 + ' giorni prima';
    if (min % 60 === 0) return min / 60 === 1 ? "un'ora prima" : min / 60 + ' ore prima';
    return min + ' minuti prima';
  }

  function render() {
    var b = data.business;
    document.title = 'Il tuo appuntamento · ' + b.name;
    $('mg-business').textContent = b.name;
    if (b.logo) $('mg-logo').src = b.logo; else $('mg-logo').hidden = true;
    var root = document.documentElement.style;
    if (b.primaryColor) root.setProperty('--ink', b.primaryColor);
    if (b.accentColor) root.setProperty('--accent', b.accentColor);

    var cancelled = data.status === 'cancelled';
    $('mg-label').textContent = cancelled ? 'Appuntamento disdetto' : data.past ? 'Appuntamento passato' : 'Appuntamento confermato';

    var box = $('mg-summary');
    box.innerHTML = '';
    var head = el('div', 'bk-summary-head');
    if (data.showDuration !== false) head.appendChild(el('small', null, data.durationMinutes + ' minuti'));
    head.appendChild(el('strong', null, data.serviceName));
    box.appendChild(head);
    var dl = el('dl');
    [['Quando', longDate(data.date, b.locale)], ['Orario', data.showDuration !== false ? data.start + ' – ' + data.end : data.start], ['Con', data.staffName], ['Nome', data.customerName], ['Dove', b.address]]
      .forEach(function (r) {
        if (!r[1]) return;
        var row = el('div');
        row.appendChild(el('dt', null, r[0]));
        row.appendChild(el('dd', null, r[1]));
        dl.appendChild(row);
      });
    var total = el('div', 'total');
    total.appendChild(el('dt', null, 'Totale in negozio'));
    total.appendChild(el('dd', null, price(data.price, b)));
    dl.appendChild(total);
    box.appendChild(dl);
    box.classList.toggle('mg-cancelled', cancelled);
    box.hidden = false;

    var status = $('mg-status');
    if (cancelled) {
      status.textContent = data.cancelledBy === 'customer'
        ? 'Hai disdetto questo appuntamento. Grazie per aver liberato il posto.'
        : 'Il negozio ha annullato questo appuntamento.';
    } else if (data.past) {
      status.textContent = 'Questo appuntamento è già passato.';
    } else if (!data.canCancel) {
      status.textContent = 'Si può disdire online fino a ' + noticeText(data.cancelNoticeMinutes) + ". Ormai è tardi: se non puoi venire chiama il negozio.";
    } else {
      status.textContent = 'Non puoi più venire a quest\'ora? Puoi spostare o disdire l\'appuntamento qui, fino a ' + noticeText(data.cancelNoticeMinutes) + '.';
    }
    status.hidden = false;

    $('mg-cancel').hidden = cancelled || !data.canCancel;
    $('mg-move').hidden = cancelled || !data.canMove;
    $('mg-move-box').hidden = true;
    var tel = (b.phone || '').replace(/[^+\d]/g, '');
    $('mg-call').hidden = !tel || cancelled || data.past;
    $('mg-call').href = 'tel:' + tel;
    $('mg-call').textContent = 'Chiama ' + b.phone;
    $('mg-book').href = '/s/' + encodeURIComponent(b.slug);
    $('mg-actions').hidden = false;
  }

  function fail(err) {
    $('mg-label').textContent = 'Link non valido';
    $('mg-error').textContent = err.message === 'Prenotazione non trovata'
      ? 'Non troviamo questa prenotazione: il link potrebbe essere incompleto o scaduto.'
      : err.message;
    $('mg-error').hidden = false;
  }

  $('mg-cancel').addEventListener('click', function () {
    if (!window.confirm('Vuoi davvero disdire questo appuntamento?')) return;
    var btn = $('mg-cancel');
    btn.disabled = true;
    $('mg-error').hidden = true;
    api('/cancel', 'POST')
      .then(function (res) { data = res; render(); })
      .catch(function (err) { $('mg-error').textContent = err.message; $('mg-error').hidden = false; })
      .finally(function () { btn.disabled = false; });
  });

  /* ----------------------------- Sposta ------------------------------ */

  var move = { date: null, time: null };

  function query(extra) {
    var q = '?shop=' + encodeURIComponent(data.business.slug) + '&serviceId=' + encodeURIComponent(data.serviceId);
    if (data.staffId) q += '&staffId=' + encodeURIComponent(data.staffId);
    return q + (extra || '');
  }

  function openMove() {
    move = { date: null, time: null };
    $('mg-move').hidden = true;
    $('mg-move-box').hidden = false;
    $('mg-times').innerHTML = '';
    $('mg-times-title').hidden = true;
    $('mg-move-ok').hidden = true;
    var days = $('mg-days');
    days.innerHTML = '';
    days.appendChild(el('span', 'bk-spinner'));
    api('/api/availability/days' + query())
      .then(function (res) {
        days.innerHTML = '';
        var list = res.days.filter(function (d) { return d.available > 0; }).slice(0, 21);
        if (!list.length) { days.appendChild(el('p', 'mg-status', 'Non ci sono orari liberi nei prossimi giorni: chiama il negozio.')); return; }
        list.forEach(function (d) {
          var dt = new Date(d.date + 'T12:00:00');
          var b = el('button', 'bk-day');
          b.type = 'button';
          b.appendChild(el('small', null, dt.toLocaleDateString('it-IT', { weekday: 'short' })));
          b.appendChild(el('b', null, String(dt.getDate())));
          b.appendChild(el('em', null, dt.toLocaleDateString('it-IT', { month: 'short' })));
          b.addEventListener('click', function () { pickDay(d.date, b); });
          days.appendChild(b);
        });
      })
      .catch(function (err) { days.innerHTML = ''; $('mg-error').textContent = err.message; $('mg-error').hidden = false; });
  }

  function pickDay(date, btn) {
    move.date = date; move.time = null;
    Array.prototype.forEach.call($('mg-days').children, function (c) { c.classList.toggle('selected', c === btn); c.style.borderColor = c === btn ? 'var(--ink)' : ''; });
    var box = $('mg-times');
    box.innerHTML = '';
    $('mg-times-title').hidden = false;
    $('mg-move-ok').hidden = false;
    $('mg-move-ok').disabled = true;
    api('/api/availability' + query('&date=' + date)).then(function (res) {
      res.slots.forEach(function (t) {
        var b = el('button', 'bk-slot', t);
        b.type = 'button';
        b.addEventListener('click', function () {
          move.time = t;
          Array.prototype.forEach.call(box.children, function (c) { c.classList.toggle('selected', c === b); });
          $('mg-move-ok').disabled = false;
          $('mg-move-ok').textContent = 'Sposta a ' + longDate(date) + ' alle ' + t;
        });
        box.appendChild(b);
      });
      $('mg-times-title').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  $('mg-move').addEventListener('click', openMove);
  $('mg-move-no').addEventListener('click', function () { render(); });
  $('mg-move-ok').addEventListener('click', function () {
    if (!move.date || !move.time) return;
    var btn = $('mg-move-ok');
    btn.disabled = true;
    $('mg-error').hidden = true;
    api('/move', 'POST', { date: move.date, time: move.time })
      .then(function (res) {
        data = res; render();
        var ok = el('p', 'mg-moved', 'Fatto! Il tuo appuntamento è stato spostato.');
        $('mg-summary').parentNode.insertBefore(ok, $('mg-summary'));
        window.scrollTo({ top: 0, behavior: 'smooth' });
      })
      .catch(function (err) { $('mg-error').textContent = err.message; $('mg-error').hidden = false; btn.disabled = false; });
  });

  if (!token) { $('mg-loading').hidden = true; fail(new Error('Prenotazione non trovata')); return; }
  api('')
    .then(function (res) { data = res; render(); })
    .catch(fail)
    .finally(function () { $('mg-loading').hidden = true; });
})();
