const { mainTab, tools, openTool, revealCourseForm } = require('./workspace-navigation.cjs');
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const returningStudent = require('./returningStudent.cjs');

const port = 4341;
const base = `http://localhost:${port}/`;
let browser, context, page, server;
before(async () => {
  server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
  for (let i = 0; i < 70; i++) {
    try { if ((await fetch(base)).ok) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  await returningStudent(context);
  page = await context.newPage();
  page.setDefaultTimeout(12000);
});
after(async () => {
  await browser?.close();
  if (server?.pid) try { process.kill(-server.pid); } catch {}
});
const go = (route) => page.goto(`${base}#${route}`);
const noOverflow = () => page.evaluate(() => {
  const main = document.querySelector('main');
  return document.documentElement.scrollWidth <= innerWidth + 1 && main.scrollWidth <= main.clientWidth + 1;
});

test('mobile workspaces work by keyboard and fit larger text in a short viewport', async () => {
  await page.setViewportSize({ width: 320, height: 390 });
  await go('/library');
  await page.getByRole('heading', { name: 'Library', exact: true }).waitFor();
  const plan = mainTab(page, 'Plan');
  assert.equal(await plan.getAttribute('aria-current'), 'location');
  assert.equal(await tools(page, 'Plan').getByRole('link', { name: 'Library', exact: true }).getAttribute('aria-current'), 'page');
  const learning = mainTab(page, 'Learn & Capture');
  await learning.focus();
  await page.keyboard.press('Enter');
  await tools(page, 'Learn & Capture').getByRole('link', { name: 'Notes', exact: true }).press('Enter');
  await page.getByRole('heading', { name: 'Notes', exact: true }).waitFor();
  assert.equal(await noOverflow(), true);
  await page.evaluate(() => { document.documentElement.dataset.text = 'larger'; });
  try {
    const labels = page.getByTestId('workspace-primary').getByRole('link');
    assert.equal(await labels.count(), 4);
    for (const label of await labels.all()) {
      const box = await label.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= 321 && box.height >= 44);
    }
    await openTool(page, 'Trash');
    await page.getByRole('heading', { name: 'Trash', exact: true }).waitFor();
    const search = await page.getByRole('link', { name: 'Search', exact: true }).boundingBox();
    assert.ok(search.x >= 0 && search.x + search.width <= 321);
  } finally {
    await page.evaluate(() => { document.documentElement.dataset.text = 'standard'; });
  }
});

test('primary tabs return to their homes and keep deep tools easy to reach by keyboard', async () => {
  const destinations = [
    ['Learn & Capture', '/learn', 'learn', 'Go to Notes', '/notes', 'Notes'],
    ['Review', '/review', 'review', 'Open Flashcards', '/cards', 'Flashcards'],
  ];
  for (const width of [320,390,1280]) {
    await page.setViewportSize({ width, height: 760 });
    for (const [area, route, home, action, tool, label] of destinations) {
      await go(tool);
      const tab = mainTab(page, area);
      await tab.focus();
      await page.keyboard.press('Enter');
      await page.waitForURL(url => url.hash === '#' + route);
      const pageHome = page.getByTestId('workspace-home-' + home);
      await pageHome.getByRole('heading', { name:area,level:1,exact:true }).waitFor();
      assert.equal(await tools(page,area).locator('[aria-current="page"]').count(),0);
      assert.equal(await tab.getAttribute('aria-current'),'location');
      assert.ok(await noOverflow(),area+' fits at '+width+'px');
      const shortcut = pageHome.getByRole('link', { name:action,exact:true });
      assert.ok((await shortcut.boundingBox()).height >= 44);
      await shortcut.focus();
      await page.keyboard.press('Enter');
      await page.waitForURL(url => url.hash === '#' + tool);
      await tools(page,area).getByRole('link',{ name:label,exact:true }).and(page.locator('[aria-current="page"]')).waitFor();
      assert.equal(await pageHome.count(),0);
    }
    // Manage's tools are all in its bar, so it opens Settings instead of a page repeating them.
    await go('/trash');
    await mainTab(page,'Manage').focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(url => url.hash === '#/settings');
    await page.getByRole('heading', { name:'Settings',level:1,exact:true }).waitFor();
    await tools(page,'Manage').getByRole('link',{ name:'Settings',exact:true }).and(page.locator('[aria-current="page"]')).waitFor();
    for (const name of ['Connections','Backups','Trash','Academy']) assert.equal(await tools(page,'Manage').getByRole('link',{ name,exact:true }).count(),1);
    assert.equal(await page.locator('.settings-page').locator('a[href="#/trash"], a[href="#/help"]').count(),0,'the page does not repeat the bar');
    assert.ok(await noOverflow(),'Manage fits at '+width+'px');
    await go('/manage');
    await page.waitForURL(url => url.hash === '#/settings');
    await mainTab(page,'Plan').click();
    await page.waitForURL(url => url.hash === '#/');
    await tools(page,'Plan').getByRole('link',{ name:'Today',exact:true }).and(page.locator('[aria-current="page"]')).waitFor();
    assert.equal(await page.getByTestId('workspace-primary').getByRole('link').count(),4);
  }
});

test('the side menu shows every name in full, without a sideways scrollbar, at every text size', async () => {
  // Real scrollbars take up room, as they do with a mouse plugged in. Headless browsers hide them.
  const visible = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  try {
    const context = await visible.newContext({ serviceWorkers: 'block' });
    await returningStudent(context);
    const page = await context.newPage();
    await page.goto(base + '#/settings/school');
    await mainTab(page, 'Manage').waitFor();
    for (const text of ['standard', 'larger']) for (const width of [760, 998, 1280]) {
      await page.setViewportSize({ width, height: 700 });
      const menu = await page.getByTestId('workspace-primary').evaluate((list, size) => {
        document.documentElement.dataset.text = size;
        const edge = list.getBoundingClientRect().right;
        return { sideways: list.scrollWidth - list.clientWidth, bar: list.offsetWidth - list.clientWidth,
          cut: [...list.querySelectorAll('a span')].filter(name => name.getBoundingClientRect().right > edge || name.scrollWidth > name.clientWidth).map(name => name.textContent) };
      }, text);
      assert.deepEqual(menu, { sideways: 0, bar: 0, cut: [] }, `${text} text at ${width}px`);
    }
  } finally { await visible.close(); }
});

test('the homes use balanced phone gutters and follow button alignment', async t => {
  const layoutContext = await browser.newContext({ serviceWorkers: 'block' });
  t.after(() => layoutContext.close());
  await returningStudent(layoutContext);
  const page = await layoutContext.newPage();
  page.setDefaultTimeout(12000);
  const go = route => page.goto(base + '#' + route);
  await go('/courses');
  // Today shows an onboarding screen until the student has something saved.
  await revealCourseForm(page);
  await page.getByLabel('Course name').fill('Geometry');
  await page.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('heading', { name: 'Geometry', exact: true }).waitFor();
  try {
    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: 760 });
      for (const route of ['/learn', '/review', '/']) {
        await go(route);
        const isPlan = route === '/';
        const cards = page.locator(isPlan ? '.daily-home-card' : '.workspace-home-card');
        await cards.first().waitFor();
        for (const card of await cards.all()) {
          const actions = card.locator(isPlan ? '.daily-home-actions .button, .section-head .button' : '.workspace-home-actions .button');
          const box = await card.boundingBox();
          assert.ok(box.x >= 8 && width - box.x - box.width >= 8, 'room at both edges');
          assert.ok(Math.abs(box.x - (width - box.x - box.width)) <= 2, 'balanced gutters');
          assert.ok(box.width >= width - 34, 'card uses almost the whole phone width');
          for (const alignment of ['center', 'left', 'right']) {
            await page.evaluate(value => { document.documentElement.dataset.buttonAlignment = value; }, alignment);
            for (const button of await actions.all()) {
              const b = await button.boundingBox();
              assert.ok(b.height >= 44, 'touch target is tall enough');
              if (alignment === 'center') assert.ok(Math.abs((b.x + b.width / 2) - (box.x + box.width / 2)) <= 2, 'button is centered in its card');
              if (alignment === 'left') assert.ok(b.x < box.x + box.width / 2 - b.width / 2, 'left preference moves the button');
              if (alignment === 'right') assert.ok(b.x > box.x + box.width / 2 - b.width / 2, 'right preference moves the button');
            }
          }
        }
        assert.ok(await page.evaluate(() => document.querySelector('main').scrollWidth <= innerWidth + 1), 'no page overflow at ' + width + 'px');
      }
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await go('/learn');
    const desktop = page.locator('.workspace-home-card');
    await desktop.first().waitFor();
    await desktop.nth(1).waitFor();
    // Both boxes in one go: measured one after the other, anything still loading could move the second.
    const [a, b] = await desktop.evaluateAll(cards => cards.slice(0, 2).map(card => { const box = card.getBoundingClientRect(); return { x: box.x, y: box.y }; }));
    assert.ok(b.x > a.x && b.y === a.y, 'desktop cards still sit side by side');
  } finally {
    await page.evaluate(() => { document.documentElement.dataset.buttonAlignment = 'center'; });
    await page.setViewportSize({ width: 1280, height: 800 });
  }
});

