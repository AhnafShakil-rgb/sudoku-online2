// Interactive board used by every game type.
import { PEERS, toBoard } from './engine.js';

export class Board {
  // opts: check (mark wrong digits), undo, hints, onChange(), onMove(cell,digit,correct)
  constructor(root, puzzle, solution, opts = {}) {
    this.given = toBoard(puzzle); this.values = this.given.slice(); this.solution = toBoard(solution);
    this.opts = opts; this.notes = [...Array(81)].map(() => new Set());
    this.sel = this.values.indexOf(0); this.noteMode = false; this.history = []; this.locked = false;
    root.innerHTML = `<div class="board" role="grid"></div><div class="pad"></div>`;
    this.grid = root.firstChild; this.pad = root.lastChild;
    for (let i = 0; i < 81; i++) {
      const c = document.createElement('button');
      c.className = 'cell'; c.dataset.i = i;
      c.onclick = () => { this.sel = i; this.render(); };
      this.grid.append(c);
    }
    for (let d = 1; d <= 9; d++) {
      const b = document.createElement('button');
      b.textContent = d; b.dataset.d = d; b.onclick = () => this.input(d);
      this.pad.append(b);
    }
    this.key = e => this.onKey(e);
    addEventListener('keydown', this.key);
    this.render();
  }
  destroy() { removeEventListener('keydown', this.key); }
  onKey(e) {
    if (e.target.matches('input,select,textarea') || e.ctrlKey || e.metaKey || e.altKey || this.locked) return;
    const move = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (move) { this.sel = (this.sel + move + 81) % 81; this.render(); e.preventDefault(); }
    else if (/^[1-9]$/.test(e.key)) this.input(+e.key);
    else if (['Backspace', 'Delete', '0'].includes(e.key)) { this.erase(); e.preventDefault(); }
    else if (e.key.toLowerCase() === 'n') this.toggleNotes();
    else if (e.key.toLowerCase() === 'u' && this.opts.undo) this.undo();
  }
  editable(i) { return !this.locked && i >= 0 && !this.given[i] && !(this.opts.check && this.values[i] === this.solution[i]); }
  snapshot(i) { return { i, v: this.values[i], notes: [i, ...PEERS[i]].map(c => [c, [...this.notes[c]]]) }; }
  input(d) {
    const i = this.sel;
    if (!this.editable(i)) return;
    if (this.noteMode) {
      if (this.values[i]) return;
      this.history.push(this.snapshot(i));
      this.notes[i].has(d) ? this.notes[i].delete(d) : this.notes[i].add(d);
      return this.changed();
    }
    if (this.values[i] === d) return;
    this.history.push(this.snapshot(i));
    this.values[i] = d; this.notes[i].clear();
    const ok = d === this.solution[i];
    if (ok || !this.opts.check) PEERS[i].forEach(p => this.notes[p].delete(d));
    this.opts.onMove?.(i, d, ok);
    this.changed();
  }
  erase() {
    const i = this.sel;
    if (!this.editable(i) || (!this.values[i] && !this.notes[i].size)) return;
    this.history.push(this.snapshot(i));
    if (this.values[i]) this.opts.onMove?.(i, 0, false);
    this.values[i] = 0; this.notes[i].clear();
    this.changed();
  }
  undo() {
    if (this.locked) return;
    const h = this.history.pop();
    if (!h) return;
    if (this.values[h.i] !== h.v) this.opts.onMove?.(h.i, h.v, h.v === this.solution[h.i]);
    this.values[h.i] = h.v; h.notes.forEach(([c, n]) => { this.notes[c] = new Set(n); });
    this.sel = h.i; this.changed();
  }
  toggleNotes() { this.noteMode = !this.noteMode; this.render(); this.opts.onNotes?.(this.noteMode); }
  changed() { this.render(); this.opts.onChange?.(); }
  correct() { return this.values.filter((v, i) => v === this.solution[i]).length; }
  solved() { return this.correct() === 81; }
  empties() { return 81 - this.given.filter(Boolean).length; }
  progress() { return this.correct() - (81 - this.empties()); }
  state() { return { values: this.values.join(''), notes: this.notes.map(s => [...s].join('')) }; }
  restore(s) { this.values = toBoard(s.values); this.notes = s.notes.map(n => new Set([...n].map(Number))); this.render(); }
  render() {
    const sv = this.values[this.sel];
    [...this.grid.children].forEach((el, i) => {
      const v = this.values[i];
      el.className = 'cell' + (this.given[i] ? ' given' : '')
        + (i === this.sel ? ' sel' : sv && v === sv ? ' same' : PEERS[this.sel]?.includes(i) ? ' peer' : '')
        + (this.opts.check && v && v !== this.solution[i] ? ' bad' : '')
        + (!this.opts.check && v && !this.given[i] && PEERS[i].some(p => this.values[p] === v) ? ' bad' : '');
      el.setAttribute('aria-label', `row ${Math.floor(i / 9) + 1} column ${i % 9 + 1} ${v || 'empty'}`);
      if (v) el.textContent = v;
      else if (this.notes[i].size) el.innerHTML = `<span class="notes">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => `<i>${this.notes[i].has(d) ? d : ''}</i>`).join('')}</span>`;
      else el.textContent = '';
    });
    [...this.pad.children].forEach((b, k) => b.classList.toggle('done', this.values.filter((v, i) => v === k + 1 && this.solution[i] === v).length === 9));
  }
}
