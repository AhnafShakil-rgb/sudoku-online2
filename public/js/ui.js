export const $ = (s, r = document) => r.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const clock = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const settings = { theme: 'dark', sound: true, check: true, ...(() => { try { return JSON.parse(localStorage.getItem('so-settings')) || {}; } catch { return {}; } })() };
export const saveSettings = () => { localStorage.setItem('so-settings', JSON.stringify(settings)); document.body.classList.toggle('light', settings.theme === 'light'); };

let audio;
export function beep(freq = 440, ms = 70) {
  if (!settings.sound) return;
  try {
    audio ||= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq; g.gain.value = 0.05; o.connect(g).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + ms / 1000);
  } catch { /* sound is optional */ }
}
export function toast(msg) {
  const d = document.createElement('div');
  d.textContent = msg; $('#toast').append(d);
  setTimeout(() => d.remove(), 3500);
}
// actions: [[label, handler, className]]; every button closes the dialog first
export function modal(title, html, actions = [['Close']]) {
  const m = $('#modal');
  m.innerHTML = `<div role="dialog"><h2>${esc(title)}</h2>${html}<div class="row"></div></div>`;
  for (const [label, fn, cls] of actions) {
    const b = document.createElement('button');
    b.textContent = label; b.className = cls || '';
    b.onclick = () => { m.hidden = true; fn?.(); };
    $('.row', m).append(b);
  }
  m.hidden = false;
}
export const closeModal = () => { $('#modal').hidden = true; };
