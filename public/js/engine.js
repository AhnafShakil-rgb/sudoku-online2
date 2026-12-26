// Sudoku engine: generator, unique-solution solver, hints. Boards are arrays of 81 numbers (0 = empty).
export const UNITS = [];
for (let i = 0; i < 9; i++) {
  UNITS.push({ type: 'row', cells: [...Array(9)].map((_, j) => i * 9 + j) });
  UNITS.push({ type: 'column', cells: [...Array(9)].map((_, j) => j * 9 + i) });
  UNITS.push({ type: 'box', cells: [...Array(9)].map((_, j) => (Math.floor(i / 3) * 3 + Math.floor(j / 3)) * 9 + (i % 3) * 3 + (j % 3)) });
}
export const PEERS = [...Array(81)].map((_, i) => [...new Set(UNITS.filter(u => u.cells.includes(i)).flatMap(u => u.cells))].filter(c => c !== i));
export const DIFFICULTIES = { easy: 42, medium: 34, hard: 29, expert: 25 };

export function seeded(seed) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6D2B79F5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const shuffle = (a, rnd) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function candidates(b, i) {
  if (b[i]) return [];
  const used = new Set(PEERS[i].map(p => b[p]));
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(d => !used.has(d));
}

// Counts solutions up to `limit`, always branching on the most constrained cell.
export function countSolutions(board, limit = 2) {
  const b = board.slice();
  for (let i = 0; i < 81; i++) if (b[i] && PEERS[i].some(p => b[p] === b[i])) return 0;
  let n = 0;
  (function go() {
    let best = -1, cands = null;
    for (let i = 0; i < 81; i++) {
      if (b[i]) continue;
      const c = candidates(b, i);
      if (!cands || c.length < cands.length) { best = i; cands = c; if (c.length < 2) break; }
    }
    if (best < 0) { n++; return; }
    for (const d of cands) { b[best] = d; go(); b[best] = 0; if (n >= limit) return; }
  })();
  return n;
}

export function fullGrid(rnd) {
  const b = Array(81).fill(0);
  (function go(i) {
    if (i === 81) return true;
    for (const d of shuffle(candidates(b, i), rnd)) { b[i] = d; if (go(i + 1)) return true; b[i] = 0; }
    return false;
  })(0);
  return b;
}

// Finds the next cell a human can deduce with singles, or null.
export function findSingle(b) {
  for (const type of ['box', 'row', 'column']) {
    for (const u of UNITS.filter(x => x.type === type)) {
      for (let d = 1; d <= 9; d++) {
        if (u.cells.some(c => b[c] === d)) continue;
        const spots = u.cells.filter(c => !b[c] && candidates(b, c).includes(d));
        if (spots.length === 1) return { cell: spots[0], digit: d, technique: 'Hidden single', unit: u, why: `${d} has only one possible square in this ${type}.` };
      }
    }
  }
  for (let i = 0; i < 81; i++) {
    const c = candidates(b, i);
    if (!b[i] && c.length === 1) return { cell: i, digit: c[0], technique: 'Naked single', why: `Every digit except ${c[0]} already appears in this square's row, column or box.` };
  }
  return null;
}
export function solvableBySingles(puzzle) {
  const b = puzzle.slice();
  let s;
  while ((s = findSingle(b))) b[s.cell] = s.digit;
  return b.every(Boolean);
}

export function generate(difficulty = 'easy', rnd = Math.random) {
  const clues = DIFFICULTIES[difficulty] ?? DIFFICULTIES.easy;
  const solution = fullGrid(rnd);
  const puzzle = solution.slice();
  let filled = 81;
  for (const i of shuffle([...Array(81).keys()], rnd)) {
    if (filled <= clues) break;
    const keep = puzzle[i];
    puzzle[i] = 0;
    // easy and medium never need guessing; hard and expert only need a unique answer
    const ok = (difficulty === 'easy' || difficulty === 'medium') ? solvableBySingles(puzzle) : countSolutions(puzzle) === 1;
    if (ok) filled--; else puzzle[i] = keep;
  }
  return { puzzle: puzzle.join(''), solution: solution.join(''), difficulty };
}
export const toBoard = s => [...s].map(Number);
