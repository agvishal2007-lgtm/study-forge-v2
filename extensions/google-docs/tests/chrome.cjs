const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('node:http');
(async () => {
  const dir = path.resolve(__dirname, '..');
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'rubric-extension-'));
  let browser, shell, server;
  const previewOnly = process.env.PREVIEW_ONLY === '1';
  try {
    let page, url;
    if (previewOnly) {
      const assets = {'/panel.html':'text/html','/panel.css':'text/css','/panel.mjs':'text/javascript','/review.mjs':'text/javascript','/docs-panel.mjs':'text/javascript','/docs-connect/documents.mjs':'text/javascript'};
      server = createServer(async (req, res) => {
        const type = assets[req.url];
        if (!type) { res.writeHead(404).end(); return; }
        res.writeHead(200, {'Content-Type': type}).end(await fs.readFile(path.join(dir, req.url.slice(1))));
      });
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
      url = 'http://127.0.0.1:' + server.address().port + '/panel.html';
      shell = await chromium.launch();
      page = await shell.newPage({width:340,height:750,viewport:{width:340,height:750}});
    } else {
      browser = await chromium.launchPersistentContext(profile, {
        executablePath: process.env.TEST_CHROME,
        headless: true,
        ignoreDefaultArgs: ['--disable-extensions'],
        args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir],
        viewport: { width: 340, height: 750 },
      });
      const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent('serviceworker', {timeout: 12000});
      await worker.evaluate(() => chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}));
      const behavior = await worker.evaluate(() => chrome.sidePanel.getPanelBehavior());
      assert.equal(behavior.openPanelOnActionClick, true);
      page = await browser.newPage();
      url = 'chrome-extension://' + new URL(worker.url()).host + '/panel.html';
    }
    page.setDefaultTimeout(8000);
    const errors = [];
    const remote = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', req => { if (/^https?:/.test(req.url()) && !req.url().startsWith('http://127.0.0.1:')) remote.push(req.url()); });
    await page.goto(url);
    await page.getByRole('button', {name:'Try a sample'}).click();
    await page.getByRole('button', {name:'Review draft'}).click();
    await page.getByRole('heading', {name:'Rubric evidence'}).waitFor();
    assert.match(await page.locator('#criteria').innerText(), /Add at least \d+ words/);
    assert.match(await page.locator('#criteria').innerText(), /Exact phrase found/);
    assert.match(await page.locator('#criteria').innerText(), /Needs your review/);
    assert.match(await page.locator('#score').innerText(), /No estimate yet/);
    await page.getByLabel('Your points out of 10').first().fill('7');
    assert.match(await page.locator('#score').innerText(), /7–22 out of 25 points/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.getByLabel('Draft snapshot').fill('<img src="https://example.invalid" onerror="throw 42">');
    assert.equal(await page.getByRole('heading', {name:'Rubric evidence'}).isVisible(), false);
    await page.getByRole('button', {name:'Review draft'}).click();
    await page.getByRole('heading', {name:'Rubric evidence'}).waitFor();
    assert.equal(await page.locator('img').count(), 0);
    assert.deepEqual(remote, []);
    assert.deepEqual(errors, []);
    await page.getByRole('button', {name:'Clear', exact:true}).click();
    assert.equal(await page.getByLabel('Draft snapshot').inputValue(), '');
    console.log((previewOnly ? 'Panel preview in Chromium' : 'Unpacked Chrome extension') + ': scoring, refresh invalidation, width and no remote requests passed.');
  } finally {
    await browser?.close();
    await shell?.close();
    server?.close();
    await fs.rm(profile, {recursive:true,force:true});
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
