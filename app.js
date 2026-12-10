import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CONFIG } from './config.js';

const MODELO_HUEVO = 'assets/modelos/huevo.glb';
const LS_PROG = 'muchgo_progreso';
const LS_OVR = 'muchgo_override';
const LS_MUSICA = 'muchgo_musica';

/* ================= Utilidades ================= */
const $ = (s) => document.querySelector(s);
const rad = (d) => d * Math.PI / 180;
const deg = (r) => r * 180 / Math.PI;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const SVG_HUEVO = '<svg viewBox="0 0 60 80"><path d="M30 2C14 2 2 32 2 50c0 16 12 28 28 28s28-12 28-28C58 32 46 2 30 2z"/></svg>';

function distancia(lat1, lng1, lat2, lng2) {
  const R = 6371000, dφ = rad(lat2 - lat1), dλ = rad(lng2 - lng1);
  const a = Math.sin(dφ / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dλ / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
function rumbo(lat1, lng1, lat2, lng2) {
  const φ1 = rad(lat1), φ2 = rad(lat2), dλ = rad(lng2 - lng1);
  const y = Math.sin(dλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(dλ);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}
function destino(lat, lng, brg, dist) {
  const R = 6371000, δ = dist / R, θ = rad(brg), φ1 = rad(lat), λ1 = rad(lng);
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return [deg(φ2), deg(λ2)];
}
function toast(txt, ms = 1800) {
  const t = $('#toast'); t.textContent = txt; t.classList.add('on');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), ms);
}
function flash() { const f = $('#flash'); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }
function sacudir() { document.body.classList.remove('sacudir'); void document.body.offsetWidth; document.body.classList.add('sacudir'); }
function vibrar(p) { try { navigator.vibrate && navigator.vibrate(p); } catch {} }
function mostrarPantalla(id) {
  document.body.classList.toggle('en-splash', id === 'splash');
  document.querySelectorAll('.pantalla').forEach((p) => p.classList.toggle('activa', p.id === id));
}

/* ================= Progreso ================= */
const Progreso = {
  get() { try { return JSON.parse(localStorage.getItem(LS_PROG)) || []; } catch { return []; } },
  add(id) { const p = this.get(); if (!p.includes(id)) p.push(id); try { localStorage.setItem(LS_PROG, JSON.stringify(p)); } catch {} },
  reset() { try { localStorage.removeItem(LS_PROG); localStorage.removeItem(LS_OVR); } catch {} }
};
function aplicarOverrides() {
  let o = {}; try { o = JSON.parse(localStorage.getItem(LS_OVR)) || {}; } catch {}
  CONFIG.puntos.forEach((p) => { if (o[p.id]) { p.lat = o[p.id].lat; p.lng = o[p.id].lng; } });
}
function guardarOverride(p) {
  let o = {}; try { o = JSON.parse(localStorage.getItem(LS_OVR)) || {}; } catch {}
  o[p.id] = { lat: p.lat, lng: p.lng };
  try { localStorage.setItem(LS_OVR, JSON.stringify(o)); } catch {}
}
function objetivoActual() {
  const hechos = Progreso.get();
  return CONFIG.puntos.find((p) => p.activo && p.dino && !hechos.includes(p.id)) || null;
}
function pintarHuevos(cont) {
  const hechos = Progreso.get(), obj = objetivoActual();
  cont.innerHTML = '';
  for (let i = 0; i < CONFIG.totalHuevos; i++) {
    const p = CONFIG.puntos[i] || {};
    const d = document.createElement('div');
    d.className = 'hud-huevo' + (hechos.includes(p.id) ? ' ok' : '') + (obj && obj.id === p.id ? ' objetivo' : '');
    d.style.setProperty('--color', p.colorHuevo || '#ffb547');
    d.dataset.id = p.id || '';
    d.innerHTML = SVG_HUEVO;
    cont.appendChild(d);
  }
  if (cont.id === 'hud-huevos') actualizarCuenta(false);
}
function actualizarCuenta(animar) {
  const n = Progreso.get().filter((id) => CONFIG.puntos.some((p) => p.id === id)).length;
  const c = $('#col-cuenta'); if (!c) return;
  c.innerHTML = `<b>${n}</b>/${CONFIG.totalHuevos}`;
  if (animar) { c.classList.remove('sube'); void c.offsetWidth; c.classList.add('sube'); }
}

/* ================= AUDIO (Web Audio, sintetizado) ================= */
const Sonido = {
  ctx: null, master: null, sfx: null, musica: null, voz: null, analizador: null, delay: null, ruido: null,
  buffers: {}, musicaOn: true, musicaBase: 0.45, _musicaNodos: [], _arpTimer: null,

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = 0.9;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(c.destination);
    this.sfx = c.createGain(); this.sfx.gain.value = 0.9; this.sfx.connect(this.master);
    this.musica = c.createGain(); this.musicaOn = localStorage.getItem(LS_MUSICA) !== 'off';
    this.musica.gain.value = this.musicaOn ? this.musicaBase : 0; this.musica.connect(this.master);
    this.analizador = c.createAnalyser(); this.analizador.fftSize = 64;
    this.voz = c.createGain(); this.voz.gain.value = 1; this.voz.connect(this.analizador); this.analizador.connect(this.master);
    // eco para destellos
    this.delay = c.createDelay(1); this.delay.delayTime.value = 0.28;
    const fb = c.createGain(); fb.gain.value = 0.35;
    this.delay.connect(fb).connect(this.delay); this.delay.connect(this.sfx);
    // buffer de ruido
    const len = c.sampleRate * 2, b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.ruido = b;
    // desbloqueo iOS
    const s = c.createBufferSource(); s.buffer = c.createBuffer(1, 1, 22050); s.connect(c.destination); s.start(0);
    c.resume();
  },

  async cargar(nombre, url) {
    if (!url || !this.ctx) return;
    try {
      const r = await fetch(url); if (!r.ok) return;
      const ab = await r.arrayBuffer();
      this.buffers[nombre] = await new Promise((ok, no) => this.ctx.decodeAudioData(ab, ok, no));
    } catch {}
  },

  reproducir(nombre, destino = this.sfx, { loop = false, onended } = {}) {
    const b = this.buffers[nombre]; if (!b) return null;
    const s = this.ctx.createBufferSource(); s.buffer = b; s.loop = loop; s.connect(destino);
    if (onended) s.onended = onended;
    s.start(); return s;
  },

  tono(f, dur, { tipo = 'sine', vol = 0.3, cuando = 0, a = null, destino = null, ataque = 0.005 } = {}) {
    const c = this.ctx, t = c.currentTime + cuando;
    const o = c.createOscillator(), g = c.createGain();
    o.type = tipo; o.frequency.setValueAtTime(f, t);
    if (a) o.frequency.exponentialRampToValueAtTime(a, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + ataque);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(destino || this.sfx); o.start(t); o.stop(t + dur + 0.05);
    return g;
  },

  ruidoF(dur, { vol = 0.4, tipo = 'bandpass', f1 = 1000, f2 = null, q = 1, cuando = 0, destino = null } = {}) {
    const c = this.ctx, t = c.currentTime + cuando;
    const s = c.createBufferSource(); s.buffer = this.ruido;
    const fl = c.createBiquadFilter(); fl.type = tipo; fl.Q.value = q; fl.frequency.setValueAtTime(f1, t);
    if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl).connect(g).connect(destino || this.sfx); s.start(t); s.stop(t + dur + 0.05);
  },

  // ---------- Efectos ----------
  splash() {
    this.ruidoF(1.3, { vol: 0.25, f1: 300, f2: 6000, q: 2 });
    this.tono(80, 1.3, { tipo: 'sawtooth', vol: 0.12, a: 1200, ataque: 0.4 });
    this.tono(70, 1.6, { vol: 0.7, a: 28, cuando: 1.25 });           // impacto grave
    this.ruidoF(0.6, { vol: 0.35, tipo: 'lowpass', f1: 800, f2: 100, cuando: 1.25 });
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tono(f, 2.4, { tipo: 'triangle', vol: 0.09, cuando: 1.25 + i * 0.03, ataque: 0.05 }));
    [2093, 2637, 3136, 4186, 3136, 4186].forEach((f, i) => this.tono(f, 0.25, { vol: 0.05, cuando: 1.4 + i * 0.09, destino: this.delay }));
  },
  click() { this.tono(1800, 0.06, { tipo: 'square', vol: 0.05 }); },
  bip(intens) { // intens 0..1
    const f = 700 + intens * 800;
    this.tono(f, 0.09, { vol: 0.18 + intens * 0.35 });
    this.tono(f * 2, 0.06, { vol: 0.04 + intens * 0.08 });
  },
  encontrado() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => this.tono(f, 0.5, { tipo: 'triangle', vol: 0.18, cuando: i * 0.08 }));
    this.ruidoF(1.2, { vol: 0.12, tipo: 'highpass', f1: 4000, cuando: 0.3 });
    [2637, 3136, 3951].forEach((f, i) => this.tono(f, 0.3, { vol: 0.05, cuando: 0.45 + i * 0.1, destino: this.delay }));
  },
  grieta(n = 1) {
    this.ruidoF(0.09, { vol: 0.5 + n * 0.1, tipo: 'highpass', f1: 2500 });
    this.tono(180 - n * 20, 0.12, { tipo: 'square', vol: 0.15, a: 60 });
  },
  explosion() {
    this.tono(90, 1.2, { vol: 0.9, a: 25 });
    this.ruidoF(1.4, { vol: 0.6, tipo: 'lowpass', f1: 3000, f2: 120 });
    this.ruidoF(0.5, { vol: 0.3, tipo: 'highpass', f1: 5000 });
  },
  rugido() {
    if (this.reproducir('rugido')) return;
    const c = this.ctx, t = c.currentTime, dur = 2.6;
    const sal = c.createGain();
    sal.gain.setValueAtTime(0.0001, t); sal.gain.exponentialRampToValueAtTime(0.9, t + 0.25);
    sal.gain.setValueAtTime(0.9, t + 1.5); sal.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 5;
    lp.frequency.setValueAtTime(250, t); lp.frequency.linearRampToValueAtTime(1500, t + 0.45); lp.frequency.exponentialRampToValueAtTime(220, t + dur);
    const sh = c.createWaveShaper(); const k = 80, n = 1024, cur = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = i * 2 / n - 1; cur[i] = (3 + k) * x * 20 * Math.PI / 180 / (Math.PI + k * Math.abs(x)); }
    sh.curve = cur;
    const trem = c.createGain(); trem.gain.value = 0.6;
    const lfo = c.createOscillator(); lfo.frequency.value = 26; const lg = c.createGain(); lg.gain.value = 0.4;
    lfo.connect(lg).connect(trem.gain); lfo.start(t); lfo.stop(t + dur);
    [[68, 'sawtooth'], [71.5, 'sawtooth'], [34, 'square']].forEach(([f, tipo]) => {
      const o = c.createOscillator(); o.type = tipo;
      o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * 1.6, t + 0.5); o.frequency.exponentialRampToValueAtTime(f * 0.7, t + dur);
      o.connect(trem); o.start(t); o.stop(t + dur);
    });
    const s = c.createBufferSource(); s.buffer = this.ruido;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.5;
    bp.frequency.setValueAtTime(500, t); bp.frequency.linearRampToValueAtTime(1100, t + 0.5); bp.frequency.exponentialRampToValueAtTime(350, t + dur);
    const ng = c.createGain(); ng.gain.value = 0.7;
    s.connect(bp).connect(ng).connect(trem); s.start(t); s.stop(t + dur);
    trem.connect(sh).connect(lp).connect(sal).connect(this.sfx);
    this.tono(45, 1.5, { vol: 0.6, a: 30 });
  },
  alarma() { for (let i = 0; i < 3; i++) { this.tono(880, 0.16, { tipo: 'square', vol: 0.12, cuando: i * 0.36 }); this.tono(660, 0.16, { tipo: 'square', vol: 0.12, cuando: i * 0.36 + 0.18 }); } },
  whoosh() { this.ruidoF(0.45, { vol: 0.4, f1: 400, f2: 3500, q: 3 }); },
  zap() { this.tono(1400, 0.18, { tipo: 'square', vol: 0.12, a: 180 }); this.tono(2200, 0.1, { tipo: 'sawtooth', vol: 0.06, a: 400 }); },
  fallo() { this.tono(220, 0.12, { tipo: 'triangle', vol: 0.08, a: 150 }); },
  captura() {
    this.tono(300, 0.6, { tipo: 'sawtooth', vol: 0.12, a: 2000, ataque: 0.2 });
    this.ruidoF(0.6, { vol: 0.25, f1: 300, f2: 5000, q: 4 });
    [783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => this.tono(f, 1.8, { tipo: 'triangle', vol: 0.12, cuando: 0.6 + i * 0.05, ataque: 0.02 }));
    [3136, 3951, 4699, 6271].forEach((f, i) => this.tono(f, 0.3, { vol: 0.05, cuando: 0.7 + i * 0.08, destino: this.delay }));
  },
  encender() {
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => this.tono(f, 0.7, { tipo: 'sine', vol: 0.14, cuando: i * 0.07, destino: this.delay }));
  },

  // ---------- Música de fondo ----------
  iniciarMusica() {
    if (this._musicaNodos.length) return;
    const src = this.reproducir('musica', this.musica, { loop: true });
    if (src) { this._musicaNodos.push(src); return; }
    const c = this.ctx, t = c.currentTime;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 6;
    const pad = c.createGain(); pad.gain.setValueAtTime(0.0001, t); pad.gain.exponentialRampToValueAtTime(0.16, t + 3);
    lp.connect(pad).connect(this.musica);
    const lfo = c.createOscillator(); lfo.frequency.value = 0.07; const lg = c.createGain(); lg.gain.value = 260;
    lfo.connect(lg).connect(lp.frequency); lfo.start();
    [[55, 'sawtooth'], [55.35, 'sawtooth'], [82.4, 'triangle'], [110.2, 'sawtooth']].forEach(([f, tipo]) => {
      const o = c.createOscillator(); o.type = tipo; o.frequency.value = f; o.connect(lp); o.start(); this._musicaNodos.push(o);
    });
    this._musicaNodos.push(lfo);
    const escala = [440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    this._arpTimer = setInterval(() => {
      if (Math.random() < 0.55) this.tono(escala[(Math.random() * escala.length) | 0], 0.5, { vol: 0.035, destino: this.musica });
      if (Math.random() < 0.15) this.tono(escala[(Math.random() * 3) | 0] * 2, 0.4, { vol: 0.02, destino: this.delay });
    }, 520);
  },
  alternarMusica() {
    this.musicaOn = !this.musicaOn;
    try { localStorage.setItem(LS_MUSICA, this.musicaOn ? 'on' : 'off'); } catch {}
    this._rampaMusica(this.musicaOn ? this.musicaBase : 0);
    return this.musicaOn;
  },
  atenuarMusica(si) { if (this.musicaOn) this._rampaMusica(si ? 0.08 : this.musicaBase); },
  _rampaMusica(v) { const g = this.musica.gain, t = this.ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(v, t + 0.6); }
};

