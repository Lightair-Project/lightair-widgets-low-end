// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Low End theme, palettes, and shared helpers for every widget in the pack.
var LE = (function () {
  var root = document.documentElement;
  var PAL = {
    'uv-acid': ['#B9FF2E', '#8B3DFF'],
    ember: ['#FF9D1C', '#FF2D6F'],
    ice: ['#4DE3FF', '#4A5BFF']
  };
  var NAMES = ['#7FE9FF', '#FFD166', '#FF9EC2', '#C9F27A', '#E0C6FF', '#B6C4FF'];
  var current = { acc: '#B9FF2E', uv: '#8B3DFF' };

  function rgb(hex) {
    var h = String(hex || '#B9FF2E').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16) || 0; });
  }

  function lum(c) {
    var f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }

  function theme(f) {
    var pal = f.palette || 'uv-acid';
    var pair = PAL[pal] || PAL['uv-acid'];
    var acc = pal === 'custom' ? (f.accent || '#B9FF2E') : pair[0];
    var uv = pal === 'custom' ? '#8B3DFF' : pair[1];
    var op = (f.plateOpacity == null ? 90 : +f.plateOpacity) / 100;
    var ts = (+f.textSize || 100) / 100;
    var set = function (k, v) { root.style.setProperty(k, v); };
    current.acc = acc;
    current.uv = uv;
    set('--acc', acc);
    set('--uv', uv);
    set('--pl', 'rgba(10,6,18,' + Math.max(0.3, Math.min(1, op)) + ')');
    set('--ts', String(ts));
    set('--fg', '#F4F0FF');
    set('--dim', '#C0B6DA');
    set('--chip-ink', lum(rgb(acc)) > 0.28 ? '#07050C' : '#F4F0FF');
    var gentle = f.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('gentle', !!gentle);
  }
  Kit.onFields(theme);

  function meter(n) {
    var html = '';
    for (var i = 0; i < n; i++) {
      var d = (0.8 + ((i * 7) % 9) / 9 * 0.9).toFixed(2);
      var l = (-((i * 3) % 10) / 10).toFixed(2);
      html += '<i style="--d:' + d + 's;--l:' + l + 's"></i>';
    }
    return html;
  }

  function nameColour(n) {
    var h = 0, s = String(n || '');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return NAMES[h % NAMES.length];
  }

  function shortSub(e) {
    var a = Kit.amount(e);
    var m = /(\d+)\s*months?/i.exec(a);
    return m ? m[1] + ' MO' : '';
  }

  function isGentle() {
    return root.classList.contains('gentle') || root.classList.contains('reduce-motion');
  }

  return {
    colors: function () { return current; },
    meter: meter,
    nameColour: nameColour,
    shortSub: shortSub,
    isGentle: isGentle
  };
})();

// Low End audio visualiser: bars, ring, and wave driven by lightair.data.spectrum.bands.
var stage = document.getElementById('stage');
var barsEl = document.getElementById('bars');
var ringEl = document.getElementById('ring');
var wgEl = document.getElementById('wg');
var w1El = document.getElementById('w1');
var w2El = document.getElementById('w2');

var barNodes = [], ringNodes = [], shown = [], target = [], phase = 0;
var rafId = 0, lastDataAt = 0, builtBars = 0;

function buildBars(n) {
  if (builtBars === n) return;
  builtBars = n;
  barsEl.innerHTML = '';
  barNodes = [];
  for (var i = 0; i < n; i++) {
    var d = document.createElement('div');
    d.className = 'vb';
    d.style.transform = 'scaleY(0.15)';
    barsEl.appendChild(d);
    barNodes.push(d);
  }
}

function buildRing() {
  if (ringNodes.length) return;
  ringEl.innerHTML = '';
  for (var i = 0; i < 72; i++) {
    var sp = document.createElement('div');
    sp.className = 'spoke';
    sp.style.transform = 'rotate(' + (i * 5) + 'deg)';
    var t = document.createElement('div');
    t.className = 'vr';
    t.style.transform = 'scaleY(0.2)';
    sp.appendChild(t);
    ringEl.appendChild(sp);
    ringNodes.push(t);
  }
}

function fitRing() {
  var s = Math.min(1, (Math.min(window.innerWidth, window.innerHeight) - 12) / 264);
  ringEl.style.transform = 'scale(' + Math.max(0.3, s).toFixed(3) + ')';
}
window.addEventListener('resize', fitRing);
buildRing();
fitRing();

