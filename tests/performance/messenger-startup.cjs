// Run the real messages controller through deliberately separated auth, branch,
// and message responses. Settled-layout tests cannot catch the legacy tab flash.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const html = fs.readFileSync('messages.html', 'utf8');
const controller = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
  .map(match => match[1]).filter(Boolean).at(-1);

(async () => {
  const browser = await chromium.launch({headless: true});
  try {
    for (const width of [320, 390, 768]) {
      for (const manager of [true, false]) {
        const page = await browser.newPage({viewport: {width, height: 850}});
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('https://oms.test/**', route => {
          const path = new URL(route.request().url()).pathname.slice(1);
          try {
            let body = fs.readFileSync(path);
            if (path.endsWith('.html')) body = body.toString().replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
            return route.fulfill({body, contentType: path.endsWith('.css') ? 'text/css' : path.endsWith('.svg') ? 'image/svg+xml' : 'text/html'});
          } catch { return route.fulfill({status: 404, body: ''}); }
        });
        for (const visit of ['first visit', 'return visit']) {
          await page.goto('https://oms.test/messages.html');
          await page.evaluate(() => {
            window.startupSamples = [];
            const sample = () => {
              const old = document.querySelector('.mail-tabs');
              const notice = document.querySelector('#announcementButton');
              window.startupSamples.push({
                legacyWidth: old?.getBoundingClientRect().width || 0,
                noticeWidth: notice?.getBoundingClientRect().width || 0,
                tabsY: document.querySelector('.hub-tabs').getBoundingClientRect().y
              });
              requestAnimationFrame(sample);
            };
            requestAnimationFrame(sample);
            window.omgSession = {require: () => new Promise(resolve => window.releaseAuth = resolve)};
            window.NoticeComposer = {init() {}, opened() {}};
            window.OMSTargetPicker = {mount: () => ({setItems() {}, setValue() {}})};
            window.StaffConversations = {init() {}, show() {}, setProperties() {}, setQuery() {}, update() {}};
            window.ReportInbox = {init() {}, show() {}, setProperties() {}, search() {}, refreshCount() {}};
            window.NotificationBot = {init() {}, search() {}, update() {}};
            window.GuestSupport = {call: () => new Promise(resolve => window.releaseBranches = () => resolve({properties: [{id: 'one', name: 'One Minute'}]}))};
            window.omgSupabase = {rpc: name => new Promise(resolve => {
              if (name === 'list_property_messages') window.releaseMessages = manager => resolve({data: {ok: true, can_manage: manager, messages: [], recipients: [], unread_count: 0}});
              else window.releaseBranches = () => resolve({data: {ok: true, properties: [{property_id: 'one', property_name: 'One Minute', is_own: true}]}});
            })};
          });
          for (const name of ['page-transition.js', 'oms-shell.js', 'property-selector.js', 'message-hub.js']) {
            await page.addScriptTag({path: name});
          }
          await page.addScriptTag({content: controller});
          const checkPending = async phase => {
            await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            assert(await page.locator('.mail-tabs').isHidden(), `${width}px ${visit} ${phase}: legacy full-width notice must never paint`);
            assert.equal(await page.locator('.hub-tabs').getAttribute('aria-busy'), 'true');
            assert(await page.locator('#announcementButton').count() === 0 || await page.locator('#announcementButton').isHidden(), 'notice is not exposed before permission response');
          };
          await checkPending('authentication pending');
          const initialRow = await page.locator('.hub-tabs').boundingBox();
          await page.evaluate(manager => releaseAuth({accessToken: 'fixture', sessionKind: manager ? 'owner' : 'staff', propertyId: 'one'}), manager);
          await page.waitForFunction(() => typeof releaseBranches === 'function');
          await checkPending('branches pending');
          await page.evaluate(() => releaseBranches());
          await page.waitForFunction(() => !!document.querySelector('#hubProperty .property-picker-button'));
          await checkPending('messages pending');
          await page.evaluate(manager => releaseMessages(manager), manager);
          await page.waitForFunction(() => document.querySelector('.hub-tabs').getAttribute('aria-busy') === 'false');
          assert.equal(await page.locator('#announcementButton').isVisible(), manager);
          const finalRow = await page.locator('.hub-tabs').boundingBox();
          assert.equal(finalRow.y, initialRow.y, 'initial legacy notice must not displace the final tab row');
          assert.equal(finalRow.height, initialRow.height);
          const samples = await page.evaluate(() => startupSamples);
          assert(samples.every(sample => sample.legacyWidth === 0), 'no animation frame exposes the legacy notice');
          assert(samples.every(sample => sample.noticeWidth < 100), 'compact header notice never stretches');
          if (manager) {
            await page.getByRole('button', {name: '공지', exact: true}).click();
            assert(await page.locator('#composeOverlay').isVisible(), 'the real announcement composer still opens');
          }
          console.log(`PASS ${width}px ${manager ? 'owner' : 'staff'} ${visit}: no legacy notice flash, stable tab position, authorized compact notice`);
        }
        assert.deepEqual(errors, []);
        await page.close();
      }
    }
  } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});