test('the workspace homes read local counts without opening tools or exposing unavailable school features', async () => {
  await go('/review');
  const review = page.getByTestId('workspace-home-review');
  await review.getByText('No saved decks yet').waitFor();
  await review.getByRole('link',{ name:'Open Exam Hall',exact:true }).waitFor();
  await go('/settings/school');
  await page.getByTestId('school-level').selectOption('elementary');
  try {
    await go('/review');
    await review.waitFor();
    assert.equal(await review.getByRole('link',{ name:'Open Exam Hall',exact:true }).count(),0);
    await go('/manage');
    assert.equal(await tools(page,'Manage').getByRole('link',{ name:'Connections',exact:true }).count(),0);
    await tools(page,'Manage').getByRole('link',{ name:'Backups',exact:true }).click();
    await page.waitForURL(url => url.hash === '#/settings/storage?go=backup');
    await page.getByRole('button',{ name:'Create backup',exact:true }).waitFor();
  } finally {
    await go('/settings/school');
    await page.getByTestId('school-level').selectOption('college');
  }
});

test('primary tabs fill the mobile dock with equal widths and keep their labels at Larger text size', async () => {
  try {
    for (const larger of [false, true]) {
      await go('/settings/appearance');
      await page.getByRole('radiogroup', { name: 'Text size', exact: true }).locator('label.segment').filter({ hasText: larger ? /^Larger$/ : /^Standard$/ }).click();
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 760 });
        for (const [index, name] of ['Plan', 'Learn & Capture', 'Review', 'Manage'].entries()) {
          const link = mainTab(page, name);
          await link.click();
          await page.waitForURL(url => url.hash === ['#/', '#/learn', '#/review', '#/settings'][index]);
          await link.and(page.locator('[aria-current="location"]')).waitFor();
          assert.equal(await link.getAttribute('aria-current'), 'location');
        }
        const layout = await page.getByTestId('workspace-primary').evaluate(grid => {
          const rect = node => node.getBoundingClientRect().toJSON();
          return {
            dock: rect(grid.closest('nav')),
            tabs: [...grid.children].map(tab => {
              const label = tab.querySelector('span');
              const range = new Range();
              range.selectNodeContents(label);
              return { ...rect(tab), lines: [...range.getClientRects()].map(r => r.toJSON()) };
            }),
          };
        });
        const { dock, tabs } = layout;
        assert.equal(tabs.length, 4);
        assert.equal(await noOverflow(), true);
        const labelLines = tabs.flatMap(tab => tab.lines.map(line => ({ line, tab })));
        for (const { line, tab } of labelLines) {
          assert.ok(line.left >= tab.left - 1 && line.right <= tab.right + 1, 'label stays in its tab');
        }
        if (width > 720) {
          assert.ok(dock.width < width / 2 && tabs.every(tab => Math.abs(tab.left - tabs[0].left) < 1), 'wide screens keep the sidebar');
          continue;
        }
        assert.ok(tabs[0].left - dock.left <= 6.5 && dock.right - tabs[3].right <= 6.5, 'full safe width with balanced gutters');
        for (const [index, tab] of tabs.entries()) {
          assert.ok(tab.width >= (width - 30) / 4 - .25 && tab.height >= 64, 'wide tap target');
          assert.ok(Math.abs(tab.width - tabs[0].width) <= .5 && Math.abs(tab.height - tabs[0].height) <= .5, 'equal-size tabs');
          assert.ok(tab.top - dock.top >= 7 && dock.bottom - tab.bottom >= 9, 'room above and below each tab');
          if (index) assert.ok(tab.left - tabs[index - 1].right >= 5.5, 'gap between targets');
        }
        assert.ok(tabs[1].lines.length <= 2, 'Learn & Capture fits on at most two lines');
      }
    }
  } finally {
    await go('/settings/appearance');
    await page.getByRole('radiogroup', { name: 'Text size', exact: true }).locator('label.segment').filter({ hasText: /^Standard$/ }).click();
  }
});

