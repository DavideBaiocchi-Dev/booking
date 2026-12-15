/** Pagina di login: accesso, password dimenticata, nuova password dal link. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var resetToken = (window.location.pathname.match(/^\/admin\/reset\/([a-f0-9]{48})\/?$/) || [])[1];

  function post(url, body) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new Error(data.error ? data.error.message : 'Operazione non riuscita');
        return data;
      });
    });
  }

  /**
   * Logo e colori del negozio: dal link (/admin/login?shop=codice) oppure
   * dall'ultimo negozio che ha usato il pannello su questo telefono.
   */
  function applyShopBrand() {
    var slug = new URLSearchParams(window.location.search).get('shop');
    try { slug = slug || localStorage.getItem('bt-shop'); } catch (e) { /* storage non disponibile */ }
    if (!slug || !/^[a-z0-9-]{3,40}$/.test(slug)) return;
    // L'app installata da questa pagina ha nome e icona del negozio
    var manifest = document.getElementById('app-manifest');
    if (manifest) manifest.href = '/admin/manifest.webmanifest?shop=' + encodeURIComponent(slug);
    fetch('/api/business?shop=' + encodeURIComponent(slug), { headers: { Accept: 'application/json' } })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (b) {
        if (!b) return;
        var root = document.documentElement.style;
        if (b.primaryColor) root.setProperty('--topbar', b.primaryColor);
        if (b.accentColor) root.setProperty('--brand-accent', b.accentColor);
        document.body.classList.add('branded');
        document.title = 'Accesso · ' + b.name;
        Array.prototype.forEach.call(document.querySelectorAll('.login-logo'), function (img) { if (b.logo) img.src = b.logo; });
        Array.prototype.forEach.call(document.querySelectorAll('.login-shop'), function (el) { el.textContent = b.name; el.hidden = false; });
      })
      .catch(function () { /* resta l'aspetto standard */ });
  }
  applyShopBrand();

  function show(id) {
    ['login-form', 'forgot-form', 'reset-form'].forEach(function (f) { $(f).hidden = f !== id; });
    var first = $(id).querySelector('input');
    if (first) first.focus();
  }

  /** Gestione comune: disabilita il pulsante durante l'invio, mostra l'errore. */
  function handle(form, errorId, run) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = form.querySelector('button[type=submit]');
      btn.disabled = true;
      $(errorId).hidden = true;
      Promise.resolve()
        .then(run)
        .catch(function (err) {
          $(errorId).textContent = err.message;
          $(errorId).hidden = false;
        })
        .finally(function () { btn.disabled = false; });
    });
  }

  document.querySelectorAll('[data-show]').forEach(function (b) {
    b.addEventListener('click', function () { show(b.getAttribute('data-show')); });
  });

  var login = $('login-form');
  handle(login, 'login-error', function () {
    return post('/admin/api/login', { username: login.username.value, password: login.password.value })
      .then(function () { window.location.href = '/admin'; });
  });

  var forgot = $('forgot-form');
  handle(forgot, 'forgot-error', function () {
    return post('/admin/api/password/forgot', { username: forgot.username.value }).then(function () {
      $('forgot-done').hidden = false;
    });
  });

  var reset = $('reset-form');
  handle(reset, 'reset-error', function () {
    if (reset.password.value.length < 8) throw new Error('La password deve avere almeno 8 caratteri');
    if (reset.password.value !== reset.repeat.value) throw new Error('Le due password non coincidono');
    return post('/admin/api/password/reset', { token: resetToken, password: reset.password.value }).then(function () {
      window.history.replaceState(null, '', '/admin/login');
      show('login-form');
      $('login-notice').hidden = false;
    });
  });

  if (resetToken) show('reset-form');
})();
