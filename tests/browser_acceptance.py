"""Optional local browser checks; requires Python Playwright and Chromium.
External Telegram JS and LLM are fixture substitutes, API is the actual Node HTTP server.
"""
import json, subprocess, pathlib, time, shutil
from playwright.sync_api import sync_playwright, expect
root=pathlib.Path(__file__).resolve().parents[1]
server=subprocess.Popen(['node','--experimental-strip-types','tests/browser_fixture_server.ts'],cwd=root,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
checks=[]
try:
    settings=json.loads(server.stdout.readline()); base=settings['base']; init=settings['initData']
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True,executable_path=shutil.which("chromium") or None)
        context=browser.new_context(viewport={'width':390,'height':844},permissions=['clipboard-read','clipboard-write'])
        page=context.new_page(); errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
        page.route('https://telegram.org/js/telegram-web-app.js',lambda r:r.fulfill(content_type='application/javascript',body='window.Telegram={WebApp:{initData:'+json.dumps(init)+',ready(){},expand(){}}};'))
        page.goto(base+'/work-translator')
        for w in [320,390,1440]:
            page.set_viewport_size({'width':w,'height':844});assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),f'overflow at {w}';checks.append(f'no horizontal overflow: {w}px')
        page.set_viewport_size({'width':390,'height':844})
        page.locator('#draftRuInput').fill('Я не могу выполнить дополнительную работу бесплатно. Стоимость — 500 долларов.')
        page.locator('[data-tone="boundaries"]').click();expect(page.locator('[data-tone="boundaries"]')).to_have_attribute('aria-pressed','true');checks.append('tone selection')
        page.locator('#translateBtn').click();expect(page.locator('#translatedBox')).to_contain_text('I cannot complete');expect(page.locator('#statusText')).to_have_text('Перевод готов');checks.append('real HTTP path: signed request → synthetic upstream → result')
        page.locator('#backSection summary').click();expect(page.locator('#backTranslation')).to_be_visible();expect(page.locator('#backTranslation')).to_contain_text('500 долларов');checks.append('back translation visible')
        page.locator('#copyBtn').click();expect(page.locator('#copyBtn')).to_have_text('Скопировано');assert 'I cannot complete' in page.evaluate('navigator.clipboard.readText()');checks.append('clipboard copied')
        page.screenshot(path=str(root/'evidence/translator_390.png'),full_page=True)
        page.locator('#draftRuInput').fill('LOCAL_FAIL');page.locator('#translateBtn').click();expect(page.locator('#errorBanner')).to_be_visible();expect(page.locator('#draftRuInput')).to_have_value('LOCAL_FAIL');expect(page.locator('#copyBtn')).to_be_disabled();checks.append('upstream failure retains draft and hides stale result')
        page.locator('#draftRuInput').fill('Повторный запрос 500');page.locator('#translateBtn').click();expect(page.locator('#statusText')).to_have_text('Перевод готов');expect(page.locator('#quotaPill')).to_have_text('Запросов: 0');checks.append('successful request after failure')
        page.locator('#translateBtn').click();expect(page.locator('#paywallBanner')).to_be_visible();expect(page.locator('#paywallBanner')).to_contain_text('Покупки пока отключены');assert page.locator('#buyPackBtn').count()==0;checks.append('quota exhausted, payment unavailable')
        page.locator('#clearBtn').click();expect(page.locator('#draftRuInput')).to_have_value('');checks.append('clear draft')
        other=context.new_page();other.route('https://telegram.org/js/telegram-web-app.js',lambda r:r.fulfill(content_type='application/javascript',body=''));other.goto(base+'/work-translator');other.locator('#draftRuInput').fill('текст');other.locator('#translateBtn').click();expect(other.locator('#errorBanner')).to_contain_text('внутри Telegram');checks.append('no Telegram auth: explicit rejection')
        assert not errors, errors;checks.append('no uncaught client errors')
        browser.close()
finally:
    server.terminate();server.wait(timeout=10)
report={'status':'PASS','scope':'Chromium; Telegram SDK fixture + synthetic upstream + test quota store; real local HTTP/API','count':len(checks),'checks':checks}
(root/'evidence/browser-results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)); print(json.dumps(report,ensure_ascii=False,indent=2))
