import os
from pathlib import Path
import base64
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).parent
photo = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==')
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'), args=['--no-sandbox'])
    for width in (390, 1440):
        page = browser.new_page(viewport={'width': width, 'height': 950}, timezone_id='UTC')
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.clock.set_fixed_time(1797174001000)  # 2026-12-14 00:00 JST
        page.goto((root / 'room-ready.html').as_uri())
        room = page.locator('article.room').filter(has_text='101 号室')
        room.get_by_role('button', name='清掃を開始').click()
        page.locator('#cleanerName').fill('検証員')
        page.locator('#cleanerName').press('Tab')
        for item in page.locator('#checkList input').all():
            item.check()
        page.locator('#finishCleaning').click()
        room.get_by_role('button', name='設備不良 / Defect').click()
        expect(page.locator('#reportRoom')).to_have_value('101')
        page.locator('#holdRoom').check()
        page.locator('#reportText').fill('試験用：設備不良')
        page.locator('#reportPhoto').set_input_files({'name':'fake.png','mimeType':'image/png','buffer':photo})
        page.locator('#saveReport').click()
        expect(page.locator('#reportStatus')).to_contain_text('101 号室に記録')
        expect(room.get_by_role('button', name='利用保留中 · On hold')).to_be_disabled()
        page.reload()
        expect(room.get_by_role('button', name='利用保留中 · On hold')).to_be_disabled()
        page.locator('#timelineDetails summary').click()
        page.once('dialog', lambda dialog: dialog.dismiss())
        page.get_by_role('button', name='対応済みにする').click()
        expect(room.get_by_role('button', name='利用保留中 · On hold')).to_be_disabled()
        page.once('dialog', lambda dialog: dialog.accept())
        page.get_by_role('button', name='対応済みにする').click()
        expect(page.locator('#history')).to_contain_text('利用保留解除')
        room.get_by_role('button', name='利用開始', exact=True).click()
        expect(room.get_by_role('button', name='利用終了')).to_be_visible()

        page.goto((root / 'estimate-follow-up.html').as_uri())
        page.evaluate("""() => {
          const today = dayNumber();
          const iso = offset => new Date((today+offset)*86400000).toISOString().slice(0,10);
          const cases = [
            {project:'提出3日',submittedOn:iso(-3)}, {project:'提出4日',submittedOn:iso(-4)},
            {project:'提出5日',submittedOn:iso(-5)}, {project:'指定未来',submittedOn:iso(-9),followUpOn:iso(1)},
            {project:'指定今日',submittedOn:iso(0),followUpOn:iso(0)}, {project:'不明'},
            {project:'旧データ',days:4}];
          localStorage.setItem('orx_estimates',JSON.stringify(cases.map((item,id)=>({id:String(id),client:'試験',amount:500,staff:'試験',...item}))));
        }""")
        page.reload()
        expect(page.locator('#kpi-urgent')).to_have_text('4件')
        expect(page.locator('.record-card.urgent')).to_have_count(4)
        expect(page.locator('.record-card.warning')).to_have_count(1)
        expect(page.locator('.record-card').filter(has_text='不明')).to_contain_text('期限要確認')
        page.locator('.record-card').filter(has_text='不明').click()
        date = page.evaluate('new Date((dayNumber()-4)*86400000).toISOString().slice(0,10)')
        page.fill('#editSubmitted', date)
        page.get_by_role('button', name='日付を保存').click()
        page.reload()
        expect(page.locator('#kpi-urgent')).to_have_text('5件')

        page.goto((root / 'equipment-deadlines.html').as_uri())
        page.evaluate("""() => {
          localStorage.setItem('orxelia_equip_items',JSON.stringify([-1,0,30,31,60,61].map((day,id)=>({
            id:String(id),category:'点検',name:'試験 '+day,deadline:getRelativeDate(day),assignee:'試験'
          }))));
        }""")
        page.reload()
        expect(page.locator('#kpi-urgent')).to_have_text('3件')
        expect(page.locator('#record-list-container')).to_contain_text('期限切れ (1日経過)')
        expect(page.locator('#record-list-container')).to_contain_text('残り 0日')
        expect(page.locator('#record-list-container')).to_contain_text('残り 31日')
        assert not errors, errors
        print(f'{width}px PASS: room report/hold/reload/release, estimate due-date priority and edit, equipment deadline boundaries')
        page.close()