function sampleSpectrum(n) {
  var s = ((lightair.data || {}).spectrum || {}).bands || [];
  var out = [];
  if (!s.length) {
    for (var i = 0; i < n; i++) {
      var idle = 0.2 + 0.25 * Math.abs(Math.sin(i * 0.33) * 0.6 + Math.sin(i * 0.11 + 1) * 0.4);
      out.push(idle);
    }
    return out;
  }
  var maxV = 0;
  for (var j = 0; j < s.length; j++) if (s[j] > maxV) maxV = s[j];
  var norm = maxV > 1.5 ? 100 : 1;
  for (var k = 0; k < n; k++) {
    var pos = (k / Math.max(1, n - 1)) * (s.length - 1);
    var lo = Math.floor(pos), hi = Math.min(s.length - 1, lo + 1), frac = pos - lo;
    var v = ((s[lo] || 0) * (1 - frac) + (s[hi] || 0) * frac) / norm;
    out.push(Math.max(0.06, Math.min(1, v)));
  }
  return out;
}

function renderWave(vals, gain, gentle) {
  var w1 = '', w2 = '';
  var ampScale = gentle ? 0.6 : 1;
  var n = vals.length;
  for (var x = 0; x <= 840; x += 10) {
    var u = x / 840;
    var env = Math.sin(u * Math.PI);
    var idx = Math.min(n - 1, Math.floor(u * (n - 1)));
    var energy = Math.min(1.25, (0.3 + vals[idx] * 0.95) * gain) * ampScale;
    var y1 = 75 + 56 * env * energy * Math.sin(x * 0.045 + phase) * Math.cos(x * 0.011);
    var y2 = 75 + 40 * env * energy * Math.sin(x * 0.07 + 1.4 - phase * 0.7);
    w1 += (x === 0 ? 'M' : 'L') + x + ',' + y1.toFixed(1) + ' ';
    w2 += (x === 0 ? 'M' : 'L') + x + ',' + y2.toFixed(1) + ' ';
  }
  wgEl.setAttribute('d', w1);
  w1El.setAttribute('d', w1);
  w2El.setAttribute('d', w2);
}

function renderAll(snap) {
  var f = Kit.fields();
  var mode = f.style || 'bars';
  if (mode !== 'bars' && mode !== 'ring' && mode !== 'wave') mode = 'bars';
  stage.setAttribute('data-mode', mode);
  var gain = Math.max(0.4, Math.min(2, +f.gain || 1));
  var gentle = LE.isGentle();
  var count = mode === 'ring' ? 72 : Math.max(16, Math.min(64, Math.round(+f.bands || 48)));
  if (mode === 'bars') buildBars(count);

  target = sampleSpectrum(count);
  var moving = false;
  for (var i = 0; i < count; i++) {
    var want = Math.max(0.08, Math.min(1, target[i] * gain * (gentle ? 0.65 : 1)));
    var cur = shown[i];
    if (snap || cur === undefined) {
      shown[i] = want;
    } else {
      var next = want > cur ? cur + (want - cur) * 0.55 : cur * 0.86 + want * 0.14;
      if (Math.abs(next - cur) > 0.003) moving = true;
      shown[i] = next;
    }
  }
  shown.length = count;

  if (mode === 'bars') {
    for (var b = 0; b < count; b++) {
      barNodes[b].style.transform = 'scaleY(' + shown[b].toFixed(3) + ')';
    }
  } else if (mode === 'ring') {
    for (var r = 0; r < 72; r++) {
      ringNodes[r].style.transform = 'scaleY(' + shown[r].toFixed(3) + ')';
    }
  } else {
    renderWave(shown, gain, gentle);
  }
  return moving;
}

function tick() {
  rafId = 0;
  var active = Date.now() - lastDataAt < 600;
  if (active && !LE.isGentle()) phase += 0.08;
  var moving = renderAll(false);
  if (moving || active) rafId = requestAnimationFrame(tick);
}

function kick(snap) {
  lastDataAt = Date.now();
  if (snap) renderAll(true);
  if (!rafId) rafId = requestAnimationFrame(tick);
}

lightair.on('load', function () { renderAll(true); });
lightair.on('data', function (d) { if (d.key === 'spectrum') kick(false); });
Kit.onFields(function () { renderAll(true); });
