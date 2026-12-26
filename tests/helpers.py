def solve(grid):
    g = grid[:]
    def cands(i):
        r, c = divmod(i, 9)
        used = {g[r*9+k] for k in range(9)} | {g[k*9+c] for k in range(9)} | {g[(r//3*3+a)*9+c//3*3+b] for a in range(3) for b in range(3)}
        return [d for d in range(1, 10) if d not in used]
    def go():
        best = None
        for i in range(81):
            if not g[i]:
                cs = cands(i)
                if best is None or len(cs) < len(best[1]): best = (i, cs)
        if best is None: return True
        for d in best[1]:
            g[best[0]] = d
            if go(): return True
        g[best[0]] = 0
        return False
    assert go()
    return g