/* ================= VOZ ================= */
const Voz = {
  voz: null, activo: false,
  init() {
    if (!('speechSynthesis' in window)) return;
    const elegir = () => {
      const vs = speechSynthesis.getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith('es'));
      this.voz = vs.find((v) => /es[-_]MX/i.test(v.lang)) || vs.find((v) => /es[-_](US|419)/i.test(v.lang)) || vs[0] || null;
    };
    elegir(); speechSynthesis.onvoiceschanged = elegir;
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch {}
  },
  // Usa archivo de audio si existe; si no, voz del sistema
  decir({ buffer, texto, onEnd, ondas = null }) {
    let fin = false; const terminar = () => { if (fin) return; fin = true; this.activo = false; clearTimeout(tm); onEnd && onEnd(); };
    this.activo = true;
    animarOndas(ondas);
    const src = buffer ? Sonido.reproducir(buffer, Sonido.voz, { onended: terminar }) : null;
    let tm = setTimeout(terminar, (texto || '').length * 90 + 4000);
    if (src) { clearTimeout(tm); tm = setTimeout(terminar, src.buffer.duration * 1000 + 1500); return; }
    if (!('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = 'es-MX'; if (this.voz) u.voice = this.voz; u.rate = 1; u.pitch = 0.85;
    u.onend = terminar; u.onerror = terminar;
    speechSynthesis.speak(u);
  },
  callar() { try { speechSynthesis.cancel(); } catch {} this.activo = false; }
};
function animarOndas(cont) {
  if (!cont) return;
  const barras = [...cont.children], datos = new Uint8Array(Sonido.analizador.frequencyBinCount);
  const paso = () => {
    if (!Voz.activo) { barras.forEach((b) => (b.style.height = '4px')); return; }
    Sonido.analizador.getByteFrequencyData(datos);
    const real = datos.some((v) => v > 0);
    barras.forEach((b, i) => {
      const v = real ? datos[(i + 2) % datos.length] / 255 : Math.random() * 0.8 + 0.1;
      b.style.height = (4 + v * 20) + 'px';
    });
    requestAnimationFrame(paso);
  };
  paso();
}

/* ================= SENSORES ================= */
const Geo = {
  lat: null, lng: null, acc: null, muestras: [], ok: false, debil: false,
  iniciar() {
    if (!('geolocation' in navigator)) { estadoGPS('GPS NO DISPONIBLE', false); return; }
    navigator.geolocation.watchPosition((p) => this.lectura(p), (e) => {
      estadoGPS(e.code === 1 ? 'PERMISO DE UBICACIÓN DENEGADO' : 'BUSCANDO SEÑAL GPS…', false);
    }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  },
  lectura(p) {
    const { latitude, longitude, accuracy } = p.coords;
    this.acc = accuracy;
    this.debil = accuracy > CONFIG.precisionMaxima;
    if (this.debil && this.muestras.length) { estadoGPS('SEÑAL GPS DÉBIL', false); return; }
    this.muestras.push([latitude, longitude]);
    if (this.muestras.length > CONFIG.muestrasSuavizado) this.muestras.shift();
    this.lat = this.muestras.reduce((s, m) => s + m[0], 0) / this.muestras.length;
    this.lng = this.muestras.reduce((s, m) => s + m[1], 0) / this.muestras.length;
    this.ok = true;
    estadoGPS(this.debil ? 'SEÑAL GPS DÉBIL' : 'SEÑAL GPS ÓPTIMA', !this.debil);
  }
};
function estadoGPS(txt, ok) { const e = $('#estado-gps'); e.querySelector('span').textContent = txt; e.classList.toggle('ok', ok); }

const Brujula = {
  rumbo: 0, disponible: false, _ultimo: 0,
  iniciar() {
    const h = (e) => this.evento(e);
    if ('ondeviceorientationabsolute' in window) window.addEventListener('deviceorientationabsolute', h);
    else window.addEventListener('deviceorientation', h);
  },
  inclinacion: 90,
  evento(e) {
    let r = null;
    if (e.beta != null) this.inclinacion = Math.abs(e.beta);
    if (typeof e.webkitCompassHeading === 'number') {
      // iOS: ya compensa inclinación
      r = e.webkitCompassHeading;
      const acc = e.webkitCompassAccuracy;
      $('#calibrar').classList.toggle('oculto', !(acc < 0 || acc > 30) || estado !== 'navegando');
    } else if (e.alpha != null && (e.absolute || e.type === 'deviceorientationabsolute')) {
      // Android: si el celular está vertical, rumbo de la cámara trasera; si está plano, rumbo de la parte superior
      r = Math.abs(e.beta) > 45 ? rumboCamara(e.alpha, e.beta, e.gamma) : 360 - e.alpha;
    }
    if (r == null || isNaN(r)) return;
    const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    r = (r + ang + 360) % 360;
    // suavizado circular
    const dlt = ((r - this.rumbo + 540) % 360) - 180;
    this.rumbo = (this.rumbo + dlt * 0.2 + 360) % 360;
    this.disponible = true; this._ultimo = performance.now();
  }
};
// Rumbo hacia donde apunta la cámara trasera (W3C DeviceOrientation, compensado por inclinación)
function rumboCamara(alpha, beta, gamma) {
  const x = rad(beta || 0), y = rad(gamma || 0), z = rad(alpha || 0);
  const cX = Math.cos(x), cY = Math.cos(y), cZ = Math.cos(z), sX = Math.sin(x), sY = Math.sin(y), sZ = Math.sin(z);
  const Vx = -cZ * sY - sZ * sX * cY;
  const Vy = -sZ * sY + cZ * sX * cY;
  let h = Math.atan(Vx / Vy);
  if (Vy < 0) h += Math.PI; else if (Vx < 0) h += 2 * Math.PI;
  return deg(h);
}

/* ================= ESCENA 3D ================= */
const Escena = (() => {
  let renderer, scene, cam, clock, raiz, huevo, hit, pad, haz, brillo, chispas, estallido = null, fragmentos = [];
  let mats = [], modo = 'oculto', tModo = 0, alTocar = null;
  const esc = { objetivo: new THREE.Vector3(), base: new THREE.Vector3(), sig: 0, nivel: 0 };
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  let modeloGLB = null, materialFrag = null;

  function lienzo(w, h, fn) { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }

  function texturaHuevo(hex) {
    return lienzo(1024, 512, (g, w, h) => {
      const col = new THREE.Color(hex);
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#' + col.clone().offsetHSL(0, -0.05, 0.12).getHexString());
      gr.addColorStop(1, '#' + col.clone().offsetHSL(0, 0.05, -0.12).getHexString());
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 2600; i++) {
        const r = Math.random() ** 3 * 14 + 1;
        g.fillStyle = `rgba(${60 + Math.random() * 50},${35 + Math.random() * 30},${15 + Math.random() * 15},${Math.random() * 0.5 + 0.1})`;
        g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, r * 1.6, r, Math.random() * 3, 0, 7); g.fill();
      }
      for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.06})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    });
  }
  function texturaGrietas() {
    const t = lienzo(1024, 512, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#fff'; g.lineWidth = 3; g.shadowColor = '#fff'; g.shadowBlur = 10; g.lineCap = 'round';
      const rama = (x, y, ang, largo, prof) => {
        g.beginPath(); g.moveTo(x, y);
        for (let i = 0; i < largo; i++) { ang += (Math.random() - 0.5) * 1.2; x += Math.cos(ang) * 14; y += Math.sin(ang) * 14; g.lineTo(x, y); if (prof < 3 && Math.random() < 0.12) rama(x, y, ang + (Math.random() - 0.5) * 2, largo * 0.5, prof + 1); }
        g.stroke();
      };
      for (let i = 0; i < 10; i++) rama(Math.random() * w, h * (0.35 + Math.random() * 0.35), Math.random() * 7, 18, 0);
    });
    return t;
  }
  function texturaPad() {
    const t = lienzo(512, 512, (g, w) => {
      const c = w / 2;
      const gr = g.createRadialGradient(c, c, 0, c, c, c); gr.addColorStop(0, 'rgba(0,229,255,.55)'); gr.addColorStop(0.5, 'rgba(0,229,255,.12)'); gr.addColorStop(1, 'rgba(0,229,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
      g.strokeStyle = 'rgba(127,249,255,.9)'; g.shadowColor = '#00e5ff'; g.shadowBlur = 12;
      [0.92, 0.7, 0.45].forEach((r, i) => { g.lineWidth = i === 0 ? 4 : 2; g.setLineDash(i === 1 ? [18, 12] : []); g.beginPath(); g.arc(c, c, c * r, 0, 7); g.stroke(); });
      g.setLineDash([]);
      for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2, r1 = c * 0.8, r2 = c * (i % 4 ? 0.84 : 0.88); g.beginPath(); g.moveTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1); g.lineTo(c + Math.cos(a) * r2, c + Math.sin(a) * r2); g.stroke(); }
    });
    return t;
  }
  function texturaPunto(color = '255,255,255') {
    return lienzo(128, 128, (g, w) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, `rgba(${color},1)`); gr.addColorStop(0.25, `rgba(${color},.6)`); gr.addColorStop(1, `rgba(${color},0)`); g.fillStyle = gr; g.fillRect(0, 0, w, w); });
  }
  function texturaHaz() {
    return lienzo(32, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(0,229,255,0)'); gr.addColorStop(0.7, 'rgba(0,229,255,.35)'); gr.addColorStop(1, 'rgba(0,229,255,.7)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  }

  function huevoProcedural(hex) {
    const pts = [];
    for (let i = 0; i <= 64; i++) {
      const t = i / 64 * Math.PI;
      pts.push(new THREE.Vector2(Math.max(0.0001, 0.86 * Math.sin(t) * (1 + 0.14 * Math.cos(t))), -Math.cos(t) * 1.3));
    }
    const geo = new THREE.LatheGeometry(pts, 96);
    const mat = new THREE.MeshPhysicalMaterial({
      map: texturaHuevo(hex), roughness: 0.55, clearcoat: 0.5, clearcoatRoughness: 0.35,
      emissive: new THREE.Color('#ffb547'), emissiveMap: texturaGrietas(), emissiveIntensity: 0
    });
    materialFrag = mat;
    return new THREE.Mesh(geo, mat);
  }

  function construirHuevo(hex) {
    if (huevo) raiz.remove(huevo);
    let obj;
    if (modeloGLB) {
      obj = modeloGLB.clone(true);
      // normalizar: alto 2.6, centrado
      const caja = new THREE.Box3().setFromObject(obj), tam = caja.getSize(new THREE.Vector3()), centro = caja.getCenter(new THREE.Vector3());
      const s = 2.6 / (tam.y || 1);
      const cont = new THREE.Group(); obj.position.sub(centro); cont.add(obj); cont.scale.setScalar(s); obj = cont;
      obj.traverse((m) => {
        if (m.isMesh) {
          m.material = m.material.clone();
          if ('emissive' in m.material) { m.material.emissive = new THREE.Color('#ffb547'); m.material.emissiveIntensity = 0; }
          if (!materialFrag) materialFrag = m.material;
        }
      });
    } else obj = huevoProcedural(hex);
    mats = [];
    obj.traverse((m) => { if (m.isMesh && 'emissiveIntensity' in m.material) mats.push(m.material); });
    huevo = obj; raiz.add(huevo);
  }

  function init() {
    const canvas = $('#escena3d');
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    cam = new THREE.PerspectiveCamera(50, 1, 0.1, 100); cam.position.set(0, 0.4, 7); cam.lookAt(0, 0, 0);
    scene.add(new THREE.HemisphereLight(0xbfefff, 0x201008, 0.8));
    const sol = new THREE.DirectionalLight(0xffe2b8, 2.2); sol.position.set(2, 4, 3); scene.add(sol);
    const borde = new THREE.PointLight(0x00e5ff, 30, 12); borde.position.set(-2.5, 1, -2); scene.add(borde);
    const abajo = new THREE.PointLight(0x00e5ff, 12, 6); abajo.position.set(0, -2, 1); scene.add(abajo);

    raiz = new THREE.Group(); scene.add(raiz);
    brillo = new THREE.Sprite(new THREE.SpriteMaterial({ map: texturaPunto('255,181,71'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 }));
    brillo.scale.set(4.4, 4.4, 1); brillo.position.z = -0.8; raiz.add(brillo);
    hit = new THREE.Mesh(new THREE.SphereGeometry(1.55, 12, 12), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    raiz.add(hit);

    pad = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({ map: texturaPad(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    pad.rotation.x = -Math.PI / 2; pad.position.y = -1.75; scene.add(pad);
    haz = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.5, 4.2, 48, 1, true), new THREE.MeshBasicMaterial({ map: texturaHaz(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    haz.position.y = 0.35; scene.add(haz);

    const n = 180, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const a = Math.random() * 7, r = 1 + Math.random() * 1.3; pos.set([Math.cos(a) * r, -1.7 + Math.random() * 4, Math.sin(a) * r], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    chispas = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.09, map: texturaPunto('127,249,255'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    scene.add(chispas);

    construirHuevo('#d9a25f');
    ocultarTodo();
    clock = new THREE.Clock();
    addEventListener('resize', redimensionar); redimensionar();
    canvas.addEventListener('pointerdown', tocar);
    renderer.setAnimationLoop(cuadro);

    new GLTFLoader().load(MODELO_HUEVO, (gltf) => { modeloGLB = gltf.scene; construirHuevo(); ocultarSiInactivo(); }, undefined, () => {});
  }
  function ocultarSiInactivo() { if (modo === 'oculto') ocultarTodo(); }
  function ocultarTodo() { raiz.visible = pad.visible = haz.visible = chispas.visible = false; }
  function redimensionar() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
  function anchoVisible() { const h = 2 * cam.position.z * Math.tan(rad(cam.fov / 2)); return { w: h * cam.aspect, h }; }

  function tocar(e) {
    if (!alTocar) return;
    ptr.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ptr, cam);
    alTocar(ray.intersectObject(hit, false).length > 0);
  }

  function crearEstallido(color = 0xffb547, n = 420, fuerza = 5) {
    const pos = new Float32Array(n * 3), vel = [];
    const p = raiz.position;
    for (let i = 0; i < n; i++) {
      pos.set([p.x, p.y, p.z], i * 3);
      const v = new THREE.Vector3().randomDirection().multiplyScalar(fuerza * (0.3 + Math.random()));
      vel.push(v);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ size: 0.14, color, map: texturaPunto(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    if (estallido) scene.remove(estallido.obj);
    estallido = { obj: new THREE.Points(g, m), vel, vida: 1.6 };
    scene.add(estallido.obj);
  }
  function crearFragmentos() {
    fragmentos.forEach((f) => scene.remove(f.m)); fragmentos = [];
    const geo = new THREE.TetrahedronGeometry(0.22);
    for (let i = 0; i < 26; i++) {
      const m = new THREE.Mesh(geo, materialFrag || new THREE.MeshStandardMaterial({ color: 0xd9a25f }));
      m.position.copy(raiz.position).add(new THREE.Vector3().randomDirection().multiplyScalar(0.8));
      m.scale.set(1, 0.35, 1).multiplyScalar(0.6 + Math.random());
      scene.add(m);
      fragmentos.push({ m, v: m.position.clone().sub(raiz.position).normalize().multiplyScalar(3 + Math.random() * 4).add(new THREE.Vector3(0, 2.5, 0)), r: new THREE.Vector3(Math.random() * 9, Math.random() * 9, 0) });
    }
  }

  function setEmisivo(v) { mats.forEach((m) => (m.emissiveIntensity = v)); }

  function cuadro() {
    const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime; tModo += dt;
    if (modo !== 'oculto') {
      pad.rotation.z += dt * 0.6; chispas.rotation.y += dt * 0.4;
      brillo.material.opacity = 0.45 + Math.sin(t * 3) * 0.15;
    }
    if (modo === 'aparecer') {
      const k = clamp(tModo / 1.1, 0, 1), el = k === 1 ? 1 : 1 - Math.pow(2, -10 * k) * Math.cos(k * 20);
      raiz.scale.setScalar(el); haz.material.opacity = k; pad.scale.setScalar(k);
      raiz.position.y = 0.1 + Math.sin(t * 1.6) * 0.12; raiz.rotation.y += dt * 0.8;
      if (k === 1) cambiar('reposo');
    } else if (modo === 'reposo') {
      raiz.position.y = 0.1 + Math.sin(t * 1.6) * 0.12; raiz.rotation.y += dt * 0.6;
      const tb = t % 3; raiz.rotation.z = tb < 0.6 ? Math.sin(tb * 30) * 0.12 * (1 - tb / 0.6) : 0;
    } else if (modo === 'romper') {
      const k = clamp(tModo / 1.8, 0, 1);
      raiz.rotation.z = Math.sin(t * 60) * 0.18 * k; raiz.position.x = Math.sin(t * 47) * 0.06 * k;
      setEmisivo(k * 4); brillo.scale.setScalar(4.4 + k * 3);
      if (k === 1) {
        crearEstallido(0xffb547, 450, 6); crearFragmentos();
        raiz.visible = false; haz.visible = false; cambiar('roto');
      }
    } else if (modo === 'escape') {
      const v = anchoVisible();
      if (t > esc.sig) saltarAuto();
      esc.base.lerp(esc.objetivo, 1 - Math.exp(-dt * (5 + esc.nivel * 3)));
      raiz.position.set(esc.base.x + Math.sin(t * 2.1) * 0.25, esc.base.y + Math.sin(t * 2.9) * 0.2, 0);
      raiz.position.x = clamp(raiz.position.x, -v.w / 2 + 0.6, v.w / 2 - 0.6);
      raiz.rotation.y += dt * 1.5; raiz.rotation.z = Math.sin(t * 8) * 0.15;
      setEmisivo(0.6 + Math.sin(t * 6) * 0.4);
    } else if (modo === 'captura') {
      const k = clamp(tModo / 0.6, 0, 1);
      raiz.rotation.y += dt * 25; raiz.scale.setScalar(0.62 * (1 - k)); setEmisivo(3 + k * 5);
      if (k === 1) { raiz.visible = false; cambiar('roto'); }
    }
    if (estallido) {
      estallido.vida -= dt;
      const a = estallido.obj.geometry.attributes.position;
      for (let i = 0; i < estallido.vel.length; i++) { const v = estallido.vel[i]; v.y -= 4 * dt; v.multiplyScalar(0.985); a.setXYZ(i, a.getX(i) + v.x * dt, a.getY(i) + v.y * dt, a.getZ(i) + v.z * dt); }
      a.needsUpdate = true; estallido.obj.material.opacity = clamp(estallido.vida / 1.6, 0, 1);
      if (estallido.vida <= 0) { scene.remove(estallido.obj); estallido = null; }
    }
    if (fragmentos.length) {
      fragmentos.forEach((f) => { f.v.y -= 9 * dt; f.m.position.addScaledVector(f.v, dt); f.m.rotation.x += f.r.x * dt; f.m.rotation.y += f.r.y * dt; });
      if (fragmentos[0].m.position.y < -8) { fragmentos.forEach((f) => scene.remove(f.m)); fragmentos = []; }
    }
    renderer.render(scene, cam);
  }

  function cambiar(m) { modo = m; tModo = 0; }
  function saltar(nivel) {
    esc.nivel = nivel;
    const v = anchoVisible(); let x, y, tries = 0;
    do { x = (Math.random() - 0.5) * (v.w - 1.4); y = (Math.random() - 0.5) * (v.h * 0.55); tries++; }
    while (tries < 20 && Math.hypot(x - esc.base.x, y - esc.base.y) < 1.2);
    esc.objetivo.set(x, y, 0);
    esc.sig = clock.elapsedTime + 3.2 - nivel * 0.8;
  }
  function saltarAuto() { saltar(esc.nivel); Sonido.whoosh(); }

  return {
    init,
    mostrar(hex) {
      if (!modeloGLB) construirHuevo(hex); else setEmisivo(0);
      raiz.visible = pad.visible = haz.visible = chispas.visible = true;
      raiz.position.set(0, 0.1, 0); raiz.rotation.set(0, 0, 0); raiz.scale.setScalar(0.001); brillo.scale.setScalar(4.4);
      setEmisivo(0); cambiar('aparecer');
    },
    romper() { cambiar('romper'); },
    escape() {
      raiz.visible = true; pad.visible = haz.visible = chispas.visible = false;
      raiz.scale.setScalar(0.62); brillo.scale.setScalar(4.4);
      esc.base.set(0, 0, 0); raiz.position.set(0, 0, 0); saltar(0); cambiar('escape');
      crearEstallido(0x00e5ff, 200, 3);
    },
    saltar(n) { saltar(n); crearEstallido(0x00e5ff, 120, 2.5); },
    capturar() { crearEstallido(0x7ff9ff, 380, 4); cambiar('captura'); },
    posPantalla() { const v = raiz.position.clone().project(cam); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; },
    ocultar() { cambiar('oculto'); ocultarTodo(); },
    interactivo(fn) { alTocar = fn; $('#escena3d').classList.toggle('interactivo', !!fn); }
  };
})();

/* ================= PERSONAJE GUÍA ================= */
const Guia = {
  listo: false, _t: null, _ultimo: '', _hora: 0, _estado: '', _dir: 'der', _emocion: false,
  mostrar(si) { $('#guia').classList.toggle('oculto', !si || !CONFIG.guia.activo); },
  estado(e) { if (e === this._estado) return; this._estado = e; $('#guia').dataset.estado = e; },
  dir(d) { if (d === this._dir) return; this._dir = d; $('#guia').dataset.dir = d; },
  emocion(si) { this._emocion = si; },
  orientar(modo, plano) {
    if (modo === 'izq' || modo === 'vuelta') this.dir('izq'); else this.dir('der');
    if (this._emocion) this.estado('salta');
    else if (modo === 'frente') this.estado('camina');
    else if (modo === 'izq' || modo === 'der' || modo === 'vuelta') this.estado('senala');
    else this.estado('idle');
    if (plano && performance.now() - this._hora > 8000) this.decir('Levanta el celular, como para tomar una foto. 📱');
  },
  decir(txt, ms = 4000, ya = false) {
    if (!txt || !CONFIG.guia.activo) return;
    const ahora = performance.now();
    if (txt === this._ultimo && ahora - this._hora < 10000) return;
    if (!ya && this._hora && ahora - this._hora < 3200) { // no pisar el mensaje anterior
      clearTimeout(this._q); this._q = setTimeout(() => this.decir(txt, ms, true), 3200 - (ahora - this._hora)); return;
    }
    this._ultimo = txt; this._hora = ahora;
    const g = $('#guia-globo');
    $('#guia-texto').textContent = txt;
    g.classList.remove('on'); void g.offsetWidth; g.classList.add('on');
    if (Sonido.ctx) { Sonido.tono(1200, 0.07, { vol: 0.06, tipo: 'triangle' }); Sonido.tono(1650, 0.09, { vol: 0.06, tipo: 'triangle', cuando: 0.07 }); }
    clearTimeout(this._t); this._t = setTimeout(() => g.classList.remove('on'), ms);
  },
  callar() { clearTimeout(this._t); clearTimeout(this._q); $('#guia-globo').classList.remove('on'); }
};

/* ================= GUÍA DE DIRECCIÓN ================= */
let guiaEstado = '', ultimoNivel = '';
function guiar(rel) {
  const a = Math.abs(rel);
  let modo;
  if (!Brujula.disponible) modo = 'sin';
  else if (a <= 25) modo = 'frente';
  else if (a >= 150) modo = 'vuelta';
  else modo = rel > 0 ? 'der' : 'izq';
  // histéresis para no parpadear entre frente/giro
  if (guiaEstado === 'frente' && a <= 35 && Brujula.disponible) modo = 'frente';
  const plano = Brujula.disponible && Brujula.inclinacion < 35;
  $('#levanta').classList.toggle('oculto', !plano);
  $('#giro-izq').classList.toggle('oculto', !(modo === 'izq' || modo === 'vuelta'));
  $('#giro-der').classList.toggle('oculto', modo !== 'der');
  Guia.orientar(modo, plano);
  if (modo === guiaEstado) return;
  if (modo === 'frente' && guiaEstado && guiaEstado !== 'frente') { Sonido.tono && Sonido.ctx && Sonido.tono(1568, 0.12, { vol: 0.12 }); vibrar(40); }
  guiaEstado = modo;
  const T = {
    frente: ['⬆', '¡DE FRENTE! CAMINA'],
    der: ['↻', 'GIRA A LA DERECHA'],
    izq: ['↺', 'GIRA A LA IZQUIERDA'],
    vuelta: ['⤾', 'DA LA VUELTA'],
    sin: ['◎', 'SIGUE EL PULSO DEL RADAR']
  }[modo];
  $('#instr-ico').textContent = T[0]; $('#instr-txt').textContent = T[1];
  $('#instruccion').classList.toggle('frente', modo === 'frente');
  $('#flecha').classList.toggle('frente', modo === 'frente');
}
function ocultarGuia() {
  ['#giro-izq', '#giro-der', '#levanta'].forEach((q) => $(q).classList.add('oculto'));
  guiaEstado = '';
}

/* ================= FLUJO PRINCIPAL ================= */
let estado = 'inicio', objetivo = null, radarTimer = null, distActual = null;
let tendencia = { d: null, t: 0, txt: '' }, toquesEscape = 0;
const Sim = { activo: false, dist: 400, rumbo: 45 };

function datosObjetivo() {
  if (!objetivo) return null;
  if (Sim.activo) return { d: Sim.dist, b: Sim.rumbo };
  if (!Geo.ok) return null;
  return { d: distancia(Geo.lat, Geo.lng, objetivo.lat, objetivo.lng), b: rumbo(Geo.lat, Geo.lng, objetivo.lat, objetivo.lng) };
}

const NIVELES = [
  { max: 50, txt: '¡MUY CERCA!', color: '#ff3b5c', guia: '¡Está aquí cerquita! Camina despacio y mira a tu alrededor.' },
  { max: 120, txt: 'CALIENTE', color: '#ff7a3b', guia: '¡Caliente, caliente! Ya casi llegamos.' },
  { max: 250, txt: 'TIBIO', color: '#ffb547', guia: '¡Vamos bien! Ya se siente cerca.' },
  { max: Infinity, txt: 'FRÍO', color: '#4ab8ff', guia: 'Todavía está lejos. Sigue la flecha y yo te aviso.' }
];

function ciclo() {
  requestAnimationFrame(ciclo);
  actualizarDebug();
  if (estado !== 'navegando' && estado !== 'encuentro') return;
  const info = datosObjetivo();
  const r = Brujula.rumbo;
  $('#brujula').style.setProperty('--r', r.toFixed(1));
  if (!info) { distActual = null; return; }
  distActual = info.d;

  if (estado === 'encuentro') {
    if (!Sim.activo && info.d > CONFIG.radioSalida) volverANavegar();
    return;
  }
  const rel = ((info.b - r + 540) % 360) - 180;   // -180..180 (negativo = izquierda)
  $('#flecha').style.transform = `rotate(${rel}deg)`;
  guiar(rel);
  const norm = clamp(info.d / 400, 0.1, 0.9);
  const blip = $('#radar-blip'), rr = $('.radar').clientWidth / 2;
  blip.style.transform = `translate(${Math.sin(rad(rel)) * norm * rr}px, ${-Math.cos(rad(rel)) * norm * rr}px)`;

  const nv = NIVELES.find((n) => info.d <= n.max);
  const et = $('#prox-etiqueta');
  et.textContent = nv.txt; et.style.color = nv.color; et.style.textShadow = `0 0 14px ${nv.color}`;
  pintarMedidor(info.d, nv.color);
  $('.radar').classList.toggle('rapido', info.d < 120);
  if (nv.txt !== ultimoNivel) {
    const primero = !ultimoNivel; ultimoNivel = nv.txt;
    if (!primero) Guia.decir(nv.guia);
    Guia.emocion(info.d <= 50);
  }

  const ahora = performance.now();
  if (tendencia.d == null) tendencia = { d: info.d, t: ahora, txt: '' };
  else if (ahora - tendencia.t > 3000) {
    const dd = info.d - tendencia.d;
    const dir = dd > 4 ? 'baja' : dd < -4 ? 'sube' : 'igual';
    const td = $('#tendencia');
    td.className = 'tendencia' + (dir === 'igual' ? '' : ' ' + dir);
    td.innerHTML = dir === 'sube' ? '<span>▲</span> TE ACERCAS' : dir === 'baja' ? '<span>▼</span> TE ALEJAS' : '<span>●</span> ESTABLE';
    if (dir === 'baja' && tendencia.dir !== 'baja') Guia.decir('¡Uy! Nos estamos alejando. Da la vuelta y sigue la flecha.');
    else if (dir === 'sube' && tendencia.dir === 'baja') Guia.decir('¡Eso! Ahora sí vamos bien.');
    tendencia.dir = dir; tendencia.d = info.d; tendencia.t = ahora;
  }

  if (info.d <= CONFIG.radioActivacion) encuentro();
}

function pintarMedidor(d, color) {
  const m = $('#medidor'), n = d == null ? 0 : Math.max(1, Math.ceil((1 - clamp(d / 400, 0, 1)) * 10));
  m.style.setProperty('--nivel', color || '#4ab8ff');
  [...m.children].forEach((b, i) => b.classList.toggle('on', i < n));
  m.classList.toggle('max', n >= 9);
}

function radar() {
  clearTimeout(radarTimer);
  if (estado !== 'navegando') return;
  let intervalo = 2400, intens = 0;
  if (distActual != null && objetivo) {
    const k = clamp((distActual - CONFIG.radioActivacion) / (300 - CONFIG.radioActivacion), 0, 1);
    intervalo = 150 + k * 1850; intens = 1 - k;
    const b = $('#radar-blip'); b.classList.remove('pulso'); void b.offsetWidth; b.classList.add('pulso');
    if (distActual < 60) vibrar(25);
  } else if (!objetivo) { radarTimer = setTimeout(radar, 2000); return; }
  Sonido.bip(intens);
  radarTimer = setTimeout(radar, intervalo);
}

function navegar() {
  estado = 'navegando';
  objetivo = objetivoActual();
  tendencia = { d: null, t: 0, txt: '' };
  Escena.ocultar(); Escena.interactivo(null);
  mostrarPantalla('caceria');
  $('#navegacion').classList.remove('oculto'); $('#encuentro').classList.add('oculto');
  pintarHuevos($('#hud-huevos'));
  $('#caceria').dataset.modo = 'nav';
  ultimoNivel = ''; Guia.mostrar(true); Guia.estado('idle');
  if (!Guia.listo) { Guia.listo = true; Guia.decir(CONFIG.guia.saludo, 5000); }
  if (!objetivo) {
    ocultarGuia();
    $('#instr-ico').textContent = '★'; $('#instr-txt').textContent = 'COLECCIÓN AL DÍA';
    const et = $('#prox-etiqueta'); et.textContent = '¡COMPLETO!'; et.style.color = '#3dff9a';
    pintarMedidor(0, '#3dff9a');
    $('#tendencia').innerHTML = '<span>★</span> PRÓXIMAMENTE MÁS';
    $('#radar-blip').style.opacity = 0;
    Guia.decir('¡Colección al día! Pronto habrá más huevos por descubrir.', 6000);
  }
  radar();
}
function volverANavegar() {
  Voz.callar(); navegar();
}

function encuentro() {
  ocultarGuia();
  estado = 'encuentro'; clearTimeout(radarTimer);
  $('#calibrar').classList.add('oculto');
  Sonido.encontrado(); vibrar([80, 60, 80, 60, 200]); flash();
  $('#navegacion').classList.add('oculto'); $('#encuentro').classList.remove('oculto');
  $('#caceria').dataset.modo = 'enc';
  Guia.dir('der'); Guia.estado('salta'); Guia.decir('¡Lo encontraste! Tócalo para descubrir qué hay dentro.', 5000);
  const tit = $('#encuentro-titulo'); tit.textContent = '¡HUEVO DETECTADO!'; tit.classList.remove('alerta');
  $('#btn-descubrir').classList.remove('oculto'); $('#mira').classList.remove('oculto'); $('#contador-toques').classList.add('oculto');
  Escena.mostrar(objetivo.colorHuevo);
  Escena.interactivo((acierto) => { if (acierto) descubrir(); });
  setTimeout(() => { if (estado === 'encuentro') Voz.decir({ buffer: Sonido.buffers.encontrado ? 'encontrado' : null, texto: CONFIG.textoEncontrado }); }, 900);
}

async function descubrir() {
  if (estado !== 'encuentro') return;
  estado = 'rompiendo'; Voz.callar(); Guia.estado('idle'); Guia.callar();
  Escena.interactivo(null);
  $('#btn-descubrir').classList.add('oculto'); $('#mira').classList.add('oculto');
  $('#encuentro-titulo').textContent = 'ANALIZANDO ESPÉCIMEN…';
  Sonido.atenuarMusica(true);
  Escena.romper();
  for (let i = 1; i <= 4; i++) { Sonido.grieta(i); vibrar(40); await espera(400); }
  flash(); sacudir(); Sonido.explosion(); vibrar([200, 50, 300]);
  await espera(250); Sonido.rugido();
  await espera(650);
  revelar();
}

function revelar() {
  estado = 'revelacion';
  const d = objetivo.dino;
  mostrarPantalla('revelacion');
  const img = $('#dino-img'), vid = $('#dino-video'), falta = $('#media-falta');
  [img, vid, falta].forEach((e) => e.classList.remove('on'));
  if (d.video) {
    vid.src = d.video; vid.poster = d.imagen || ''; vid.loop = true; vid.muted = true; vid.classList.add('on');
    vid.onerror = () => { vid.classList.remove('on'); mostrarImagen(); };
    vid.play().catch(() => {});
  } else mostrarImagen();
  function mostrarImagen() {
    img.onload = () => img.classList.add('on');
    img.onerror = () => falta.classList.add('on');
    img.src = d.imagen;
    if (img.complete && img.naturalWidth) img.classList.add('on');
  }
  const h = $('#dino-nombre'); h.textContent = d.nombre; h.dataset.text = d.nombre;
  $('#dino-apodo').textContent = d.apodo || '';
  const cont = $('#dino-datos'); cont.innerHTML = '';
  d.datos.forEach(([k, v], i) => {
    const el = document.createElement('div'); el.className = 'dato'; el.style.animationDelay = (1.2 + i * 0.35) + 's';
    el.innerHTML = `<b>${k}</b><span>${v}</span>`; cont.appendChild(el);
  });
  $('#btn-continuar').classList.add('oculto');
  const glitch = setInterval(() => {
    if (estado !== 'revelacion') return clearInterval(glitch);
    const g = $('.media-glitch'); g.classList.remove('go'); void g.offsetWidth; g.classList.add('go');
  }, 3200);
  setTimeout(() => {
    Voz.decir({
      buffer: Sonido.buffers.narracion ? 'narracion' : null, texto: d.narracionTexto, ondas: $('#ondas'),
      onEnd: () => { if (estado === 'revelacion') { $('#btn-continuar').classList.remove('oculto'); Sonido.alarma(); } }
    });
  }, 1300);
}

function escapar() {
  if (estado !== 'revelacion') return;
  estado = 'escape'; Voz.callar(); toquesEscape = 0;
  try { $('#dino-video').pause(); } catch {}
  mostrarPantalla('caceria');
  $('#navegacion').classList.add('oculto'); $('#encuentro').classList.remove('oculto');
  const tit = $('#encuentro-titulo'); tit.innerHTML = '¡NO DEJES QUE SE ESCAPE!<br>¡CAPTÚRALO!'; tit.classList.add('alerta');
  $('#btn-descubrir').classList.add('oculto'); $('#mira').classList.add('oculto');
  const ct = $('#contador-toques'); ct.classList.remove('oculto'); ct.textContent = 'ENERGÍA DE CAPTURA  ▢ ▢ ▢';
  Sonido.alarma(); Sonido.atenuarMusica(false); flash();
  Voz.decir({ texto: '¡No dejes que se escape! ¡Captúralo!' });
  Escena.escape();
  $('#caceria').dataset.modo = 'enc';
  Guia.estado('salta'); setTimeout(() => Guia.decir('¡Rápido! Toca el huevo tres veces para atraparlo.', 4500), 1800);
  Escena.interactivo((acierto) => {
    if (estado !== 'escape') return;
    if (!acierto) { Sonido.fallo(); return; }
    toquesEscape++;
    ct.textContent = 'ENERGÍA DE CAPTURA  ' + '■ '.repeat(toquesEscape) + '▢ '.repeat(3 - toquesEscape);
    vibrar(60);
    if (toquesEscape < 3) {
      Sonido.zap(); Sonido.whoosh(); sacudir();
      toast(toquesEscape === 1 ? '¡SE MUEVE! ¡OTRA VEZ!' : '¡CASI! ¡UNA MÁS!');
      Guia.decir(toquesEscape === 1 ? '¡Se movió! ¡Otra vez!' : '¡Casi! ¡Una más!', 2200);
      Escena.saltar(toquesEscape);
    } else capturar();
  });
}

function capturar() {
  estado = 'captura'; Escena.interactivo(null);
  const pos = Escena.posPantalla();
  Escena.capturar(); Sonido.captura(); flash(); vibrar([100, 50, 100, 50, 300]);
  $('#encuentro-titulo').textContent = '¡CAPTURADO!';
  const slot = [...document.querySelectorAll('#hud-huevos .hud-huevo')].find((s) => s.dataset.id === objetivo.id);
  const f = document.createElement('div'); f.className = 'fantasma'; f.innerHTML = SVG_HUEVO;
  f.style.setProperty('--color', objetivo.colorHuevo);
  f.style.left = pos.x + 'px'; f.style.top = pos.y + 'px';
  document.body.appendChild(f);
  setTimeout(() => {
    if (slot) { const r = slot.getBoundingClientRect(); f.style.left = (r.left + r.width / 2) + 'px'; f.style.top = (r.top + r.height / 2) + 'px'; }
    if (slot) { const r = slot.getBoundingClientRect(); f.style.width = r.width + 'px'; f.style.height = r.height + 'px'; }
  }, 650);
  setTimeout(() => {
    f.remove();
    Progreso.add(objetivo.id);
    if (slot) { slot.classList.remove('objetivo'); slot.classList.add('ok'); }
    actualizarCuenta(true);
    Guia.estado('feliz'); Guia.decir('¡Lo atrapamos! ¡Somos un gran equipo!', 3500);
    Sonido.encender(); vibrar(120);
  }, 1600);
  setTimeout(completado, 3000);
}

function completado() {
  estado = 'completado';
  const total = CONFIG.totalHuevos, n = Progreso.get().length;
  $('#completado-titulo').textContent = `¡${objetivo.dino.nombre.split(' ')[0] === 'TYRANNOSAURUS' ? 'T-REX' : objetivo.dino.nombre} CAPTURADO!`;
  $('#completado-texto').textContent = `Huevo ${n} de ${total} asegurado.`;
  pintarHuevos($('#completado-huevos'));
  mostrarPantalla('completado');
  Voz.decir({ texto: `¡Excelente! Llevas ${n} de ${total} huevos.` });
}

/* ================= PANTALLA COMPLETA ================= */
const PantallaCompleta = {
  soportada() { const e = document.documentElement; return !!(e.requestFullscreen || e.webkitRequestFullscreen); },
  activa() { return !!(document.fullscreenElement || document.webkitFullscreenElement); },
  entrar() {
    const e = document.documentElement;
    try {
      const p = e.requestFullscreen ? e.requestFullscreen({ navigationUI: 'hide' }) : e.webkitRequestFullscreen && e.webkitRequestFullscreen();
      Promise.resolve(p).then(() => { try { screen.orientation?.lock?.('portrait').catch(() => {}); } catch {} }).catch(() => {});
    } catch {}
  },
  salir() {
    try { const p = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen && document.webkitExitFullscreen(); Promise.resolve(p).catch(() => {}); } catch {}
  },
  alternar() { this.activa() ? this.salir() : this.entrar(); },
  actualizar() { $('#btn-pantalla').classList.toggle('activa', this.activa()); }
};
['fullscreenchange', 'webkitfullscreenchange'].forEach((ev) => document.addEventListener(ev, () => PantallaCompleta.actualizar()));
if (!PantallaCompleta.soportada()) $('#btn-pantalla').classList.add('oculto'); // iPhone no lo permite

/* ================= INICIO ================= */
async function iniciar() {
  const btn = $('#btn-iniciar');
  if (btn.disabled) return; btn.disabled = true;
  PantallaCompleta.entrar(); // debe pedirse dentro del toque
  // 1) Permiso de brújula en iOS: debe pedirse dentro del toque
  let pOri = Promise.resolve();
  try { if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) pOri = DeviceOrientationEvent.requestPermission().catch(() => {}); } catch {}
  // 2) Audio y voz (desbloqueo con gesto)
  Sonido.init(); Voz.init();
  Sonido.splash();
  btn.classList.add('oculto');
  // 3) Cámara, GPS, brújula
  const pCam = navigator.mediaDevices?.getUserMedia
    ? navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then((s) => { const v = $('#camara'); v.srcObject = s; v.play().catch(() => {}); v.classList.add('on'); document.body.classList.add('cam'); })
      .catch(() => {})
    : Promise.resolve();
  Geo.iniciar();
  pOri.then(() => Brujula.iniciar());
  pedirWakeLock();
  // 4) Cargas opcionales
  const o = objetivoActual();
  const cargas = [Sonido.cargar('rugido', CONFIG.sfx.rugido), Sonido.cargar('encontrado', CONFIG.sfx.encontrado), Sonido.cargar('musica', CONFIG.sfx.musica)];
  if (o?.dino?.narracionAudio) cargas.push(Sonido.cargar('narracion', o.dino.narracionAudio));
  if (o?.dino?.imagen) { const im = new Image(); im.src = o.dino.imagen; }
  // 5) Secuencia de arranque
  const pasos = ['INICIALIZANDO SENSORES…', 'ENLAZANDO SATÉLITES GPS…', 'CALIBRANDO BRÚJULA…', 'CARGANDO MOTOR HOLOGRÁFICO…', 'SISTEMA EN LÍNEA'];
  for (let i = 0; i < pasos.length; i++) {
    $('#boot-texto').textContent = pasos[i];
    $('#boot-progreso').style.width = ((i + 1) / pasos.length * 100) + '%';
    Sonido.click();
    await espera(520);
  }
  await Promise.race([Promise.all([pCam, ...cargas]), espera(2500)]);
  Sonido.iniciarMusica();
  $('#btn-musica').classList.toggle('mute', !Sonido.musicaOn);
  setTimeout(() => { if (estado === 'navegando' && !Brujula.disponible) toast('BRÚJULA NO DISPONIBLE: GUÍATE POR EL PULSO', 3000); }, 4000);
  navegar();
}

let wakeLock = null;
async function pedirWakeLock() { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => {
  if (!Sonido.ctx) return;
  if (document.hidden) Sonido.ctx.suspend(); else { Sonido.ctx.resume(); pedirWakeLock(); }
});

/* ================= MODO DEMO ================= */
function activarToquesSecretos(el) {
  let n = 0, t = 0;
  el.addEventListener('click', () => {
    const ahora = Date.now(); n = ahora - t < 600 ? n + 1 : 1; t = ahora;
    if (n >= 5) { n = 0; $('#modal-demo').classList.add('on'); }
  });
}
function actualizarDebug() {
  if (!$('#modal-demo').classList.contains('on')) return;
  const info = datosObjetivo();
  $('#demo-debug').textContent =
    `estado: ${estado}\nobjetivo: ${objetivo ? objetivo.id : '—'}\n` +
    `GPS: ${Geo.ok ? Geo.lat.toFixed(6) + ', ' + Geo.lng.toFixed(6) : 'sin fijar'}  ±${Geo.acc ? Geo.acc.toFixed(0) : '?'} m\n` +
    `rumbo: ${Brujula.disponible ? Brujula.rumbo.toFixed(0) + '°' : 'no disponible'}\n` +
    `distancia: ${info ? info.d.toFixed(1) + ' m' : '—'}${Sim.activo ? ' (simulada)' : ''}`;
}
function demoFijar(dist) {
  const p = objetivoActual();
  if (!p) return toast('NO HAY HUEVO PENDIENTE');
  if (!Geo.ok) return toast('AÚN SIN SEÑAL GPS');
  const [la, ln] = dist ? destino(Geo.lat, Geo.lng, Brujula.rumbo, dist) : [Geo.lat, Geo.lng];
  p.lat = la; p.lng = ln; guardarOverride(p);
  Sim.activo = false; $('#demo-dist-val').textContent = 'apagado';
  toast(dist ? `HUEVO FIJADO A ${dist} M AL FRENTE` : 'HUEVO FIJADO AQUÍ');
}

/* ====== Presión larga sobre el logo: ocultar huevo cerca (demo) ====== */
function activarPresionLarga(el) {
  let tm = null;
  const cancelar = () => { clearTimeout(tm); tm = null; el.classList.remove('cargando'); };
  el.addEventListener('pointerdown', () => {
    if (estado !== 'navegando') return;
    el.style.setProperty('--dur', CONFIG.demoPresion + 'ms');
    el.classList.add('cargando'); Sonido.click();
    tm = setTimeout(() => { tm = null; el.classList.remove('cargando'); ocultarHuevoCerca(); }, CONFIG.demoPresion);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => el.addEventListener(ev, cancelar));
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
function ocultarHuevoCerca() {
  if (!Geo.ok) { Sonido.fallo(); return toast('ESPERA LA SEÑAL GPS'); }
  let p = objetivoActual();
  if (!p) { // si ya se capturó todo, se libera el primero para repetir la demo
    p = CONFIG.puntos.find((x) => x.activo && x.dino); if (!p) return;
    try { localStorage.setItem(LS_PROG, JSON.stringify(Progreso.get().filter((id) => id !== p.id))); } catch {}
  }
  const brg = Brujula.disponible ? Brujula.rumbo : Math.random() * 360;
  [p.lat, p.lng] = destino(Geo.lat, Geo.lng, brg, CONFIG.demoDistancia);
  guardarOverride(p);
  Sim.activo = false; $('#demo-dist-val').textContent = 'apagado';
  vibrar([60, 40, 60]); Sonido.encontrado(); flash();
  toast(Geo.debil ? 'HUEVO OCULTO · SEÑAL GPS DÉBIL' : 'HUEVO OCULTO CERCA · ¡BÚSCALO!', 2800);
  navegar();
}

/* ================= EVENTOS ================= */
aplicarOverrides();
$('#guia-nombre').textContent = CONFIG.guia.nombre.toUpperCase();
Escena.init();
pintarHuevos($('#hud-huevos'));
$('#btn-iniciar').addEventListener('click', iniciar);
$('#btn-descubrir').addEventListener('click', descubrir);
$('#btn-continuar').addEventListener('click', escapar);
$('#btn-pantalla').addEventListener('click', () => { Sonido.click(); PantallaCompleta.alternar(); });
$('#btn-seguir').addEventListener('click', () => { Sonido.click(); navegar(); });
$('#btn-musica').addEventListener('click', (e) => { const on = Sonido.alternarMusica(); e.currentTarget.classList.toggle('mute', !on); toast(on ? 'MÚSICA ACTIVADA' : 'MÚSICA SILENCIADA'); });
document.querySelectorAll('[data-abrir]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); $('#' + a.dataset.abrir).classList.add('on'); }));
document.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', () => b.closest('.modal').classList.remove('on')));
activarToquesSecretos($('#logo-anillo')); activarToquesSecretos($('#hud-marca'));
activarPresionLarga($('#hud-marca'));
$('#demo-aqui').addEventListener('click', () => demoFijar(0));
$('#demo-dist').addEventListener('input', (e) => { Sim.activo = true; Sim.dist = +e.target.value; $('#demo-dist-val').textContent = Sim.dist + ' m'; });
$('#demo-sim-off').addEventListener('click', () => { Sim.activo = false; $('#demo-dist-val').textContent = 'apagado'; });
$('#demo-saltar').addEventListener('click', () => {
  $('#modal-demo').classList.remove('on');
  if (estado === 'navegando' && objetivo) { Sim.activo = true; Sim.dist = 0; encuentro(); }
});
$('#demo-reset').addEventListener('click', () => { Progreso.reset(); location.reload(); });

// Botón extra en el panel demo: fijar 40 m al frente
const b40 = document.createElement('button'); b40.className = 'btn-demo'; b40.textContent = '🎯 Fijar huevo 40 m al frente';
b40.addEventListener('click', () => demoFijar(40));
$('#demo-aqui').after(b40);

ciclo();
