/* FixThatCopy.com site script, 2026-12-08.
   Two jobs on every page:
   1. Carry the visitor's arrival labels (utm_*, ref, from) to every internal link and into every form, so each
      free score request records where the visitor came from (the form sends it as the hidden field "source").
   2. The cookie notice. Facebook (Meta Pixel) and Google Ads tracking load only when allowed:
      visitors whose clock is set to a European time zone are asked first and nothing loads until they say yes;
      everyone else sees no notice unless they open it from the footer (changed 2026-12-22, Emile: the box covered a
      third of an iPhone screen on arrival from the ads), and tracking loads unless they say no. The answer is kept in this browser as
      ftc-cookie-choice ("yes" or "no"). The "Cookie choices" link in every footer reopens the notice.
   Never sent to Facebook or Google: anything typed into a form, pasted words, links, or email addresses.
   Test switch for the owner: add ?ftc-region=eu or ?ftc-region=world to any page address. */
(function () {
  'use strict';

  var FB_ID = '2380496809454728';      // Facebook dataset "FXTCPY - Dataset"
  var AW_ID = 'AW-18624202909';        // Google Ads tag (gtag.js), not the GTM container
  var KEY = 'ftc-cookie-choice';
  var WORDS = {
    world: { line: 'We use Facebook and Google codes to count visits from our ads and to show our ads again to people who visited before. They are on by default. Click "No thanks" to turn them off. The site works either way.',
             yes: "Got it, that's fine", no: 'No thanks' },
    eu:    { line: 'Facebook and Google codes count visits from our ads and show our ads to past visitors. May we use them?',
             yes: "Yes, that's fine", no: 'No thanks' },
    policy: 'Cookie Policy'
  };
  // Google's own region list for "ask first": the EEA, the UK and Switzerland.
  var EEA = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT',
             'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'GB', 'CH'];
  var CARRY = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref', 'from'];
  var PRIVATE = ['e', 'email'];        // never left in the address bar, so no tracker ever sees them

  var here;
  try { here = new URL(location.href); } catch (err) { return; }

  /* ---------- 1. Arrival labels ---------- */

  var carried = {};
  CARRY.forEach(function (k) {
    var v = here.searchParams.get(k);
    if (v) carried[k] = clean(v).slice(0, 100);
  });
  if (!carried.from && document.referrer) {
    try {
      var rh = new URL(document.referrer).hostname.replace(/^www\./, '');
      if (rh && rh !== location.hostname.replace(/^www\./, '')) carried.from = clean(rh);
    } catch (err) { /* no usable referrer */ }
  }

  function clean(v) { return String(v).replace(/[^A-Za-z0-9=:._\-\/ +]/g, '').trim(); }

  function sameSite(u) {
    return u.protocol === location.protocol && u.host === location.host;
  }

  function carryInto(href) {
    var u;
    try { u = new URL(href, location.href); } catch (err) { return null; }
    if (!sameSite(u) || !/^(https?|file):$/.test(u.protocol)) return null;
    if (u.pathname === location.pathname && u.hash && !u.search) return null;   // a jump within this page
    var changed = false;
    Object.keys(carried).forEach(function (k) {
      var own = u.searchParams.get(k);
      if (own === carried[k]) return;
      if (own !== null && k === 'utm_source') {
        // The page's own label (e.g. article1) moves into ref; the visitor's real source stays in utm_source.
        var ref = carried.ref || u.searchParams.get('ref') || '';
        if (ref.split('+').indexOf(own) < 0) u.searchParams.set('ref', ref ? ref + '+' + own : own);
      }
      if (own === null || k !== 'ref') u.searchParams.set(k, carried[k]);
      changed = true;
    });
    return changed ? u : null;
  }

  function labelText() {
    return Object.keys(carried).map(function (k) { return k + '=' + carried[k]; }).join('; ').slice(0, 300);
  }

  // Remove private values (an email address in ?e=) from the address bar. Page scripts have already read them.
  var stripped = false;
  PRIVATE.forEach(function (k) { if (here.searchParams.has(k)) { here.searchParams.delete(k); stripped = true; } });
  if (stripped && window.history && history.replaceState) {
    try { history.replaceState(history.state, '', here.pathname + here.search + here.hash); } catch (err) { /* file preview */ }
  }

  function wireLabels() {
    if (Object.keys(carried).length) {
      Array.prototype.forEach.call(document.querySelectorAll('a[href]'), function (a) {
        if (a.hasAttribute('data-ftc-choices')) return;
        var u = carryInto(a.getAttribute('href'));
        if (u) a.setAttribute('href', u.href);
      });
    }
    Array.prototype.forEach.call(document.querySelectorAll('form'), function (f) {
      if (f.querySelector('input[name="source"]')) return;
      var i = document.createElement('input');
      i.type = 'hidden'; i.name = 'source'; i.value = labelText();
      f.appendChild(i);
    });
  }

  /* ---------- 2. Cookie notice and tracking ---------- */

  function inEurope() {
    var forced = here.searchParams.get('ftc-region');
    if (forced === 'eu') return true;
    if (forced === 'world') return false;
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (err) { /* old browser */ }
    return /^Europe\//.test(tz) ||
      /^(Atlantic\/(Canary|Madeira|Azores|Faroe|Faeroe|Reykjavik)|Arctic\/Longyearbyen|Asia\/(Nicosia|Famagusta)|GB|GB-Eire|Eire|Iceland|Poland|Portugal|WET|CET|MET|EET)$/.test(tz);
  }

  function getChoice() { try { return localStorage.getItem(KEY); } catch (err) { return null; } }
  function setChoice(v) { try { localStorage.setItem(KEY, v); } catch (err) { /* storage blocked */ } }

  var eu = inEurope();
  var loaded = false;

  function loadTracking() {
    if (loaded) return;
    loaded = true;
    // Facebook. autoConfig off: no automatic button or form scanning, only the events named here.
    /* eslint-disable */
    !function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
      if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; t = b.createElement(e); t.async = !0;
      t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s); }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
    /* eslint-enable */
    window.fbq('set', 'autoConfig', false, FB_ID);
    window.fbq('init', FB_ID);
    window.fbq('track', 'PageView');
    // Google Ads. Consent mode: Google itself also holds ad cookies back in its Europe list unless the visitor said yes.
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    var granted = { ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted', analytics_storage: 'denied' };
    var denied = { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' };
    window.gtag('consent', 'default', granted);
    window.gtag('consent', 'default', Object.assign({ region: EEA }, denied));
    if (getChoice() === 'yes') window.gtag('consent', 'update', granted);
    window.gtag('js', new Date());
    window.gtag('config', AW_ID, { allow_enhanced_conversions: false });
    var g = document.createElement('script');
    g.async = true; g.src = 'https://www.googletagmanager.com/gtag/js?id=' + AW_ID;
    document.head.appendChild(g);
    // A free score request was sent: only the fact, on the thank-you page.
    if (/grader-thanks\.html$/.test(location.pathname)) window.fbq('track', 'Lead');
  }

  function stopTracking() {
    if (window.fbq) window.fbq('consent', 'revoke');
    if (window.gtag) window.gtag('consent', 'update',
      { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' });
    var names = ['_fbp', '_fbc', '_gcl_au', '_gcl_aw', '_gcl_dc', '_gcl_gb', '_gcl_gs'];
    var host = location.hostname, parts = host.split('.');
    var domains = ['', host, '.' + host];
    if (parts.length > 2) domains.push('.' + parts.slice(-2).join('.'));
    names.forEach(function (n) {
      domains.forEach(function (d) {
        document.cookie = n + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/' + (d ? '; domain=' + d : '');
      });
    });
  }

  var box = null;
  function hideNotice() {
    if (box) { box.parentNode.removeChild(box); box = null; }
    document.body.style.paddingBottom = '';
  }

  function showNotice() {
    hideNotice();
    var w = eu ? WORDS.eu : WORDS.world;
    if (!document.getElementById('ftc-cc-style')) {
      var st = document.createElement('style');
      st.id = 'ftc-cc-style';
      // Thin strip, 2026-12-22 (Emile: "as small and as unobtrusive as possible whilst complying"). The text flows
      // like a sentence and the two buttons sit at its end. Both buttons look exactly alike, because the European
      // and UK regulators say "no" must be as easy to see and tap as "yes".
      st.textContent =
        '#ftc-cc{position:fixed;left:0;right:0;bottom:0;z-index:2147483000;background:#0D1F35;color:#fff;' +
        'border-top:1px solid #1A3855;box-shadow:0 -2px 10px rgba(0,0,0,.3);padding:8px 12px;' +
        'padding-bottom:calc(8px + env(safe-area-inset-bottom));font-size:14px;line-height:1.4;text-align:center}' +
        '#ftc-cc p{display:inline;margin:0;color:#fff;font-size:14px}' +
        '#ftc-cc a{color:#fff;text-decoration:underline}' +
        '#ftc-cc .b{display:inline-flex;gap:8px;margin-left:8px;vertical-align:middle;white-space:nowrap}' +
        '#ftc-cc button{font:inherit;font-size:14px;line-height:1;min-height:30px;padding:6px 12px;border-radius:4px;' +
        'cursor:pointer;border:1px solid #fff;background:transparent;color:#fff;font-weight:700}';
      document.head.appendChild(st);
    }
    box = document.createElement('div');
    box.id = 'ftc-cc';
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'Cookie notice');
    var p = document.createElement('p');
    p.appendChild(document.createTextNode(w.line + ' '));
    var a = document.createElement('a');
    a.href = 'cookies.html'; a.textContent = WORDS.policy;
    p.appendChild(a);
    var b = document.createElement('div'); b.className = 'b';
    var yes = document.createElement('button'); yes.type = 'button'; yes.className = 'y'; yes.textContent = w.yes;
    var no = document.createElement('button'); no.type = 'button'; no.className = 'n'; no.textContent = w.no;
    yes.addEventListener('click', function () {
      setChoice('yes');
      hideNotice();
      if (loaded && window.gtag) window.gtag('consent', 'update',
        { ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted' });
      if (loaded && window.fbq) window.fbq('consent', 'grant');
      loadTracking();
    });
    no.addEventListener('click', function () {
      setChoice('no');
      hideNotice();
      stopTracking();
    });
    b.appendChild(yes); b.appendChild(no);
    box.appendChild(p); box.appendChild(b);
    document.body.appendChild(box);
    document.body.style.paddingBottom = (box.offsetHeight + 24) + 'px';
  }

  function start() {
    wireLabels();
    var choice = getChoice();
    if (choice === 'yes' || (choice !== 'no' && !eu)) loadTracking();
    // Emile, 2026-12-22: the notice opens by itself only for visitors in Europe and the UK, where the law says ask
    // first. Everyone else goes straight to the page; the footer "Cookie choices" link still opens it for anyone.
    if (eu && choice !== 'yes' && choice !== 'no') showNotice();
    Array.prototype.forEach.call(document.querySelectorAll('[data-ftc-choices]'), function (el) {
      el.addEventListener('click', function (ev) { ev.preventDefault(); showNotice(); });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
