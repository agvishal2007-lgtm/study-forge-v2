const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

test('secondary controls are legible, outlined, and easy to tap on narrow and wide layouts', async () => {
  const port = process.env.SF_ACTION_LAYOUT_PORT || '4975';
  const url = 'http://localhost:' + port + '/';
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', port, '--strictPort'], {
    cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true,
  });
  let browser;
  try {
    for (let i = 0; i < 80; i++) {
      try { if ((await fetch(url)).ok) break; } catch {}
      await new Promise((resolve) => setTimeout(resolve, 125));
    }
    browser = await chromium.launch();
    for (const width of [320, 390, 768, 1280]) {
      const context = await browser.newContext({ viewport: { width, height: 820 }, serviceWorkers: 'block' });
      try {
        await returningStudent(context);
        await context.addInitScript(() => localStorage.setItem('study-forge-text', 'larger'));
        const page = await context.newPage();
        await page.goto(url + '#/courses/gpa');
        await page.getByRole('heading', { name: /GPA/ }).first().waitFor();
        const add = page.getByRole('button', { name: /add (another )?course/i });
        await add.click();
        const remove = page.getByRole('button', { name: 'Remove course 2', exact: true });
        await remove.waitFor();
        const style = await remove.evaluate((el) => {
          const css = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return { height: r.height, width: r.width, left: r.left, right: r.right, border: css.borderTopStyle, decorated: css.textDecorationLine };
        });
        assert.ok(style.height >= 44 && style.width >= 44, JSON.stringify({ width, style }));
        assert.ok(style.left >= 0 && style.right <= width + 1, JSON.stringify({ width, style }));
        assert.equal(style.border, 'solid');
        assert.equal(style.decorated, 'none');
        await remove.hover();
        assert.equal(await remove.evaluate((el) => getComputedStyle(el).textDecorationLine), 'none');
        await remove.focus();
        await remove.press('Enter');
        await remove.waitFor({ state: 'detached' });
      } finally { await context.close(); }
    }
  } finally {
    await browser?.close();
    try { process.kill(-server.pid); } catch {}
  }
});
