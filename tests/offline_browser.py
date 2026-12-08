"""Offline render only: no navigation, no Telegram SDK, no server/network claims."""
import pathlib,json,shutil
from playwright.sync_api import sync_playwright,expect
root=pathlib.Path(__file__).resolve().parents[1]
checks=[]
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path=shutil.which('chromium') or None)
    page=browser.new_page(viewport={'width':390,'height':844}); errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.route('**/*',lambda route:route.abort())
    page.set_content((root/'clients/work_translator_client.html').read_text(),wait_until='domcontentloaded')
    for width in (320,390,1440):
        page.set_viewport_size({'width':width,'height':844})
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),width
        checks.append(f'no horizontal overflow at {width}px')
    page.set_viewport_size({'width':390,'height':844})
    assert not page.locator('#resultPanel').is_visible();checks.append('empty result panel hidden')
    assert page.locator('#translateBtn').inner_text() == 'Перевести';checks.append('human-readable primary action')
    page.screenshot(path=str(root/'evidence/translator_390_empty.png'),full_page=True)
    page.locator('#draftRuInput').fill('Я не могу выполнить дополнительные правки бесплатно. Стоимость — 500 долларов.')
    page.locator('[data-tone="boundaries"]').click();expect(page.locator('[data-tone="boundaries"]')).to_have_attribute('aria-pressed','true');checks.append('tone selection')
    page.screenshot(path=str(root/'evidence/translator_390_offline.png'),full_page=True)
    page.locator('#translateBtn').click();expect(page.locator('#errorBanner')).to_contain_text('внутри Telegram');checks.append('no-auth rejection')
    expect(page.locator('#draftRuInput')).to_have_value('Я не могу выполнить дополнительные правки бесплатно. Стоимость — 500 долларов.')
    checks.append('draft retained after error')
    page.locator('#clearBtn').click();expect(page.locator('#draftRuInput')).to_have_value('');checks.append('clear button')
    expect(page.locator('#copyBtn')).to_be_disabled();assert page.locator('#buyPackBtn').count()==0;checks.append('copy disabled without result; no payment button')
    assert not errors,errors;checks.append('no uncaught JS errors')
    browser.close()
report={'status':'PASS','scope':'offline HTML layout and no-auth UI only','count':len(checks),'checks':checks,'browser_e2e':'Not covered by this offline check; run browser_acceptance.py separately'}
(root/'evidence/browser-offline-results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));print(json.dumps(report,ensure_ascii=False,indent=2))