test('the refresh keeps the main pages usable across widths with light and dark contrast', async () => {
  const destinations = [
    ['/', /^Today|^Start with one/], ['/courses', 'Courses'], ['/library', 'Library'], ['/planner', 'Planner'],
    ['/calendar', 'Study Forge Calendar'], ['/study', 'Study'], ['/notes', 'Notes'],
    ['/record', 'Record a lecture'], ['/settings', 'Settings'], ['/cards', 'Flashcards'],
    ['/practice', 'Practice'], ['/progress', 'Progress'],
  ];
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 760 });
    for (const [route, heading] of destinations) {
      await go(route);
      await page.getByRole('heading', { name: heading, exact: true, level: 1 }).waitFor();
      assert.ok(await noOverflow(), `${route} at ${width}px`);
      if (route === '/') {
        const add = await page.getByRole('button', { name: 'Add', exact: true }).boundingBox();
        assert.ok(add.x >= 0 && add.x + add.width <= width + 1, 'Add stays on screen');
      }
    }
  }
  const { contrastRatio } = await import('../src/data/statusRules.ts');
  const colors = async () => page.evaluate(() => {
    const css = getComputedStyle(document.documentElement);
    return Object.fromEntries(['ground','raised','paper','muted','accent','accent-soft','accent-text','on-accent'].map(name => [name, css.getPropertyValue('--'+name).trim()]));
  });
  // Explicit mode selection avoids depending on the machine's OS setting.
  const switchMode = page.getByTestId('theme-toggle');
  for (const dark of [false, true]) {
    const shown = await switchMode.getAttribute('data-shows');
    if ((shown === 'sun') !== dark) await switchMode.click();
    const palette = await colors();
    for (const [a, b] of [['paper','ground'],['muted','ground'],['muted','raised'],['accent-text','accent-soft'],['on-accent','accent']]) {
      assert.ok(contrastRatio(palette[a], palette[b]) >= 4.5, `${dark ? 'dark' : 'light'} ${a}/${b}`);
    }
  }
});

