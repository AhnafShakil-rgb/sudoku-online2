import { createBackend, randomId } from './backend.js';
import { generate, findSingle, seeded, toBoard, UNITS, DIFFICULTIES } from './engine.js';
import { Board } from './board.js';
import { $, esc, clock, dayKey, settings, saveSettings, beep, toast, modal, closeModal } from './ui.js';

let db, user, profile;
let cleanups = [];          // run when leaving a screen
let globalSubs = [];        // run when signing out
let viewId = 0;
const main = $('#main');
const onLeave = f => cleanups.push(f);
const every = (ms, f) => { const t = setInterval(f, ms); onLeave(() => clearInterval(t)); };
const later = (ms, f) => { const t = setTimeout(f, ms); onLeave(() => clearTimeout(t)); };
const go = h => { if (location.hash === h) route(); else location.hash = h; };
const DIFFS = Object.keys(DIFFICULTIES);
const cap = s => s[0].toUpperCase() + s.slice(1);
const options = (list, sel) => list.map(([v, l]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${l}</option>`).join('');
const diffSelect = (id, sel = 'medium') => `<select id="${id}">${options(DIFFS.map(d => [d, cap(d)]), sel)}</select>`;
const timeSelect = id => `<select id="${id}">${options([['3', '3 min'], ['5', '5 min'], ['10', '10 min'], ['20', '20 min']], '10')}</select>`;
const run = f => async (...a) => { try { await f(...a); } catch (e) { console.warn(e); toast(e.message || 'Something went wrong'); } };
const click = (sel, f) => { const el = $(sel); if (el) el.onclick = run(f); };

/* ---------- profile ---------- */
const blank = name => ({ name, rating: 1200, wins: 0, losses: 0, draws: 0, solved: 0, rushBest: 0, streak: 0 });
async function publishProfile() {
  const { name, rating, wins, losses, draws, solved, rushBest } = profile;
  await db.set(`leaderboard/${user.uid}`, { name, rating, wins, losses, draws, solved, rushBest });
}
async function changeProfile(fn) {
  const r = await db.transaction(`users/${user.uid}`, v => { const p = { ...blank(user.name), ...(v || {}) }; return fn(p) === false ? undefined : p; });
  if (r.committed) { profile = r.value; await publishProfile(); drawNav(); }
  return r.committed;
}
async function loadProfile() {
  profile = { ...blank(user.name), ...(await db.get(`users/${user.uid}`)) };
  await changeProfile(() => true);
  // usernames are unique so that friends can be found by name
  const claim = n => db.transaction(`names/${nameKey(n)}`, v => v && v !== user.uid ? undefined : user.uid);
  if (!(await claim(profile.name)).committed) {
    const name = `${profile.name.slice(0, 15)}-${user.uid.slice(0, 4)}`;
    await claim(name);
    await changeProfile(p => { p.name = name; });
    toast(`That username is taken. You are ${name}.`);
  }
}
const nameKey = n => encodeURIComponent(n.trim().toLowerCase()).replace(/\./g, '%2E');
const addHistory = (id, rec) => db.set(`users/${user.uid}/history/${id}`, rec);

/* ---------- navigation ---------- */
const PAGES = [['home', 'Home'], ['play', 'Play'], ['daily', 'Daily puzzle'], ['rush', 'Puzzle Rush'], ['learn', 'Learn'], ['watch', 'Watch'], ['friends', 'Friends'], ['leaderboard', 'Leaderboard'], ['history', 'Game review'], ['settings', 'Settings']];
function drawNav() {
  const nav = $('#nav');
  nav.hidden = !user;
  if (!user) return;
  const at = location.hash.slice(2).split('/')[0] || 'home';
  nav.innerHTML = `<div class="logo">Sudoku Online</div>${PAGES.map(([p, l]) => `<a href="#/${p}" class="${p === at ? 'on' : ''}">${l}</a>`).join('')}
    <div class="me">${esc(profile?.name)} · ${profile?.rating ?? ''}<br>${db.mode === 'local' ? 'Local mode' : 'Online'}</div>`;
}
async function route() {
  cleanups.splice(0).forEach(f => f());
  closeModal();
  const id = ++viewId;
  if (!user) return authView();
  const [page = 'home', arg] = location.hash.slice(2).split('/');
  drawNav();
  const views = { home, play, solo, bot, online, game: onlineGame, wait, daily, rush, learn, watch, friends, leaderboard, history, review, settings: settingsView };
  try { await (views[page] || home)(arg, () => id === viewId); }
  catch (e) { console.error(e); main.innerHTML = `<div class="card">Could not load this page: ${esc(e.message)}</div>`; }
}

/* ---------- sign in ---------- */
function authView() {
  drawNav();
  main.innerHTML = `<div style="max-width:380px;margin:6vh auto"><h1>Sudoku Online</h1>
    <form class="card" id="auth"><h2>Sign in or register</h2>
      <p><input id="name" placeholder="Username (to register)" maxlength="20" style="width:100%"></p>
      <p><input id="email" type="email" placeholder="Email" style="width:100%"></p>
      <p><input id="pass" type="password" placeholder="Password (6+ characters)" style="width:100%"></p>
      <div class="row"><button class="primary" id="signin">Sign in</button><button type="button" id="signup">Register</button></div>
      <div class="row"><button type="button" id="guest">Play as guest</button><button type="button" id="google">Sign in with Google</button></div>
      ${db.mode === 'local' ? '<p class="muted">Local mode: accounts and games stay in this browser.</p>' : ''}</form></div>`;
  const val = id => $('#' + id).value.trim();
  const need = () => { if (!/^\S+@\S+\.\S+$/.test(val('email'))) throw new Error('Enter a valid email.'); if ($('#pass').value.length < 6) throw new Error('Password needs 6+ characters.'); };
  const validName = n => { if (n.length < 2) throw new Error('Enter a username (2+ characters).'); return n; };
  $('#auth').onsubmit = run(async e => { e.preventDefault(); need(); await db.signIn(val('email'), $('#pass').value); });
  click('#signup', async () => { const n = validName(val('name')); need(); await db.signUp(val('email'), $('#pass').value, n); });
  click('#guest', () => db.guest(val('name') ? validName(val('name')) : 'Guest' + Math.floor(1000 + Math.random() * 9000)));
  click('#google', () => db.google());
}

/* ---------- home / play ---------- */
function home() {
  const p = profile;
  main.innerHTML = `<h1>Welcome, ${esc(p.name)}</h1>
  <div class="cards">
    ${[['Rating', p.rating], ['Won / Lost / Drawn', `${p.wins} / ${p.losses} / ${p.draws}`], ['Puzzles solved', p.solved], ['Rush best', p.rushBest], ['Daily streak', p.streak]].map(([a, b]) => `<div class="card"><div class="muted">${a}</div><div class="stat">${b}</div></div>`).join('')}
  </div>
  <div class="cards">
    ${[['#/play', 'Play', 'Solo, bots, rated races, friends'], ['#/daily', 'Daily puzzle', 'Same puzzle for everyone today'], ['#/rush', 'Puzzle Rush', 'Find as many squares as you can'], ['#/learn', 'Learn', 'Techniques with practice']].map(([h, t, d]) => `<a class="card btn" href="${h}"><h2>${t}</h2><span class="muted">${d}</span></a>`).join('')}
  </div>`;
}
function play() {
  const saved = savedSolo();
  main.innerHTML = `<h1>Play</h1><div class="cards">
    <div class="card"><h2>Rated match</h2><p class="muted">Race another player on the same puzzle.</p><div class="row">${diffSelect('qd')}${timeSelect('qt')}</div><button class="primary" id="quick">Find opponent</button></div>
    <div class="card"><h2>Play a friend</h2><div class="row">${diffSelect('fd')}${timeSelect('ft')}</div><button class="primary" id="create">Create invite code</button>
      <div class="row"><input id="code" placeholder="Invite code" size="12"><button id="join">Join</button></div></div>
    <div class="card"><h2>Play a bot</h2><p class="muted">Unrated.</p><div class="row">${diffSelect('bd')}<select id="bl">${options(Object.entries(BOTS).map(([k, b]) => [k, b.name]), 'casey')}</select></div><button class="primary" id="botgo">Start</button></div>
    <div class="card"><h2>Solo</h2><div class="row">${diffSelect('sd')}</div><div class="row"><button class="primary" id="solo">New game</button>${saved ? `<button id="resume">Continue ${saved.difficulty} game</button>` : ''}</div></div>
  </div>`;
  click('#quick', () => go(`#/online/${$('#qd').value}-${$('#qt').value}`));
  click('#create', async () => { const id = await createGame($('#fd').value, +$('#ft').value, false); go(`#/wait/${id}`); });
  click('#join', () => joinGame($('#code').value.trim().toLowerCase()));
  click('#botgo', () => go(`#/bot/${$('#bd').value}-${$('#bl').value}`));
  click('#solo', () => { localStorage.removeItem(soloKey()); go(`#/solo/${$('#sd').value}`); });
  click('#resume', () => go(`#/solo/${saved.difficulty}`));
}

/* ---------- offline game screen: solo, daily, bot ---------- */
const soloKey = () => `so-solo-${user.uid}`;
const savedSolo = () => { try { return JSON.parse(localStorage.getItem(soloKey())); } catch { return null; } };
const gameLayout = (title, side) => `<h1>${title}</h1><div class="game"><div class="boardwrap"><div id="board"></div><div class="cover" id="cover" hidden></div></div><div class="side">${side}</div></div>`;

function localGame({ title, data, saveKey, bot, onWin }) {
  const saved = saveKey && JSON.parse(localStorage.getItem(saveKey) || 'null');
  const g = saved?.puzzle ? saved : { ...data, mistakes: 0, hints: 0, elapsed: 0, moves: [], id: randomId() };
  let done = false, paused = false, botFilled = 0, last = Date.now();
  main.innerHTML = gameLayout(title, `<div class="card"><div class="stat" id="time">0:00</div><div id="info" class="muted"></div></div>
    ${bot ? `<div class="card"><div>You</div><div class="bar"><i id="mybar"></i></div><div>${bot.name} (bot)</div><div class="bar"><i id="botbar"></i></div></div>` : ''}
    <div class="card"><div class="row"><button id="undo">Undo</button><button id="erase">Erase</button><button id="notes">Notes: off</button></div>
    <div class="row">${bot ? '' : '<button id="hint">Hint</button><button id="pause">Pause</button>'}<button id="restart">Restart</button><button id="quit" class="danger">${bot ? 'Resign' : 'Quit'}</button></div>
    <p class="muted" id="hinttext">Keys: 1–9, arrows, N notes, U undo, Backspace erase.</p></div>`);
  const board = new Board($('#board'), g.puzzle, g.solution, {
    check: settings.check || !!bot, undo: true,
    onNotes: on => { $('#notes').textContent = `Notes: ${on ? 'on' : 'off'}`; $('#notes').classList.toggle('on', on); },
    onMove: (i, d, ok) => {
      g.moves.push([i, d, g.elapsed, ok ? 1 : 0]);
      if (d && !ok && (settings.check || bot)) { g.mistakes++; beep(160, 150); } else if (d) beep(520);
    },
    onChange: () => { update(); persist(); if (board.solved()) finish('win'); else if (g.mistakes >= 3) finish('mistakes'); },
  });
  if (saved?.board) board.restore(saved.board);
  onLeave(() => { board.destroy(); persist(); });

  function persist() { if (saveKey && !done) localStorage.setItem(saveKey, JSON.stringify({ ...g, board: board.state() })); }
  function update() {
    $('#time').textContent = clock(g.elapsed);
    $('#info').textContent = `${cap(g.difficulty)} · Mistakes ${g.mistakes}/3 · Hints ${g.hints}`;
    if (bot) {
      $('#mybar').style.width = `${100 * board.progress() / board.empties()}%`;
      $('#botbar').style.width = `${100 * botFilled / board.empties()}%`;
    }
  }
  const finish = run(async outcome => {
    if (done) return;
    done = true; board.locked = true;
    if (saveKey) localStorage.removeItem(saveKey);
    const win = outcome === 'win';
    beep(win ? 880 : 200, 300);
    await addHistory(g.id, { type: bot ? 'bot' : 'solo', opponent: bot?.name || '', title, difficulty: g.difficulty, result: win ? 'win' : 'loss', time: g.elapsed, mistakes: g.mistakes, hints: g.hints, puzzle: g.puzzle, solution: g.solution, moves: JSON.stringify(g.moves), ts: db.now() });
    if (win) await changeProfile(p => { p.solved++; });
    if (win) await onWin?.(g);
    const why = { win: `Solved in ${clock(g.elapsed)} with ${g.mistakes} mistake(s).`, mistakes: 'Three mistakes.', quit: 'You gave up.', bot: `${bot?.name} finished first.` }[outcome];
    modal(win ? 'You win!' : 'Game over', `<p>${esc(why)}</p>`, [['Review', () => go(`#/review/${g.id}`), 'primary'], ['Play again', () => go('#/play')], ['Close']]);
  });
  every(250, () => {
    const now = Date.now(), dt = now - last; last = now;
    if (done || paused) return;
    g.elapsed += dt;
    if (bot) {
      botFilled = Math.min(board.empties(), Math.floor(g.elapsed / 1000 / bot.seconds));
      if (botFilled >= board.empties()) finish('bot');
    }
    update();
  });
  every(3000, persist);
  click('#undo', () => board.undo());
  click('#erase', () => board.erase());
  click('#notes', () => board.toggleNotes());
  click('#hint', () => {
    if (done || paused) return;
    const wrong = board.values.findIndex((v, i) => v && v !== board.solution[i]);
    if (wrong >= 0) { board.sel = wrong; board.render(); $('#hinttext').textContent = 'This digit is wrong. Erase it first.'; return; }
    const s = findSingle(board.values);
    const cell = s ? s.cell : board.values.indexOf(0);
    if (cell < 0) return;
    g.hints++;
    board.sel = cell;
    const nm = board.noteMode; board.noteMode = false;
    $('#hinttext').textContent = s ? `${s.technique}: ${s.why}` : 'No simple deduction here, so this square was revealed.';
    board.input(board.solution[cell]);
    board.noteMode = nm;
  });
  click('#pause', () => {
    if (done) return;
    paused = true; board.locked = true;
    const c = $('#cover'); c.hidden = false;
    c.innerHTML = '<div>Paused</div><button class="primary" id="unpause">Resume</button>';
    click('#unpause', () => { paused = false; board.locked = false; c.hidden = true; });
  });
  click('#restart', () => modal('Restart this puzzle?', '', [['Restart', () => {
    if (saveKey) localStorage.setItem(saveKey, JSON.stringify({ puzzle: g.puzzle, solution: g.solution, difficulty: g.difficulty, mistakes: 0, hints: 0, elapsed: 0, moves: [], id: randomId() }));
    done = true; cleanups.splice(0).forEach(f => f());
    localGame({ title, data: { puzzle: g.puzzle, solution: g.solution, difficulty: g.difficulty }, saveKey, bot, onWin });
  }, 'danger'], ['Cancel']]));
  click('#quit', () => modal(bot ? 'Resign this game?' : 'Quit this game?', '', [['Yes', () => finish('quit'), 'danger'], ['Cancel']]));
  update(); persist();
}

function solo(diff) {
  if (!DIFFICULTIES[diff]) diff = 'medium';
  const saved = savedSolo();
  if (saved && saved.difficulty !== diff) localStorage.removeItem(soloKey());
  localGame({ title: 'Solo', data: saved?.difficulty === diff ? null : generate(diff), saveKey: soloKey() });
}
const BOTS = { pip: { name: 'Pip (beginner)', seconds: 20 }, casey: { name: 'Casey (casual)', seconds: 10 }, morgan: { name: 'Morgan (skilled)', seconds: 6 }, ada: { name: 'Ada (master)', seconds: 3 } };
function bot(arg = '') {
  const [d, b] = arg.split('-');
  const diff = DIFFICULTIES[d] ? d : 'medium', who = BOTS[b] || BOTS.casey;
  localGame({ title: `vs ${who.name}`, data: generate(diff), bot: who });
}

/* ---------- daily ---------- */
async function daily(_, alive) {
  const day = dayKey();
  const rows = Object.entries(await db.get(`daily/${day}`) || {}).sort((a, b) => a[1].time - b[1].time);
  if (!alive()) return;
  const mine = rows.find(r => r[0] === user.uid)?.[1];
  const key = `so-daily-${user.uid}-${day}`;
  if (location.hash === '#/daily/play') {
    return localGame({ title: `Daily ${day}`, data: generate('medium', seeded('daily-' + day)), saveKey: key, onWin: async g => {
      await db.transaction(`daily/${day}/${user.uid}`, v => v ? undefined : { name: profile.name, time: g.elapsed, mistakes: g.mistakes });
      const y = new Date(); y.setDate(y.getDate() - 1);
      await changeProfile(p => { if (p.lastDaily === day) return false; p.streak = p.lastDaily === dayKey(y) ? p.streak + 1 : 1; p.lastDaily = day; });
    } });
  }
  main.innerHTML = `<h1>Daily puzzle · ${day}</h1><div class="card">${mine ? `<p>You solved it in <b>${clock(mine.time)}</b>.</p>` : ''}<button class="primary" id="playd">${mine ? 'Practise again' : 'Play today\'s puzzle'}</button></div>
    <div class="card"><h2>Today's fastest</h2>${table(['#', 'Player', 'Time', 'Mistakes'], rows.slice(0, 20).map(([, r], i) => [i + 1, esc(r.name), clock(r.time), r.mistakes]))}</div>`;
  click('#playd', () => go('#/daily/play'));
}
const table = (head, rows) => rows.length ? `<div class="scroll"><table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table></div>` : '<p class="muted">Nothing here yet.</p>';

/* ---------- puzzle rush ---------- */
function nextRushPuzzle(score) {
  const diff = score < 5 ? 'easy' : score < 12 ? 'medium' : 'hard';
  const { puzzle, solution } = generate(diff);
  const b = toBoard(puzzle);
  const first = findSingle(b);
  return { puzzle, solution, cell: first ? first.cell : b.indexOf(0) };
}
function rush() {
  main.innerHTML = `<h1>Puzzle Rush</h1><div class="card"><p>Fill the highlighted square. Three wrong answers ends the run.</p>
    <div class="row"><button class="primary" data-m="3">3 minutes</button><button class="primary" data-m="5">5 minutes</button><button data-m="0">Survival (no clock)</button></div>
    <p class="muted">Your best: ${profile.rushBest}</p></div>`;
  main.querySelectorAll('[data-m]').forEach(b => { b.onclick = () => rushRun(+b.dataset.m); });
}
function rushRun(minutes) {
  cleanups.splice(0).forEach(f => f());
  let score = 0, strikes = 0, board, cur, over = false;
  const end = Date.now() + minutes * 60000;
  main.innerHTML = gameLayout('Puzzle Rush', `<div class="card"><div class="stat" id="score">0</div><div id="rinfo" class="muted"></div><div class="row"><button id="skip">Skip (1 strike)</button><button id="stop" class="danger">End run</button></div></div>`);
  onLeave(() => board?.destroy());
  const info = () => { $('#score').textContent = score; $('#rinfo').textContent = `Strikes ${strikes}/3${minutes ? ' · ' + clock(end - Date.now()) : ''}`; };
  function next() {
    board?.destroy();
    cur = nextRushPuzzle(score);
    board = new Board($('#board'), cur.puzzle, cur.solution, {
      onMove: (i, d, ok) => {
        if (i !== cur.cell || !d) return;
        if (ok) { score++; beep(700); } else { strikes++; beep(160, 150); toast('Wrong digit'); }
        // wait for the current input to finish before replacing the board
        later(0, () => { if (strikes >= 3) finish(); else next(); });
      },
    });
    // only the target square can be filled
    board.editable = i => !over && i === cur.cell;
    board.sel = cur.cell; board.render(); info();
  }
  const finish = run(async () => {
    if (over) return;
    over = true; board.locked = true;
    await changeProfile(p => { p.rushBest = Math.max(p.rushBest, score); });
    modal('Run over', `<p>You scored <b>${score}</b>. Best: ${profile.rushBest}</p>`, [['Again', () => go('#/rush'), 'primary'], ['Close']]);
  });
  click('#skip', () => { if (over) return; if (++strikes >= 3) { info(); finish(); } else next(); });
  click('#stop', finish);
  if (minutes) every(250, () => { if (over) return; info(); if (Date.now() >= end) finish(); });
  next();
}

/* ---------- learn ---------- */
const LESSONS = {
  rules: { title: 'The rules', text: 'Fill the grid so every row, column and 3×3 box holds 1–9 exactly once. A good puzzle has one solution and never requires luck.' },
  naked: { title: 'Naked single', text: 'A square where only one digit is still possible. Check its row, column and box and see which digit is missing.', practice: 'Naked single' },
  hidden: { title: 'Hidden single', text: 'A digit that fits in only one square of a row, column or box, even if that square could hold other digits.', practice: 'Hidden single' },
  pair: { title: 'Naked pair', text: 'If two squares in one unit can only be 4 or 7, those two digits belong to them. Remove 4 and 7 from every other square in that unit. Use Notes to spot pairs.' },
  pointing: { title: 'Pointing pair', text: 'If inside a box a digit can only go in one row, then that digit cannot appear elsewhere in that row outside the box. The same works for columns.' },
};
function makeExercise(kind) {
  for (;;) {
    const { puzzle, solution } = generate('medium');
    const b = toBoard(puzzle);
    for (let k = 0; k < 81; k++) {
      if (kind === 'Hidden single') { const s = findSingle(b); if (!s) break; if (s.technique === kind) return { puzzle: b.join(''), solution, s }; b[s.cell] = s.digit; continue; }
      // naked single: an empty square with exactly one candidate
      for (let i = 0; i < 81; i++) {
        const used = new Set(UNITS.filter(u => u.cells.includes(i)).flatMap(u => u.cells).map(c => b[c]));
        const c = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(d => !used.has(d));
        if (!b[i] && c.length === 1) return { puzzle: b.join(''), solution, s: { cell: i, digit: c[0], why: `Only ${c[0]} is missing from its row, column and box.` } };
      }
      const s = findSingle(b); if (!s) break; b[s.cell] = s.digit;
    }
  }
}
function learn(key) {
  const l = LESSONS[key];
  if (!l) {
    main.innerHTML = `<h1>Learn</h1><div class="cards">${Object.entries(LESSONS).map(([k, x]) => `<a class="card btn" href="#/learn/${k}"><h2>${x.title}</h2><span class="muted">${x.practice ? 'Lesson and practice' : 'Lesson'}</span></a>`).join('')}</div>`;
    return;
  }
  const head = `<div class="card"><p>${l.text}</p><a class="btn" href="#/learn">All lessons</a></div>`;
  if (!l.practice) { main.innerHTML = `<h1>${l.title}</h1>${head}`; return; }
  const ex = makeExercise(l.practice);
  main.innerHTML = gameLayout(l.title, `${head}<div class="card"><p id="fb">Fill the highlighted square.</p><div class="row"><button id="why">Explain</button><button id="another" class="primary">Another one</button></div></div>`);
  const board = new Board($('#board'), ex.puzzle, ex.solution, { check: true, onMove: (i, d, ok) => { if (d) { $('#fb').textContent = ok ? 'Correct! ' + ex.s.why : 'Not that one. Try again.'; beep(ok ? 700 : 160); } } });
  board.editable = i => i === ex.s.cell && board.values[i] !== board.solution[i];
  board.sel = ex.s.cell; board.render();
  onLeave(() => board.destroy());
  click('#why', () => { $('#fb').textContent = ex.s.why; });
  click('#another', () => route());
}

/* ---------- online ---------- */
const meCard = () => ({ uid: user.uid, name: profile.name, rating: profile.rating });
async function createGame(diff, minutes, rated, opponent) {
  const id = randomId();
  const { puzzle, solution } = generate(diff);
  const g = { difficulty: diff, limit: minutes * 60000, rated, puzzle, solution, created: db.now(), host: meCard() };
  if (opponent) g.guest = { ...opponent, joined: db.now() };
  await db.set(`games/${id}`, g);
  await db.set(`users/${user.uid}/open/${id}`, true);
  return id;
}
async function joinGame(id) {
  if (!/^[a-z0-9]{9}$/.test(id)) throw new Error('Invite codes are 9 characters.');
  const g = await db.get(`games/${id}`);
  if (!g) throw new Error('No game with that code.');
  if (g.host.uid !== user.uid && g.guest?.uid !== user.uid) {
    if (g.guest || g.result) throw new Error('That game is no longer open.');
    const r = await db.transaction(`games/${id}/guest`, v => v ? undefined : { ...meCard(), joined: db.now() });
    if (!r.committed || r.value.uid !== user.uid) throw new Error('Someone else joined first.');
    await db.set(`users/${user.uid}/open/${id}`, true);
  }
  go(`#/game/${id}`);
}
async function online(arg = '', alive) {
  const [diff, min] = arg.split('-');
  if (!DIFFICULTIES[diff] || !+min) return go('#/play');
  const key = `queue/${diff}-${+min}`;
  main.innerHTML = `<h1>Finding an opponent…</h1><div class="card"><p>${cap(diff)} · ${+min} min · rated</p><p class="muted">${db.mode === 'local' ? 'Local mode: open this site in a second tab, sign in as another player and search with the same settings.' : 'Waiting for another player.'}</p><button id="cancel">Cancel</button></div>`;
  click('#cancel', () => go('#/play'));
  await db.remove(`matches/${user.uid}`);
  if (!alive()) return;
  let searching = true, mine = false;
  const leaveQueue = () => db.transaction(key, v => !v || v.uid === user.uid ? null : undefined).catch(() => {});
  onLeave(() => { searching = false; if (mine) leaveQueue(); });
  onLeave(db.on(`matches/${user.uid}`, run(async id => {
    if (!id || !searching) return;
    searching = false; mine = false;
    await db.remove(`matches/${user.uid}`);
    await db.set(`users/${user.uid}/open/${id}`, true);
    go(`#/game/${id}`);
  })));
  const seek = run(async () => {
    if (!searching) return;
    let other = null;
    const r = await db.transaction(key, v => {
      if (v && v.uid !== user.uid && db.now() - v.ts < 15000) { other = v; return null; }
      other = null;
      return { ...meCard(), ts: db.now() };
    });
    if (!r.committed) return;
    if (!other) { mine = true; if (!searching) leaveQueue(); return; }
    mine = false;
    if (!searching) return;
    searching = false;
    const id = await createGame(diff, +min, true, { uid: other.uid, name: other.name, rating: other.rating });
    await db.set(`matches/${other.uid}`, id);
    go(`#/game/${id}`);
  });
  every(5000, seek);   // also refreshes our queue entry
  await seek();
}
async function wait(id, alive) {
  const g = await db.get(`games/${id}`);
  if (!alive()) return;
  if (!g || g.result) return go('#/play');
  main.innerHTML = `<h1>Waiting for your friend</h1><div class="card"><p>Send this code:</p><p class="stat" id="invite">${esc(id)}</p>
    <div class="row"><button id="copy" class="primary">Copy code</button><button id="cancel">Cancel game</button></div></div>`;
  click('#copy', async () => { try { await navigator.clipboard.writeText(id); toast('Copied'); } catch { toast('Select the code and copy it manually'); } });
  click('#cancel', async () => { await endGame(id, { winner: 'draw', reason: 'cancelled' }); });
  onLeave(db.on(`games/${id}/guest`, v => { if (v) go(`#/game/${id}`); }));
  onLeave(db.on(`games/${id}/result`, run(async r => {
    if (!r) return;
    await db.remove(`users/${user.uid}/open/${id}`);
    toast('Invite closed');
    go('#/play');
  })));
}
const endGame = (id, result) => db.transaction(`games/${id}/result`, v => v ? undefined : { ...result, at: db.now() });

// Applies a finished game to my profile exactly once.
async function settle(id, g) {
  if (!g?.result) return 0;
  const me = g.host.uid === user.uid ? g.host : g.guest, opp = me === g.host ? g.guest : g.host;
  if (!me) return 0;
  await db.remove(`live/${id}`).catch(() => {});
  if (!opp || g.result.reason === 'cancelled') { await db.remove(`users/${user.uid}/open/${id}`); return 0; }
  const res = g.result.winner === 'draw' ? 'draw' : g.result.winner === user.uid ? 'win' : 'loss';
  const score = { win: 1, draw: .5, loss: 0 }[res];
  const delta = g.rated ? Math.round(32 * (score - 1 / (1 + 10 ** ((opp.rating - me.rating) / 400)))) : 0;
  const mine = g.state?.[user.uid] || {};
  const applied = await changeProfile(p => {
    if (p.applied?.[id]) return false;
    p.applied = { ...p.applied, [id]: delta };
    if (g.rated) { p.rating = Math.max(100, p.rating + delta); p[{ win: 'wins', loss: 'losses', draw: 'draws' }[res]]++; }
    if (g.result.reason === 'solved' && res === 'win') p.solved++;
  });
  if (applied) {
    await addHistory(id, { type: g.rated ? 'rated' : 'friend', opponent: opp.name, title: `vs ${opp.name}`, difficulty: g.difficulty, result: res, delta, time: Math.max(0, g.result.at - (g.guest.joined + 3000)), mistakes: mine.mistakes || 0, hints: 0, puzzle: g.puzzle, solution: g.solution, moves: mine.moves || '[]', ts: g.result.at });
  }
  await db.remove(`users/${user.uid}/open/${id}`);
  return profile.applied?.[id] ?? delta;
}

async function onlineGame(id, alive) {
  let g = await db.get(`games/${id}`);
  if (!alive()) return;
  if (!g || !g.guest) return go(g && g.host.uid === user.uid ? `#/wait/${id}` : '#/watch');
  const isHost = g.host.uid === user.uid;
  const player = isHost || g.guest.uid === user.uid;
  const me = isHost || !player ? g.host : g.guest, opp = me === g.host ? g.guest : g.host;
  const startAt = g.guest.joined + 3000;
  const total = 81 - toBoard(g.puzzle).filter(Boolean).length;
  const mine = (player && g.state?.[user.uid]) || {};
  let moves = JSON.parse(mine.moves || '[]'), mistakes = mine.mistakes || 0, settled = false, shown = false, offerSeen = false;
  main.innerHTML = gameLayout(`${esc(g.host.name)} vs ${esc(g.guest.name)}`, `<div class="card"><div class="stat" id="time"></div><div class="muted" id="info"></div></div>
    <div class="card"><div>${esc(me.name)} (${me.rating}) <span id="n1"></span></div><div class="bar"><i id="b1"></i></div><div>${esc(opp.name)} (${opp.rating}) <span id="n2"></span></div><div class="bar"><i id="b2"></i></div></div>
    ${player ? `<div class="card" id="controls"><div class="row"><button id="erase">Erase</button><button id="notes">Notes: off</button><button id="draw">Offer draw</button><button id="resign" class="danger">Resign</button></div>
      <div class="row"><button id="claim" hidden class="primary">Opponent left: claim win</button></div></div>
    <div class="card"><div class="chat" id="chat"></div><form class="row" id="say"><input id="msg" maxlength="200" placeholder="Message" style="flex:1"><button>Send</button></form></div>` : '<div class="card muted">You are watching this game.</div>'}
    <div class="row" id="after" hidden><button id="rematch" class="primary" ${player ? '' : 'hidden'}>Rematch</button><button id="leave">Back to Play</button></div>`);
  const board = new Board($('#board'), g.puzzle, g.solution, {
    check: true,
    onNotes: on => { $('#notes').textContent = `Notes: ${on ? 'on' : 'off'}`; $('#notes').classList.toggle('on', on); },
    onMove: (i, d, ok) => {
      moves.push([i, d, Math.max(0, db.now() - startAt), ok ? 1 : 0]);
      if (d && !ok) { mistakes++; beep(160, 150); } else if (d) beep(520);
    },
    onChange: run(async () => {
      if (!player) return;
      const solved = board.solved();
      await db.update(`games/${id}/state/${user.uid}`, { filled: board.progress(), mistakes, moves: JSON.stringify(moves), values: board.values.join(''), seen: db.now() });
      if (solved) await endGame(id, { winner: user.uid, reason: 'solved' });
      else if (mistakes >= 3) await endGame(id, { winner: opp.uid, reason: 'mistakes' });
    }),
  });
  board.sel = board.values.indexOf(0);
  if (mine.values) board.restore({ values: mine.values, notes: Array(81).fill('') });
  onLeave(() => board.destroy());
  if (!player) { board.locked = true; board.pad.hidden = true; }
  if (player && !g.result) {
    const beat = () => db.update(`games/${id}/state/${user.uid}`, { seen: db.now() }).catch(() => {});
    beat(); every(5000, () => { if (!g.result) beat(); });
    await db.set(`live/${id}`, { host: g.host.name, guest: g.guest.name, difficulty: g.difficulty, ts: db.now() }).catch(() => {});
    if (!alive()) return;
  }
  const bars = () => {
    const a = g.state?.[me.uid] || {}, b = g.state?.[opp.uid] || {};
    $('#b1').style.width = `${100 * (a.filled || 0) / total}%`;
    $('#b2').style.width = `${100 * (b.filled || 0) / total}%`;
    $('#n1').textContent = `· ${a.filled || 0}/${total}, ✗${a.mistakes || 0}`;
    $('#n2').textContent = `· ${b.filled || 0}/${total}, ✗${b.mistakes || 0}`;
  };
  const tick = run(async () => {
    const t = db.now(), cover = $('#cover');
    const counting = !g.result && t < startAt;
    cover.hidden = !counting;
    if (counting) cover.textContent = `Starting in ${Math.ceil((startAt - t) / 1000)}…`;
    if (player) board.locked = counting || !!g.result;
    $('#time').textContent = clock(g.result ? g.result.at - startAt : startAt + g.limit - Math.max(t, startAt));
    $('#info').textContent = `${cap(g.difficulty)} · ${g.rated ? 'rated' : 'friendly'} · ${g.result ? 'finished' : 'time left'}`;
    if (!player || g.result) return;
    const oppSeen = g.state?.[opp.uid]?.seen || startAt;
    $('#claim').hidden = t - oppSeen < 90000;
    if (t >= startAt + g.limit) {
      const a = g.state?.[me.uid]?.filled || 0, b = g.state?.[opp.uid]?.filled || 0;
      await endGame(id, { winner: a === b ? 'draw' : a > b ? me.uid : opp.uid, reason: 'time' });
    }
  });
  const onResult = run(async () => {
    if (settled) return;
    settled = true; board.locked = true;
    $('#after').hidden = false;
    const c = $('#controls'); if (c) c.hidden = true;
    if (!player) { toast('Game finished'); return; }
    const delta = await settle(id, g);
    if (!alive() || shown) return;
    shown = true;
    const r = g.result, won = r.winner === user.uid;
    beep(won ? 880 : 250, 300);
    const why = { solved: 'Puzzle solved', mistakes: 'Three mistakes', resign: 'Resignation', time: 'Time ran out', agreement: 'Draw agreed', abandoned: 'Opponent left' }[r.reason] || r.reason;
    modal(r.winner === 'draw' ? 'Draw' : won ? 'You win!' : 'You lost', `<p>${esc(why)}${g.rated ? ` · Rating ${delta >= 0 ? '+' : ''}${delta}` : ''}</p>`, [['Review', () => go(`#/review/${id}`), 'primary'], ['Close']]);
  });
  onLeave(db.on(`games/${id}`, v => {
    if (!v || !alive()) return;
    g = v; bars(); tick();
    const chat = $('#chat');
    if (chat) {
      chat.innerHTML = Object.values(g.chat || {}).sort((a, b) => a.ts - b.ts).map(m => `<div><b>${esc(m.name)}:</b> ${esc(m.text)}</div>`).join('');
      chat.scrollTop = chat.scrollHeight;
    }
    if (player && !g.result && g.offer && g.offer !== user.uid && !offerSeen) {
      offerSeen = true;
      modal(`${opp.name} offers a draw`, '', [['Accept', run(() => endGame(id, { winner: 'draw', reason: 'agreement' })), 'primary'], ['Decline', run(() => db.remove(`games/${id}/offer`))]]);
    }
    if (!g.offer) { offerSeen = false; const d = $('#draw'); if (d) { d.disabled = false; d.textContent = 'Offer draw'; } }
    else if (g.offer === user.uid) { const d = $('#draw'); if (d) { d.disabled = true; d.textContent = 'Draw offered'; } }
    if (player && g.rematch && g.rematch.by !== user.uid) {
      $('#rematch').textContent = 'Accept rematch';
    }
    if (g.result) onResult();
  }));
  every(250, tick);
  click('#erase', () => board.erase());
  click('#notes', () => board.toggleNotes());
  click('#draw', () => db.set(`games/${id}/offer`, user.uid));
  click('#resign', () => modal('Resign this game?', '', [['Resign', run(() => endGame(id, { winner: opp.uid, reason: 'resign' })), 'danger'], ['Cancel']]));
  click('#claim', () => endGame(id, { winner: user.uid, reason: 'abandoned' }));
  click('#leave', () => go('#/play'));
  click('#rematch', async () => {
    if (g.rematch?.id) return g.rematch.by === user.uid ? go(`#/wait/${g.rematch.id}`) : joinGame(g.rematch.id);
    const next = await createGame(g.difficulty, g.limit / 60000, g.rated);
    const r = await db.transaction(`games/${id}/rematch`, v => v ? undefined : { id: next, by: user.uid });
    if (r.committed) return go(`#/wait/${next}`);
    await db.remove(`users/${user.uid}/open/${next}`);
    await joinGame(r.value.id);
  });
  const form = $('#say');
  if (form) form.onsubmit = run(async e => {
    e.preventDefault();
    const text = $('#msg').value.trim();
    if (!text) return;
    $('#msg').value = '';
    await db.set(`games/${id}/chat/${db.now()}-${randomId()}`, { uid: user.uid, name: profile.name, text, ts: db.now() });
  });
  bars(); tick();
}

/* ---------- watch / friends / boards ---------- */
function watch() {
  main.innerHTML = '<h1>Watch live games</h1><div class="card" id="live"></div>';
  onLeave(db.on('live', v => {
    const rows = Object.entries(v || {}).filter(([, x]) => db.now() - x.ts < 25 * 60000).sort((a, b) => b[1].ts - a[1].ts);
    $('#live').innerHTML = table(['Players', 'Level', ''], rows.map(([id, x]) => [`${esc(x.host)} vs ${esc(x.guest)}`, cap(esc(x.difficulty)), `<a class="btn" href="#/game/${esc(id)}">Watch</a>`]));
  }));
}
async function friends(_, alive) {
  const list = Object.keys(await db.get(`users/${user.uid}/friends`) || {});
  const people = await Promise.all(list.map(async uid => ({ uid, ...await db.get(`leaderboard/${uid}`) })));
  if (!alive()) return;
  main.innerHTML = `<h1>Friends</h1><div class="card"><form class="row" id="add"><input id="fname" placeholder="Exact username"><button class="primary">Add friend</button></form></div>
    <div class="card">${table(['Name', 'Rating', ''], people.map(p => [esc(p.name), p.rating, `<button data-ch="${esc(p.uid)}">Challenge (10 min)</button> <button data-rm="${esc(p.uid)}">Remove</button>`]))}</div>`;
  $('#add').onsubmit = run(async e => {
    e.preventDefault();
    const n = $('#fname').value.trim();
    if (!n) return;
    const uid = await db.get(`names/${nameKey(n)}`);
    if (!uid) throw new Error('No player with that name.');
    if (uid === user.uid) throw new Error('That is you.');
    await db.set(`users/${user.uid}/friends/${uid}`, true);
    toast('Friend added'); route();
  });
  main.querySelectorAll('[data-rm]').forEach(b => { b.onclick = run(async () => { await db.remove(`users/${user.uid}/friends/${b.dataset.rm}`); route(); }); });
  main.querySelectorAll('[data-ch]').forEach(b => { b.onclick = run(async () => {
    b.disabled = true;
    const id = await createGame('medium', 10, false);
    await db.set(`challenges/${b.dataset.ch}/${id}`, { from: profile.name, ts: db.now() });
    go(`#/wait/${id}`);
  }); });
}
async function leaderboard(_, alive) {
  const all = Object.entries(await db.get('leaderboard') || {});
  if (!alive()) return;
  const draw = key => {
    const rows = all.slice().sort((a, b) => (b[1][key] || 0) - (a[1][key] || 0)).slice(0, 50);
    $('#lb').innerHTML = table(['#', 'Player', 'Rating', 'Wins', 'Solved', 'Rush'], rows.map(([uid, p], i) => [i + 1, esc(p.name) + (uid === user.uid ? ' (you)' : ''), p.rating, p.wins, p.solved, p.rushBest]));
    main.querySelectorAll('[data-s]').forEach(b => b.classList.toggle('on', b.dataset.s === key));
  };
  main.innerHTML = `<h1>Leaderboard</h1><div class="row"><button data-s="rating">Rating</button><button data-s="solved">Solved</button><button data-s="rushBest">Puzzle Rush</button></div><div class="card" id="lb"></div>`;
  main.querySelectorAll('[data-s]').forEach(b => { b.onclick = () => draw(b.dataset.s); });
  draw('rating');
}
async function history(_, alive) {
  const rows = Object.entries(await db.get(`users/${user.uid}/history`) || {}).sort((a, b) => b[1].ts - a[1].ts).slice(0, 50);
  if (!alive()) return;
  main.innerHTML = `<h1>Game review</h1><div class="card">${table(['Game', 'Level', 'Result', 'Time', ''], rows.map(([id, r]) => [esc(r.title), cap(esc(r.difficulty)), esc(r.result) + (r.delta ? ` (${r.delta > 0 ? '+' : ''}${r.delta})` : ''), clock(r.time), `<a class="btn" href="#/review/${esc(id)}">Review</a>`]))}</div>`;
}
async function review(id, alive) {
  const r = await db.get(`users/${user.uid}/history/${id}`);
  if (!alive()) return;
  if (!r) return go('#/history');
  const moves = JSON.parse(r.moves || '[]'), wrong = moves.filter(m => m[1] && !m[3]).length;
  const correct = moves.filter(m => m[1] && m[3]).length;
  let n = 0, timer = null;
  main.innerHTML = gameLayout(`Review: ${esc(r.title)}`, `<div class="card"><p>${correct} correct, ${wrong} wrong · accuracy ${correct + wrong ? Math.round(100 * correct / (correct + wrong)) : 0}%</p><p id="step"></p>
    <div class="row"><button id="first">⏮</button><button id="prev">◀ Prev</button><button id="play">Play</button><button id="next">Next ▶</button><button id="last">⏭</button></div>
    <div class="row"><button id="mistake">Next mistake</button><button id="solution">Show solution</button><a class="btn" href="#/history">All games</a></div></div>`);
  const board = new Board($('#board'), r.puzzle, r.solution, { check: true });
  board.locked = true; board.pad.hidden = true;
  onLeave(() => { board.destroy(); clearInterval(timer); });
  const show = k => {
    n = Math.max(0, Math.min(moves.length, k));
    board.values = board.given.slice();
    moves.slice(0, n).forEach(([i, d]) => { board.values[i] = d; });
    const m = moves[n - 1];
    if (m) board.sel = m[0];
    board.render();
    const gap = m ? m[2] - (moves[n - 2]?.[2] || 0) : 0;
    $('#step').textContent = m ? `Move ${n}/${moves.length} at ${clock(m[2])}: ${m[1] ? `${m[1]} ${m[3] ? '✓ correct' : '✗ wrong'}` : 'erased'} (${Math.round(gap / 1000)}s)` : `Start · ${moves.length} moves`;
  };
  const stop = () => { clearInterval(timer); timer = null; $('#play').textContent = 'Play'; };
  click('#first', () => { stop(); show(0); });
  click('#prev', () => { stop(); show(n - 1); });
  click('#next', () => { stop(); show(n + 1); });
  click('#last', () => { stop(); show(moves.length); });
  click('#play', () => {
    if (timer) return stop();
    if (n >= moves.length) show(0);
    $('#play').textContent = 'Stop';
    timer = setInterval(() => { show(n + 1); if (n >= moves.length) stop(); }, 500);
  });
  click('#mistake', () => {
    stop();
    const after = moves.findIndex((m, k) => k >= n && m[1] && !m[3]);
    const any = after >= 0 ? after : moves.findIndex(m => m[1] && !m[3]);
    if (any < 0) toast('No mistakes in this game'); else show(any + 1);
  });
  click('#solution', () => { stop(); board.values = board.solution.slice(); board.render(); $('#step').textContent = 'Solution'; });
  show(0);
}
function settingsView() {
  main.innerHTML = `<h1>Settings</h1><div class="card">
    <p><label>Theme <select id="theme">${options([['dark', 'Dark'], ['light', 'Light']], settings.theme)}</select></label></p>
    <p><label><input type="checkbox" id="sound" ${settings.sound ? 'checked' : ''}> Sounds</label></p>
    <p><label><input type="checkbox" id="check" ${settings.check ? 'checked' : ''}> Check mistakes in solo and daily (three strikes)</label></p>
    <div class="row"><button id="install" class="primary" ${installPrompt ? '' : 'hidden'}>Install app</button><button id="out" class="danger">Sign out</button></div></div>`;
  for (const k of ['theme', 'sound', 'check']) $('#' + k).onchange = e => { settings[k] = k === 'theme' ? e.target.value : e.target.checked; saveSettings(); toast('Saved'); };
  click('#out', () => db.signOut());
  click('#install', async () => { const p = installPrompt; installPrompt = null; $('#install').hidden = true; await p?.prompt(); });
}

/* ---------- start ---------- */
async function onUser(u) {
  globalSubs.splice(0).forEach(f => f());
  cleanups.splice(0).forEach(f => f());
  user = null;
  if (!u) { if (location.hash === '#/settings') window.history.replaceState(null, '', '#/home'); return route(); }
  user = u;
  try {
    await loadProfile();
    // finish bookkeeping for games that ended while I was away
    for (const id of Object.keys(await db.get(`users/${u.uid}/open`) || {})) {
      const g = await db.get(`games/${id}`);
      if (g?.result) await settle(id, g);
      else if (g?.guest && db.now() < g.guest.joined + g.limit) toast('You have a game in progress: open Watch to rejoin');
    }
    await route();
    const seen = new Set();
    globalSubs.push(db.on(`challenges/${u.uid}`, v => {
      for (const [id, c] of Object.entries(v || {})) {
        if (seen.has(id) || db.now() - c.ts > 10 * 60000) continue;
        seen.add(id);
        const drop = () => db.remove(`challenges/${u.uid}/${id}`);
        modal(`${c.from} challenges you`, '<p>Medium, 10 minutes, friendly.</p>', [['Accept', run(async () => { await drop(); await joinGame(id); }), 'primary'], ['Decline', run(async () => { await endGame(id, { winner: 'draw', reason: 'cancelled' }); await drop(); })]]);
      }
    }));
  } catch (e) { console.error(e); toast('Database error: ' + e.message); profile ||= blank(u.name); route(); }
}
saveSettings();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
let installPrompt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; const b = $('#install'); if (b) b.hidden = false; });
createBackend().then(b => {
  db = b;
  addEventListener('hashchange', route);
  db.onChange(onUser);
}).catch(e => { console.error(e); main.innerHTML = `<div class="card">Could not start: ${esc(e.message)}. Check js/config.js and your connection.</div>`; });
