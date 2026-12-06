# Phone-viewport screenshots of the live widget and dashboard (box-only helper, not part of the product).
import os, sys, time
from playwright.sync_api import sync_playwright
OUT = '/workspace/bab-engine'
URL = 'https://kfairley9999.github.io/build-a-bot-engine/'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=3, is_mobile=True, has_touch=True)
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL, wait_until='networkidle')
    pg.screenshot(path=f'{OUT}/shots/01-demo-site-phone.png')
    host = pg.locator('[data-bab]')
    pg.evaluate("BuildABot.open()")
    box = lambda s: pg.locator('[data-bab]').locator(s)
    box('.b.a').first.wait_for(timeout=15000)
    def say(t):
        n = box('.b.a').count()
        box('textarea').fill(t); box('textarea').press('Enter')
        pg.wait_for_function(f"document.querySelector('[data-bab]').shadowRoot.querySelectorAll('.b.a').length > {n}", timeout=30000)
        time.sleep(0.4)
    def tap(label):
        n = box('.b.a').count()
        box(f'.q button:has-text("{label}")').click()
        pg.wait_for_function(f"document.querySelector('[data-bab]').shadowRoot.querySelectorAll('.b.a').length > {n}", timeout=30000)
        time.sleep(0.4)
    say('How much does turf cost? And is it safe for my dog?')
    pg.screenshot(path=f'{OUT}/widget-answering-phone.png')
    tap('Pet area')
    tap('Under 500 sq ft')
    tap('As soon as possible')
    say('91106')
    say("I'm Test Maria")
    say('kfairley9999-8h3zwh@mail.grokbot.com')
    box('.cta a').first.wait_for(timeout=10000)
    pg.screenshot(path=f'{OUT}/widget-qualified-phone.png')
    # Dashboard
    pw = open(os.path.expanduser('~/.config/data-keys/bab-sunline-turf.password')).read().strip()
    d = ctx.new_page()
    d.goto('https://bab-engine.kfairley9999.workers.dev/dashboard/sunline-turf')
    d.fill('input[type=password]', pw); d.click('button.pri')
    d.wait_for_selector('a.card', timeout=15000)
    d.screenshot(path=f'{OUT}/dashboard-phone.png')
    d.click('a.card >> nth=0'); d.wait_for_selector('.msg')
    d.screenshot(path=f'{OUT}/dashboard-lead-phone.png', full_page=True)
    print('errors:', errs)
    b.close()
