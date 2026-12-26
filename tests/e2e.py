"""Browser tests (local mode). Start the server, then: python3 tests/e2e.py   (needs Playwright)."""
import re, sys
from playwright.sync_api import sync_playwright, expect
from helpers import solve

URL = 'http://localhost:3000/'
errors, passed = [], []
def ok(name): passed.append(name); print('PASS', name, flush=True)

def watch_errors(p):
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)

def values(p):
    expect(p.locator('.cell')).to_have_count(81)
    return p.eval_on_selector_all('.cell', "els => els.map(e => /^[1-9]$/.test(e.textContent) && !e.querySelector('span') ? +e.textContent : 0)")

def cell(p, i): p.locator('.cell').nth(i).click()
def put(p, i, d): cell(p, i); p.locator(f'.pad [data-d="{d}"]').click()
def solve_all(p, grid=None):
    g = grid or values(p); s = solve(g)
    for i in range(81):
        if not g[i]: put(p, i, s[i])
def empties(p): return [i for i, v in enumerate(values(p)) if not v]
def dialog(p, title): expect(p.locator('#modal h2')).to_contain_text(title, timeout=15000)
def press(p, name): p.locator('#modal button', has_text=name).click()
def nav(p, name): p.locator('#nav a', has_text=name).click()

def register(p, name):
    p.goto(URL)
    p.fill('#name', name); p.fill('#email', f'{name.lower()}@test.com'); p.fill('#pass', 'secret123')
    p.click('#signup')
    expect(p.locator('h1')).to_contain_text(name)

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    ctx = browser.new_context(viewport={'width': 1280, 'height': 900})
    a = ctx.new_page(); watch_errors(a)
    a.goto(URL)
    a.click('#signin'); expect(a.locator('#toast')).to_contain_text('valid email')
    a.click('#google'); expect(a.locator('#toast')).to_contain_text('needs Firebase')
    a.click('#guest'); expect(a.locator('h1')).to_contain_text('Guest'); ok('guest sign in, form validation')
    nav(a, 'Settings'); a.click('#out'); expect(a.locator('#auth')).to_be_visible(); ok('sign out')
    register(a, 'Alice'); ok('register')
    nav(a, 'Settings'); a.click('#out'); a.fill('#email', 'alice@test.com'); a.fill('#pass', 'wrongpass'); a.click('#signin')
    expect(a.locator('#toast')).to_contain_text('Wrong email')
    a.fill('#pass', 'secret123'); a.click('#signin'); expect(a.locator('#nav')).to_be_visible(); ok('sign in, wrong password')

    # solo: every control
    nav(a, 'Play'); a.select_option('#sd', 'easy'); a.click('#solo'); expect(a.locator('.cell')).to_have_count(81)
    g = values(a); s = solve(g); e = empties(a)
    wrong = next(d for d in range(1, 10) if d != s[e[0]])
    put(a, e[0], wrong); expect(a.locator('#info')).to_contain_text('Mistakes 1/3')
    a.click('#undo'); assert values(a)[e[0]] == 0
    put(a, e[0], wrong); a.click('#erase'); assert values(a)[e[0]] == 0
    a.click('#notes'); put(a, e[0], 1); put(a, e[0], 2); expect(a.locator('.cell').nth(e[0]).locator('.notes')).to_be_visible(); a.click('#notes')
    cell(a, e[1]); a.keyboard.press(str(s[e[1]])); assert values(a)[e[1]] == s[e[1]]
    a.click('#hint'); expect(a.locator('#info')).to_contain_text('Hints 1')
    a.click('#pause'); expect(a.locator('#cover')).to_be_visible(); a.click('#unpause'); expect(a.locator('#cover')).to_be_hidden()
    before = values(a); a.reload(); expect(a.locator('.cell')).to_have_count(81); assert values(a) == before
    ok('solo: mistake, undo, erase, notes, keyboard, hint, pause, reload keeps game')
    nav(a, 'Play'); a.click('#resume'); expect(a.locator('.cell')).to_have_count(81); assert values(a) == before; ok('continue saved game')
    a.click('#restart'); press(a, 'Restart'); assert values(a) == g; ok('restart')
    solve_all(a); dialog(a, 'You win'); press(a, 'Review'); ok('solo win')
    for b in ['#next', '#next', '#prev', '#last', '#first', '#play', '#play', '#mistake', '#solution']: a.click(b)
    assert not empties(a); ok('game review buttons')
    nav(a, 'Play'); a.click('#solo'); a.click('#quit'); press(a, 'Cancel'); a.click('#quit'); press(a, 'Yes'); dialog(a, 'Game over'); press(a, 'Close'); ok('quit')
    nav(a, 'Play'); a.select_option('#bl', 'pip'); a.click('#botgo'); solve_all(a); dialog(a, 'You win'); press(a, 'Play again'); ok('bot game')

    nav(a, 'Daily'); a.click('#playd'); solve_all(a); dialog(a, 'You win'); press(a, 'Close')
    nav(a, 'Daily'); expect(a.locator('main table')).to_contain_text('Alice'); nav(a, 'Home'); expect(a.locator('main')).to_contain_text('Daily streak'); ok('daily puzzle and ranking')

    nav(a, 'Puzzle Rush'); a.click('[data-m="0"]')
    for _ in range(3):
        g = values(a); s = solve(g) if sum(map(bool, g)) else None
        i = a.eval_on_selector_all('.cell', "els => els.findIndex(e => e.classList.contains('sel'))")
        put(a, i, s[i]); a.wait_for_timeout(250)
    expect(a.locator('#score')).to_have_text('3'); a.click('#skip'); a.click('#skip'); a.click('#skip'); dialog(a, 'Run over'); press(a, 'Again')
    a.click('[data-m="3"]'); a.click('#stop'); dialog(a, 'Run over'); press(a, 'Close'); ok('puzzle rush, skip, end run')

    for lesson in ['The rules', 'Naked single', 'Hidden single', 'Naked pair', 'Pointing pair']:
        nav(a, 'Learn'); a.locator('main a.card', has_text=lesson).click(); expect(a.locator('h1')).to_have_text(lesson)
        if 'single' in lesson:
            i = a.eval_on_selector_all('.cell', "els => els.findIndex(e => e.classList.contains('sel'))")
            put(a, i, solve(values(a))[i]); expect(a.locator('#fb')).to_contain_text('Correct'); a.click('#why'); a.click('#another')
    ok('all lessons')

    nav(a, 'Settings'); a.select_option('#theme', 'light'); expect(a.locator('body')).to_have_class('light'); a.uncheck('#sound'); a.uncheck('#check'); a.check('#check'); ok('settings')

    # two players in two tabs
    b = ctx.new_page(); watch_errors(b); b.goto(URL); nav(b, 'Settings'); b.click('#out'); register(b, 'Bob')
    def quick(p): nav(p, 'Play'); p.select_option('#qd', 'easy'); p.click('#quick')
    def start_match():
        quick(a); quick(b)
        for p in (a, b):
            expect(p.locator('#controls')).to_be_visible(timeout=15000); expect(p.locator('#cover')).to_be_hidden(timeout=8000)
    quick(a); a.click('#cancel'); expect(a.locator('#quick')).to_be_visible(); ok('cancel matchmaking')
    start_match(); ok('matchmaking')
    a.fill('#msg', '<img src=x onerror=alert(1)> hi'); a.click('#say button'); expect(b.locator('#chat')).to_contain_text('<img'); assert b.locator('#chat img').count() == 0; ok('chat (HTML escaped)')
    a.click('#draw'); dialog(b, 'offers a draw'); press(b, 'Decline'); expect(a.locator('#draw')).to_be_enabled()
    a.click('#draw'); dialog(b, 'offers a draw'); press(b, 'Accept'); dialog(a, 'Draw'); dialog(b, 'Draw'); press(a, 'Close'); press(b, 'Close'); ok('draw decline and accept')
    a.click('#rematch'); expect(a.locator('#invite')).to_be_visible(); expect(b.locator('#rematch')).to_have_text('Accept rematch'); b.click('#rematch')
    for p in (a, b): expect(p.locator('#controls')).to_be_visible(); expect(p.locator('#cover')).to_be_hidden(timeout=8000)
    ok('rematch')
    b.click('#resign'); press(b, 'Resign'); dialog(a, 'You win'); dialog(b, 'You lost'); press(a, 'Close'); press(b, 'Close'); ok('resign')
    a.click('#leave'); b.click('#leave')
    start_match()
    c_grid = values(a); e = empties(a); put(a, e[0], solve(c_grid)[e[0]]); expect(b.locator('#n2')).to_contain_text('1/'); ok('live opponent progress')
    a.click('#notes'); a.click('#notes'); put(a, e[1], next(d for d in range(1, 10) if d != solve(c_grid)[e[1]])); a.click('#erase')
    kept = values(a); a.wait_for_timeout(500)   # let the last write finish
    a.reload(); expect(a.locator('#controls')).to_be_visible(); assert values(a) == kept, 'board changed after reload'; ok('rejoin after reload')
    s = solve(c_grid)
    for i in empties(a): put(a, i, s[i])
    dialog(a, 'You win'); dialog(b, 'You lost'); press(a, 'Review'); press(b, 'Close'); ok('race to solve, rating')
    start_match(); g = values(b); s = solve(g)
    for i in empties(b)[:3]: put(b, i, next(d for d in range(1, 10) if d != s[i]))
    dialog(a, 'You win'); dialog(b, 'You lost'); press(a, 'Close'); press(b, 'Close'); ok('three mistakes loses')

    # friends, challenge, invite code, spectator
    nav(a, 'Friends'); a.fill('#fname', 'nobody'); a.click('#add button'); expect(a.locator('#toast')).to_contain_text('No player')
    a.fill('#fname', 'bob'); a.click('#add button'); expect(a.locator('main table')).to_contain_text('Bob')
    nav(b, 'Home'); a.locator('[data-ch]').click(); dialog(b, 'challenges you'); press(b, 'Decline'); expect(a.locator('#quick')).to_be_visible(timeout=8000); ok('add friend, challenge declined')
    nav(a, 'Friends'); a.locator('[data-ch]').click(); dialog(b, 'challenges you'); press(b, 'Accept'); expect(a.locator('#controls')).to_be_visible(); ok('challenge accepted')
    w = ctx.new_page(); watch_errors(w); w.goto(URL); nav(w, 'Settings'); w.click('#out'); w.click('#guest'); nav(w, 'Watch')
    w.locator('main a', has_text='Watch').last.click(); expect(w.locator('main')).to_contain_text('You are watching'); ok('spectate')
    a.click('#resign'); press(a, 'Resign'); dialog(b, 'You win'); press(a, 'Close'); press(b, 'Close')
    nav(a, 'Friends'); a.locator('[data-rm]').click(); expect(a.locator('main')).to_contain_text('Nothing here'); ok('remove friend')
    nav(a, 'Play'); a.click('#create'); code = a.locator('#invite').inner_text(); a.click('#copy'); a.click('#cancel'); ok('create, copy, cancel invite')
    nav(b, 'Play'); b.fill('#code', code); b.click('#join'); expect(b.locator('#toast')).to_contain_text('no longer open')
    nav(a, 'Play'); a.click('#create'); code = a.locator('#invite').inner_text()
    nav(b, 'Play'); b.fill('#code', code); b.click('#join'); expect(a.locator('#controls')).to_be_visible(); expect(b.locator('#controls')).to_be_visible(); ok('join by invite code')
    b.click('#resign'); press(b, 'Resign'); dialog(a, 'You win'); press(a, 'Close')

    nav(a, 'Leaderboard'); expect(a.locator('#lb')).to_contain_text('Bob')
    for k in ['solved', 'rushBest', 'rating']: a.click(f'[data-s="{k}"]')
    nav(a, 'Game review'); a.locator('main table a').first.click(); expect(a.locator('h1')).to_contain_text('Review'); ok('leaderboard and history')

    a.set_viewport_size({'width': 375, 'height': 740})
    for page in ['home', 'play', 'leaderboard', 'history', 'friends', 'solo/easy']:
        a.goto(URL + '#/' + page); a.wait_for_timeout(200)
        assert a.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'overflow ' + page
    a.screenshot(path='/tmp/mobile.png'); ok('phone layout')
    a.set_viewport_size({'width': 1280, 'height': 800}); a.screenshot(path='/tmp/desktop.png')
    browser.close()

print(len(passed), 'checks passed;', len(errors), 'console errors')
for e in errors: print(' ', e)
sys.exit(1 if errors else 0)