test('Calendar links and Library buttons announce the active view and work by keyboard', async () => {
  await go('/calendar');
  const views = page.getByRole('navigation', { name: 'Calendar views' });
  await page.getByRole('link', { name: 'Add to calendar' }).waitFor();
  const deadlines = views.getByRole('link', { name: 'Deadline Calendar' });
  await deadlines.focus();
  await page.keyboard.press('Enter');
  await views.getByRole('link', { name: 'Deadline Calendar' }).and(page.locator('[aria-current=page]')).waitFor();
  await go('/library');
  const personal = page.getByRole('group', { name: 'Library view' }).getByRole('button', { name: 'Personal library' });
  await personal.focus();
  await page.keyboard.press('Space');
  await page.getByRole('group', { name: 'Library view' }).getByRole('button', { name: 'Personal library', pressed: true }).waitFor();
});


test('the My Schedule tab can return to Calendar without forgetting the selected month', async () => {
  await go('/calendar?view=plan&month=2027-02&day=2027-02-16');
  const views = page.getByRole('navigation', { name: 'Calendar views' });
  await views.getByRole('link', { name: 'My Schedule' }).click();
  await views.getByRole('link', { name: 'My Schedule' }).and(page.locator('[aria-current=page]')).waitFor();
  await views.getByRole('link', { name: 'Deadline Calendar' }).click();
  assert.match(page.url(), /month=2027-02/);
  assert.match(page.url(), /day=2027-02-16/);
  await views.getByRole('link', { name: 'Deadline Calendar' }).and(page.locator('[aria-current=page]')).waitFor();
});

