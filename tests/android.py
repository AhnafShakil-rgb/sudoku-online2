"""Android phone emulation with touch taps (local mode). Start the server first."""
import sys
from playwright.sync_api import sync_playwright, expect
from helpers import solve

URL = 'http://localhost:3000/'
errors = []
def ok(n): print('PASS', n, flush=True)

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    ctx = browser.new_context(**pw.devices['Pixel 7'])
    def page():
        p = ctx.new_page()
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        p.goto(URL)
        return p
    def fits(p): assert p.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'sideways scroll ' + p.url
    def values(p):
        expect(p.locator('.cell')).to_have_count(81)
        return p.eval_on_selector_all('.cell', "els => els.map(e => /^[1-9]$/.test(e.textContent) ? +e.textContent : 0)")
    def put(p, i, d): p.locator('.cell').nth(i).tap(); p.locator(f'.pad [data-d="{d}"]').tap()
    def register(p, name):
        p.fill('#name', name); p.fill('#email', f'{name}@t.com'); p.fill('#pass', 'secret123'); p.locator('#signup').tap()
        expect(p.locator('h1')).to_contain_text(name)

    a = page(); register(a, 'Anna'); fits(a)
    a.evaluate('navigator.serviceWorker.ready.then(() => 1)')
    cdp = ctx.new_cdp_session(a)
    manifest = cdp.send('Page.getAppManifest'); assert not manifest['errors'], manifest['errors']
    ok('app manifest and service worker')
    a.goto(URL + '#/solo/easy'); g = values(a); s = solve(g); fits(a)
    box = a.locator('.board').bounding_box(); pad = a.locator('.pad').bounding_box()
    assert pad['y'] + pad['height'] <= a.viewport_size['height'], 'number pad below the screen'
    for i in range(81):
        if not g[i]: put(a, i, s[i])
    expect(a.locator('#modal h2')).to_have_text('You win!'); ok('full solo game by touch, board and number pad on one screen')
    for name in ['home', 'play', 'daily', 'rush', 'learn', 'watch', 'friends', 'leaderboard', 'history', 'settings']:
        a.goto(URL + '#/' + name); a.wait_for_timeout(150); fits(a)
    ok('all screens fit the phone width')
    b = page(); b.goto(URL + '#/settings'); b.locator('#out').tap(); register(b, 'Ben')
    for p in (a, b):
        p.goto(URL + '#/play'); p.locator('#quick').tap()
    for p in (a, b):
        expect(p.locator('#cover')).to_be_hidden(timeout=15000); expect(p.locator('#erase')).to_be_visible(); fits(p)
    g = values(a); s = solve(g)
    for i in range(81):
        if not g[i]: put(a, i, s[i])
    expect(a.locator('#modal h2')).to_have_text('You win!'); expect(b.locator('#modal h2')).to_have_text('You lost'); ok('two-player race by touch')
    a.goto(URL + '#/home'); a.reload(); ctx.set_offline(True); a.reload()
    expect(a.locator('h1')).to_contain_text('Welcome'); a.goto(URL + '#/solo/medium'); values(a); ok('works offline (local mode)')
    browser.close()

print('console errors:', len(errors))
for e in errors: print(' ', e)
sys.exit(1 if errors else 0)
