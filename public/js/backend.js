// One interface, two implementations: LocalBackend (localStorage) and FirebaseBackend (Auth + Realtime Database).
// db: get, set, update, remove, transaction(path, fn), on(path, cb) -> unsubscribe
// auth: user {uid,name}, signUp, signIn, guest, google, signOut, onChange(cb)
import { firebaseConfig, FIREBASE_SDK } from './config.js';

const clone = v => v === undefined || v === null ? null : JSON.parse(JSON.stringify(v));
export const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');

class LocalBackend {
  mode = 'local';
  KEY = 'sudoku-online-db';
  listeners = new Set();
  constructor() {
    addEventListener('storage', e => { if (e.key === this.KEY) this.emit(); });
    try { this.user = JSON.parse(sessionStorage.getItem('so-user') || localStorage.getItem('so-user')); } catch { this.user = null; }
  }
  now() { return Date.now(); }
  load() { try { return JSON.parse(localStorage.getItem(this.KEY)) || {}; } catch { return {}; } }
  read(tree, path) { return clone(path.split('/').reduce((n, k) => n?.[k], tree)); }
  write(tree, path, value) {
    const keys = path.split('/'), last = keys.pop();
    let n = tree;
    for (const k of keys) { if (typeof n[k] !== 'object' || n[k] === null) n[k] = {}; n = n[k]; }
    if (value === null || value === undefined) delete n[last]; else n[last] = clone(value);
  }
  emit() {
    const tree = this.load();
    for (const l of this.listeners) {
      const v = this.read(tree, l.path), s = JSON.stringify(v);
      if (s !== l.last) { l.last = s; l.cb(v); }
    }
  }
  lock(fn) { return navigator.locks ? navigator.locks.request(this.KEY, fn) : Promise.resolve().then(fn); }
  mutate(fn) {
    return this.lock(() => {
      const tree = this.load(), out = fn(tree);
      localStorage.setItem(this.KEY, JSON.stringify(tree));
      return out;
    }).then(out => { this.emit(); return out; });
  }
  async get(path) { return this.read(this.load(), path); }
  set(path, v) { return this.mutate(t => this.write(t, path, v)); }
  update(path, obj) { return this.mutate(t => { for (const [k, v] of Object.entries(obj)) this.write(t, `${path}/${k}`, v); }); }
  remove(path) { return this.set(path, null); }
  transaction(path, fn) {
    return this.mutate(t => {
      const next = fn(this.read(t, path));
      if (next === undefined) return { committed: false, value: this.read(t, path) };
      this.write(t, path, next);
      return { committed: true, value: clone(next) };
    });
  }
  on(path, cb) {
    const l = { path, cb, last: undefined };
    this.listeners.add(l);
    queueMicrotask(() => { if (this.listeners.has(l) && l.last === undefined) { const v = this.read(this.load(), path); l.last = JSON.stringify(v); cb(v); } });
    return () => this.listeners.delete(l);
  }

  // Local accounts only keep separate profiles on one device; they are not real security.
  async hash(s) {
    if (!crypto.subtle) return 'plain:' + btoa(encodeURIComponent(s));
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), b => b.toString(16).padStart(2, '0')).join('');
  }
  setUser(u) {
    this.user = u;
    for (const s of [sessionStorage, localStorage]) u ? s.setItem('so-user', JSON.stringify(u)) : s.removeItem('so-user');
    this.cb?.(u);
  }
  onChange(cb) { this.cb = cb; cb(this.user); }
  async signUp(email, password, name) {
    const key = await this.hash(email.toLowerCase());
    if (await this.get(`accounts/${key}`)) throw new Error('That email is already registered.');
    const uid = randomId();
    await this.set(`accounts/${key}`, { uid, name, pass: await this.hash(password) });
    this.setUser({ uid, name });
  }
  async signIn(email, password) {
    const a = await this.get(`accounts/${await this.hash(email.toLowerCase())}`);
    if (!a || a.pass !== await this.hash(password)) throw new Error('Wrong email or password.');
    this.setUser({ uid: a.uid, name: a.name });
  }
  async guest(name) { this.setUser({ uid: randomId(), name, guest: true }); }
  async google() { throw new Error('Google sign-in needs Firebase. See README.md.'); }
  async signOut() { this.setUser(null); }
}

class FirebaseBackend {
  mode = 'firebase';
  offset = 0;
  async init() {
    const [app, auth, db] = await Promise.all(['app', 'auth', 'database'].map(m => import(`${FIREBASE_SDK}/firebase-${m}.js`)));
    this.A = auth; this.D = db;
    const a = app.initializeApp(firebaseConfig);
    this.auth = auth.getAuth(a);
    this.rtdb = db.getDatabase(a);
    db.onValue(db.ref(this.rtdb, '.info/serverTimeOffset'), s => { this.offset = s.val() || 0; });
  }
  now() { return Date.now() + this.offset; }
  ref(p) { return this.D.ref(this.rtdb, p); }
  async get(p) { return (await this.D.get(this.ref(p))).val(); }
  set(p, v) { return this.D.set(this.ref(p), v); }
  update(p, o) { return this.D.update(this.ref(p), o); }
  remove(p) { return this.D.remove(this.ref(p)); }
  async transaction(p, fn) {
    const r = await this.D.runTransaction(this.ref(p), fn, { applyLocally: false });
    return { committed: r.committed, value: r.snapshot.val() };
  }
  on(p, cb) { return this.D.onValue(this.ref(p), s => cb(s.val()), e => console.warn(p, e.message)); }
  toUser(u) { return u && { uid: u.uid, name: u.displayName || this.pendingName || 'Player' + u.uid.slice(0, 4), guest: u.isAnonymous }; }
  onChange(cb) {
    this.cb = cb;
    this.A.onAuthStateChanged(this.auth, u => { if (this.busy) return; this.user = this.toUser(u); cb(this.user); });
  }
  // Holds back the auth listener until the display name has been saved.
  async withName(name, fn) {
    this.busy = true; this.pendingName = name;
    try { const { user } = await fn(); if (name) await this.A.updateProfile(user, { displayName: name }); }
    finally { this.busy = false; }
    this.user = this.toUser(this.auth.currentUser);
    this.cb(this.user);
  }
  signUp(e, p, n) { return this.withName(n, () => this.A.createUserWithEmailAndPassword(this.auth, e, p)); }
  signIn(e, p) { return this.withName(null, () => this.A.signInWithEmailAndPassword(this.auth, e, p)); }
  guest(n) { return this.withName(n, () => this.A.signInAnonymously(this.auth)); }
  google() { return this.withName(null, () => this.A.signInWithPopup(this.auth, new this.A.GoogleAuthProvider())); }
  signOut() { return this.A.signOut(this.auth); }
}

export async function createBackend() {
  if (!firebaseConfig) return new LocalBackend();
  const b = new FirebaseBackend();
  await b.init();
  return b;
}