test('site-wide audit: the main non-editor tools fit phone and desktop views in both themes', async () => {
  await go('/settings/appearance');
  const views = [
    '/courses', '/calendar/my-schedule', '/schedule', '/schedule/add', '/courses/gpa', '/library', '/import-from-files',
    '/planner', '/calendar', '/calendar?view=plan', '/calendar?view=deadlines',
    '/calendar/print-study-plan', '/search', '/notes', '/notes/citations',
    '/record', '/study', '/study/reference', '/study/focus', '/cards', '/practice', '/exams',
    '/progress', '/trash', '/settings', '/settings/school', '/settings/appearance', '/help',
  ];
  const problems = [];
  for (const [width, theme, size] of [[320, 'light', 'standard'], [390, 'dark', 'standard'], [1280, 'light', 'standard'], [320, 'dark', 'larger']]) {
    await page.setViewportSize({ width, height: 760 });
    await page.evaluate(([value, textSize]) => {
      localStorage.setItem('study-forge-theme', value);
      localStorage.setItem('study-forge-text', textSize);
    }, [theme, size]);
    await page.reload();
    for (const route of views) {
      await go(route);
      await page.locator('main h1').first().waitFor();
      await page.waitForFunction(([theme, size]) => document.documentElement.dataset.theme === theme
        && document.documentElement.dataset.text === size, [theme, size]);
      if (!(await noOverflow())) problems.push(`${route} at ${width} (${theme}, ${size})`);
      if (await page.getByRole('heading', { name: /Something went wrong/ }).count()) problems.push(`${route} rendered an error boundary`);
      if (await page.getByRole('heading', { name: "This page doesn't exist", exact: true }).count()) problems.push(`${route} did not resolve`);
    }
  }
  assert.deepEqual(problems, []);
});

test('cross-site workspace tools use full-sized separated controls without covering one another', async () => {
  const groups = [
    ['/calendar', 'Calendar tools'], ['/study', 'Study tools'], ['/notes', 'Writing and study tools'],
    ['/practice', 'Practice tools'], ['/cards', 'Flashcard tools'], ['/planner', 'Planner tools'],
  ];
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    for (const [route, name] of groups) {
      await go(route);
      const group = page.getByRole('navigation', { name, exact: true });
      await group.waitFor();
      const boxes = await group.getByRole('link').evaluateAll(links => links
        .filter(link => link.getClientRects().length)
        .map(link => ({ text: link.textContent.trim(), looksLikeButton: link.classList.contains('button'),
          ...(link.getBoundingClientRect().toJSON()) })));
      assert.ok(boxes.length, `${route} has workspace actions`);
      for (const [index, box] of boxes.entries()) {
        assert.ok(box.looksLikeButton && box.height >= 44, `${route} ${width}px: ${box.text}`);
        assert.ok(box.left >= 0 && box.right <= width + 1, `${box.text} remains on screen`);
        for (const next of boxes.slice(index + 1)) {
          const x = Math.min(box.right, next.right) - Math.max(box.left, next.left);
          const y = Math.min(box.bottom, next.bottom) - Math.max(box.top, next.top);
          assert.ok(x <= -5 || y <= -5, `${route} ${width}px: ${box.text} and ${next.text} are separated`);
        }
      }
    }
  }
});
