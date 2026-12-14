const { mainTab, tools, openTool, revealCourseForm } = require('./workspace-navigation.cjs');
// Sign-in, separate accounts on one computer, and syncing between devices, in real browsers.
// Each "device" is a separate browser profile. The online service is a local stand-in.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');
const { createServer } = require('./fakeAccountServer.cjs');

const URL_BASE = 'http://localhost:4179/';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-account-'));
const shots = path.join(__dirname, '..', 'test-output');
fs.mkdirSync(shots, { recursive: true });
const PICTURE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs=';
const ALICE = { uid: 'alice-uid', email: 'alice@tcnj.edu', photoURL: PICTURE };
const BOB = { uid: 'bob-uid', email: 'bob@gmail.com' };
const textFile = path.join(work, 'chapter.txt');
fs.writeFileSync(textFile, 'Chapter one text\n');

let preview;
let fake;
const open = new Map();

async function device(name, user) {
  let entry = open.get(name);
  if (!entry) {
    const context = await chromium.launchPersistentContext(path.join(work, name), { viewport: { width: 1280, height: 800 } });
    await returningStudent(context);
    const page = context.pages()[0] ?? (await context.newPage());
    entry = { context, page, errors: [] };
    page.on('pageerror', (error) => entry.errors.push(error.message));
    open.set(name, entry);
  }
  if (user !== undefined) await entry.context.addInitScript(`window.__testSignIn = ${JSON.stringify(user)};`);
  await entry.page.goto(URL_BASE);
  return entry.page;
}
const close = async (name) => {
  await open.get(name)?.context.close();
  open.delete(name);
};
async function openMenu(page) {
  if (!(await page.getByTestId('account-dropdown').count())) await page.getByRole('button', { name: /Account menu for/ }).click();
  await page.getByTestId('account-dropdown').waitFor();
}
const nav = openTool;
const signInButton = (page) => page.getByRole('navigation', { name: 'Account' }).getByRole('link', { name: 'Log In / Sign Up', exact: true });
const googleButton = (page) => page.getByRole('button', { name: 'Continue with Google' });
const signOutButton = async (page) => {
  await openMenu(page);
  await page.getByTestId('account-dropdown').getByRole('button', { name: 'Sign out' }).click();
};
async function signIn(page) {
  await signInButton(page).click();
  await googleButton(page).click();
  await page.getByRole('button', { name: /Account menu for/ }).waitFor();
  await nav(page, 'Settings');
  await page.getByTestId('sync-status').waitFor();
}
const status = (page) => page.getByTestId('sync-status');
async function saved(page) {
  await nav(page, 'Settings');
  await page.getByRole('button', { name: 'Save online now' }).click();
  await page.locator('[data-testid=sync-status][data-phase=synced]').waitFor();
}
async function addCourse(page, name) {
  await nav(page, 'Courses');
  await revealCourseForm(page);
  await page.getByLabel('Course name').fill(name);
  await page.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('heading', { name }).waitFor();
}
async function addNote(page, title, body) {
  await nav(page, 'Notes');
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByLabel('Title').fill(title);
  await page.locator('textarea.note-body').fill(body);
  await page.getByTestId('save-status').getByText('Saved').waitFor();
}
async function openNote(page, title) {
  await nav(page, 'Notes');
  await page.getByRole('link', { name: title, exact: true }).click();
  await page.locator('textarea.note-body').waitFor();
}

before(async () => {
  fake = createServer();
  await new Promise((resolve) => fake.server.listen(4199, resolve));
  preview = spawn('npx', ['vite', 'preview', '--port', '4179', '--strictPort', '--outDir', 'dist-account'], { cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(URL_BASE)).ok) break; } catch { /* still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
});

after(async () => {
  for (const name of [...open.keys()]) await close(name);
  if (preview) process.kill(-preview.pid);
  fake.server.closeAllConnections?.();
  fake.server.close();
  fs.rmSync(work, { recursive: true, force: true });
});

test('everything works with no account and contacts nothing online', async () => {
  const page = await device('laptop');
  await addNote(page, 'Guest note', 'Written with no account');
  await addCourse(page, 'Guest course');
  await nav(page, 'Settings');
  await signInButton(page).waitFor();
  await page.screenshot({ path: path.join(shots, 'account-signed-out.png') });
  assert.equal(fake.state.pushes, 0);
  await page.getByText('whoever runs this site could technically view it').waitFor();
});

test('the sign-in button waits until sign-in can open immediately', async () => {
  await device('laptop');
  await close('laptop');
  const entry = await chromium.launchPersistentContext(path.join(work, 'laptop'), { viewport: { width: 1280, height: 800 } });
  await returningStudent(entry);
  const slow = entry.pages()[0] ?? (await entry.newPage());
  await slow.route('**/testBackend-*.js', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.continue();
  });
  await slow.goto(URL_BASE);
  await signInButton(slow).click();
  assert.equal(await googleButton(slow).isDisabled(), true);
  await slow.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent === 'Continue with Google' && !b.disabled));
  await entry.close();
});

test('two panels scroll separately, each with its own scrollbar when it needs one', async () => {
  const entry = await chromium.launchPersistentContext(path.join(work, 'layout'), { viewport: { width: 1000, height: 220 }, ignoreDefaultArgs: ['--hide-scrollbars'] });
  await returningStudent(entry);
  const page = entry.pages()[0] ?? (await entry.newPage());
  await page.goto(`${URL_BASE}#/settings/all`);
  await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
  const read = () => page.evaluate(() => {
    const left = document.querySelector('.nav-links');
    const right = document.querySelector('main');
    return {
      left: left.scrollTop, right: right.scrollTop,
      leftFits: left.scrollHeight <= left.clientHeight, rightFits: right.scrollHeight <= right.clientHeight,
      leftBar: getComputedStyle(left).overflowY, rightBar: getComputedStyle(right).overflowY,
      leftWidth: left.offsetWidth - left.clientWidth, rightWidth: right.offsetWidth - right.clientWidth,
    };
  });
  const start = await read();
  assert.equal(start.leftBar, 'auto');
  assert.equal(start.rightBar, 'scroll');
  assert.ok(start.leftWidth > 0 && start.rightWidth > 0, 'both scrollbars take up real space');
  assert.equal(start.leftFits, false);
  assert.equal(start.rightFits, false);
  await page.evaluate(() => { document.querySelector('main').scrollTop = 150; });
  let now = await read();
  assert.ok(now.right > 0);
  assert.equal(now.left, 0, 'scrolling the section leaves the buttons alone');
  await page.evaluate(() => { document.querySelector('main').scrollTop = 0; document.querySelector('.nav-links').scrollTop = 60; });
  now = await read();
  assert.ok(now.left > 0);
  assert.equal(now.right, 0, 'scrolling the buttons leaves the section alone');
  await page.setViewportSize({ width: 1000, height: 800 });
  // With room for every tab, a scrollbar would only squeeze the names.
  now = await read();
  assert.equal(now.leftFits, true);
  assert.equal(now.leftWidth, 0, 'no scrollbar when there is nothing to scroll');
  assert.ok(now.rightWidth > 0, 'the section keeps its scrollbar');
  await page.screenshot({ path: path.join(shots, 'layout-two-panels.png') });
  assert.equal(await page.locator('.nav-links').getByRole('link', { name: 'Settings' }).count(), 0, 'Settings left the sidebar');
  await entry.close();
});

test('the account controls stay at the top right on every screen', async () => {
  const page = await device('laptop');
  for (const name of ['Today', 'Courses', 'Library', 'Study', 'Notes', 'Record']) {
    await openTool(page, name);
    const box = await signInButton(page).boundingBox();
    assert.ok(box.x > 900, `${name}: Sign in is on the right`);
    assert.ok(box.y < 60, `${name}: Sign in is at the top`);
  }
  await page.screenshot({ path: path.join(shots, 'layout-signed-out.png') });
  await close('laptop');
});

test('closing the sign-in window is quiet, and a school block explains what to do', async () => {
  const page = await device('laptop', 'auth/popup-closed-by-user');
  await nav(page, 'Settings');
  await signInButton(page).click();
  await googleButton(page).click();
  await googleButton(page).waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent === 'Continue with Google' && !b.disabled));
  assert.equal(await page.getByRole('alert').count(), 0);
  await close('laptop');
  const blocked = await device('laptop', 'auth/admin-restricted-operation');
  await nav(blocked, 'Settings');
  await signInButton(blocked).click();
  await googleButton(blocked).click();
  await blocked.getByRole('alert').getByText('Your school blocked this sign-in').waitFor();
  // Signing in is its own page, so the way back to the student's own work is the link it offers.
  await blocked.getByRole('link', { name: 'Back to Study Forge' }).click();
  await nav(blocked, 'Notes');
  await blocked.getByRole('link', { name: 'Guest note' }).waitFor();
  await close('laptop');
  const popup = await device('laptop', 'auth/popup-blocked');
  await nav(popup, 'Settings');
  await signInButton(popup).click();
  await googleButton(popup).click();
  await popup.getByRole('alert').getByText('Allow pop-ups').waitFor();
  await close('laptop');
});

test('signing in starts a separate space, and copying earlier work is the student\'s choice', async () => {
  const page = await device('laptop', ALICE);
  await signIn(page);
  await page.getByRole('button', { name: /Account menu for alice@tcnj.edu/ }).waitFor();
  await page.getByTestId('guest-offer').getByText('1 course and 1 note').waitFor();
  await page.screenshot({ path: path.join(shots, 'account-signed-in.png') });
  // The profile picture replaced Sign in, and the menu opens, closes, and leads to Settings.
  assert.equal(await signInButton(page).count(), 0);
  const picture = page.locator('.avatar-button img');
  assert.match(await picture.getAttribute('src'), /^data:image/);
  const pictureBox = await picture.boundingBox();
  assert.ok(pictureBox.x > 1150 && pictureBox.y < 60, 'picture is at the top right');
  await openMenu(page);
  await page.getByTestId('account-dropdown').getByText('alice@tcnj.edu').waitFor();
  await page.screenshot({ path: path.join(shots, 'account-dropdown.png') });
  await page.keyboard.press('Escape');
  await page.getByTestId('account-dropdown').waitFor({ state: 'detached' });
  await openMenu(page);
  await page.locator('h1').click(); // Clicking elsewhere closes it.
  await page.getByTestId('account-dropdown').waitFor({ state: 'detached' });
  await nav(page, 'Notes');
  await page.getByText('No notes yet').waitFor();
  assert.equal(await page.getByRole('link', { name: 'Guest note' }).count(), 0, 'not added without asking');
  await nav(page, 'Settings');
  await page.getByRole('button', { name: 'Add it to my account' }).click();
  await page.getByTestId('guest-report').getByText('Added 1 course and 1 note').waitFor();
  await nav(page, 'Notes');
  await page.getByRole('link', { name: 'Guest note' }).waitFor();
  await saved(page);
  assert.ok(fake.state.items('alice-uid').some((item) => item.collection === 'notes' && item.json.includes('Guest note')));
});

test('a note and course reach another device, and edits come back', async () => {
  const laptop = await device('laptop');
  await addNote(laptop, 'Shared note', 'First version');
  await saved(laptop);
  const phone = await device('phone', ALICE);
  await signIn(phone);
  await openNote(phone, 'Shared note');
  assert.equal(await phone.locator('textarea.note-body').inputValue(), 'First version');
  await nav(phone, 'Courses');
  await phone.getByRole('link', { name: /Guest course/ }).waitFor();
  await openNote(phone, 'Shared note');
  await phone.locator('textarea.note-body').fill('Edited on the phone');
  await phone.getByTestId('save-status').getByText('Saved').waitFor();
  await saved(phone);
  await saved(laptop);
  await openNote(laptop, 'Shared note');
  assert.equal(await laptop.locator('textarea.note-body').inputValue(), 'Edited on the phone');
});

test('changes save online by themselves shortly after editing', async () => {
  const laptop = await device('laptop');
  const before = fake.state.items('alice-uid').length;
  await addNote(laptop, 'Automatic', 'No button pressed');
  const deadline = Date.now() + 15000;
  while (fake.state.items('alice-uid').length === before) {
    assert.ok(Date.now() < deadline, 'should sync without pressing anything');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
});

test('the same note edited on two devices keeps both versions', async () => {
  const laptop = await device('laptop');
  const phone = await device('phone');
  await saved(laptop);
  await saved(phone);
  await openNote(laptop, 'Shared note');
  await laptop.locator('textarea.note-body').fill('Laptop version');
  await laptop.getByTestId('save-status').getByText('Saved').waitFor();
  await openNote(phone, 'Shared note');
  await phone.locator('textarea.note-body').fill('Phone version');
  await phone.getByTestId('save-status').getByText('Saved').waitFor();
  await saved(laptop);
  await saved(phone);
  await saved(laptop);
  await openNote(phone, 'Shared note');
  assert.equal(await phone.locator('textarea.note-body').inputValue(), 'Phone version');
  await openNote(phone, 'Shared note (from another device)');
  assert.equal(await phone.locator('textarea.note-body').inputValue(), 'Laptop version');
  await openNote(laptop, 'Shared note');
  assert.equal(await laptop.locator('textarea.note-body').inputValue(), 'Phone version');
  await openNote(laptop, 'Shared note (from another device)');
  assert.equal(await laptop.locator('textarea.note-body').inputValue(), 'Laptop version');
});

test('a deletion reaches other devices, but an edit made elsewhere is never lost to it', async () => {
  const laptop = await device('laptop');
  const phone = await device('phone');
  await addNote(laptop, 'Delete me', 'Gone soon');
  await addNote(laptop, 'Keep me', 'Survives');
  await saved(laptop);
  await saved(phone);
  await openNote(laptop, 'Delete me');
  await laptop.getByRole('button', { name: 'Delete note' }).click();
  await laptop.getByRole('dialog').getByRole('button', { name: 'Delete note' }).click();
  await laptop.getByRole('heading', { name: 'Notes', exact: true }).waitFor();
  await openNote(laptop, 'Keep me');
  await laptop.getByRole('button', { name: 'Delete note' }).click();
  await laptop.getByRole('dialog').getByRole('button', { name: 'Delete note' }).click();
  await laptop.getByRole('heading', { name: 'Notes', exact: true }).waitFor();
  await openNote(phone, 'Keep me');
  await phone.locator('textarea.note-body').fill('Edited while deleted elsewhere');
  await phone.getByTestId('save-status').getByText('Saved').waitFor();
  await saved(laptop);
  await saved(phone);
  await saved(laptop);
  await nav(phone, 'Notes');
  await phone.getByRole('link', { name: 'Keep me', exact: true }).waitFor();
  assert.equal(await phone.getByRole('link', { name: 'Delete me', exact: true }).count(), 0);
  await openNote(laptop, 'Keep me');
  assert.equal(await laptop.locator('textarea.note-body').inputValue(), 'Edited while deleted elsewhere');
});

test('Trash follows the student: something deleted on one device can be restored on another, and permanent deletion reaches both', async () => {
  const laptop = await device('laptop');
  const phone = await device('phone');
  await saved(laptop);
  await saved(phone);
  // "Delete me" was moved to Trash on the laptop in the test above.
  await phone.goto(phone.url().replace(/#.*$/, '#/trash'));
  const onPhone = phone.getByTestId('trash-row').filter({ hasText: 'Delete me' });
  await onPhone.waitFor();
  await phone.getByRole('button', { name: 'Restore Delete me' }).click();
  await phone.getByTestId('trash-message').waitFor();
  await saved(phone);
  await saved(laptop);
  await nav(laptop, 'Notes');
  await laptop.getByRole('link', { name: 'Delete me', exact: true }).waitFor();
  // "Keep me" is still in Trash too (its edit on the phone brought the note back as well).
  await laptop.goto(laptop.url().replace(/#.*$/, '#/trash'));
  await laptop.getByRole('button', { name: 'Permanently delete Keep me' }).click();
  await laptop.getByRole('dialog').getByRole('button', { name: 'Permanently delete' }).click();
  await laptop.getByTestId('trash-empty').waitFor();
  await saved(laptop);
  await saved(phone);
  await phone.goto(phone.url().replace(/#.*$/, '#/trash'));
  await phone.getByTestId('trash-empty').waitFor();
});

test('study progress follows the student, and evidence from both devices combines', async () => {
  const laptop = await device('laptop');
  const phone = await device('phone');
  await nav(laptop, 'Study');
  await laptop.goto(new URL('#/study?examples=1', laptop.url()).href);
  await laptop.getByRole('button', { name: 'Add example lesson' }).click();
  await laptop.getByRole('link', { name: 'The accounting equation', exact: true }).click();
  await laptop.getByRole('button', { name: 'I already know this' }).click();
  await laptop.getByRole('radio', { name: 'A loan the business must repay' }).check();
  await laptop.getByRole('button', { name: 'Submit answer' }).click();
  await laptop.getByTestId('feedback').waitFor();
  await saved(laptop);
  await saved(phone);
  await nav(phone, 'Study');
  await phone.getByRole('link', { name: 'Lesson 1: How accounting keeps score' }).click();
  await phone.getByRole('link', { name: 'The accounting equation', exact: true }).click();
  await phone.getByTestId('answer-counts').getByText('1 answered: 1 right').waitFor();
  await phone.getByRole('button', { name: 'Continue' }).click();
  await phone.getByRole('radio', { name: '$6,000', exact: true }).check();
  await phone.getByRole('button', { name: 'Submit answer' }).click();
  await phone.getByTestId('feedback').waitFor();

  // Both devices answer before either syncs: nothing is lost.
  await nav(laptop, 'Today');
  await laptop.getByRole('heading', { name: /^Today:/ }).waitFor();
  await nav(laptop, 'Study');
  await laptop.getByTestId('next-up').getByRole('link', { name: 'The accounting equation' }).click();
  await laptop.getByRole('button', { name: 'Continue' }).click();
  await laptop.getByRole('radio', { name: '$6,000', exact: true }).check();
  await laptop.getByRole('button', { name: 'Submit answer' }).click();
  await laptop.getByTestId('feedback').waitFor();
  await saved(laptop);
  await saved(phone);
  await saved(laptop);
  const items = fake.state.items('alice-uid').filter((item) => item.collection === 'checkpointProgress');
  assert.equal(items.length, 1);
  assert.equal(JSON.parse(items[0].json).answers.length, 3, 'one answer, plus one from each device');
});

test('planner items follow the student, and the newest change wins', async () => {
  const laptop = await device('laptop');
  const phone = await device('phone');
  await nav(laptop, 'Planner');
  await laptop.getByRole('button', { name: 'Add item' }).click();
  await laptop.getByLabel('Name', { exact: true }).fill('Synced homework');
  await laptop.getByRole('button', { name: 'Save item' }).click();
  await laptop.getByTestId('planner-row').getByRole('link', { name: 'Synced homework' }).waitFor();
  await saved(laptop);
  await saved(phone);
  await nav(phone, 'Planner');
  await phone.getByRole('link', { name: 'Synced homework' }).waitFor();
  // Both change it before syncing. The phone's change comes later.
  await nav(laptop, 'Planner');
  await laptop.getByLabel('Status of Synced homework').selectOption('In Progress');
  // The select only shows the new status once the change is actually written, so this is how we
  // know the laptop changed it first. Without it a slow machine can save the laptop's change last,
  // which would make the laptop the newest change and turn the point of this check upside down.
  await laptop.waitForFunction(() => [...document.querySelectorAll('[data-testid=planner-row]')]
    .some((row) => row.textContent.includes('Synced homework') && row.querySelector('select')?.value === 'In Progress'));
  await laptop.waitForTimeout(30);
  await phone.getByTestId('planner-row').filter({ hasText: 'Synced homework' }).getByRole('checkbox', { name: 'Synced homework' }).check();
  await phone.locator('[data-testid=planner-row][data-done=true]').waitFor();
  await saved(laptop);
  await saved(phone);
  await saved(laptop);
  await nav(laptop, 'Planner');
  await laptop.locator('[data-testid=planner-row][data-done=true]', { hasText: 'Synced homework' }).waitFor();
});

test('flashcards and their schedule follow the student', async () => {
  const laptop = await device('laptop');
  const phone = await device('phone');
  await nav(laptop, 'Flashcards');
  await laptop.getByLabel('New deck').fill('Synced deck');
  await laptop.getByRole('button', { name: 'Create deck' }).click();
  await laptop.getByLabel('Front', { exact: true }).fill('Synced question');
  await laptop.getByLabel('Back', { exact: true }).fill('Synced answer');
  await laptop.getByRole('button', { name: 'Add card' }).click();
  await laptop.getByTestId('card-row').waitFor();
  await saved(laptop);
  await saved(phone);
  await nav(phone, 'Flashcards');
  await phone.getByRole('link', { name: 'Review Synced deck' }).click();
  await phone.getByRole('button', { name: 'Reveal answer' }).click();
  await phone.getByTestId('card-back').getByText('Synced answer').waitFor();
  await phone.getByRole('button', { name: /^Good/ }).click();
  await phone.getByRole('heading', { name: 'All done' }).waitFor();
  await saved(phone);
  await saved(laptop);
  await nav(laptop, 'Flashcards');
  await laptop.getByTestId('deck-row').getByText('1 card, 0 due').waitFor();
});

test('practice sets and answers follow the student', async () => {
  const laptop = await device('laptop');
  const phone = await device('phone');
  await nav(laptop, 'Practice');
  await laptop.getByLabel('New practice set').fill('Synced set');
  await laptop.getByRole('button', { name: 'Create set' }).click();
  await laptop.getByRole('heading', { name: 'Synced set' }).waitFor();
  await laptop.getByLabel('Question', { exact: true }).fill('Synced practice question');
  await laptop.getByLabel('Answer choices').fill('Right\nWrong');
  await laptop.getByLabel('Correct answer').selectOption({ label: 'Right' });
  await laptop.getByRole('button', { name: 'Add question' }).click();
  await laptop.getByTestId('question-row').waitFor();
  await saved(laptop);
  await saved(phone);
  await nav(phone, 'Practice');
  await phone.getByRole('link', { name: 'Start Synced set' }).click();
  await phone.getByRole('radio', { name: 'Wrong', exact: true }).check();
  await phone.getByRole('button', { name: 'Submit answer' }).click();
  await phone.getByTestId('practice-feedback').waitFor();
  await saved(phone);
  await saved(laptop);
  await nav(laptop, 'Practice');
  await laptop.getByTestId('set-row').getByText('1 question, 0% accuracy').waitFor();
});

test('a new student can sign up with an email and password, and sign in again later', async () => {
  const page = await device('emailer', null);
  await page.getByRole('navigation', { name: 'Account' }).getByRole('link', { name: 'Log In / Sign Up', exact: true }).click();
  await page.getByRole('link', { name: 'Sign Up', exact: true }).click();
  // Both tabs have an Email box, so wait for the sign-up form before typing into it.
  await page.getByLabel('Type the password again').waitFor();
  await page.getByRole('heading', { name: 'Create your account' }).waitFor();
  await page.screenshot({ path: path.join(shots, 'sign-up.png') });
  for (const name of ['Continue with Google', 'Continue with Microsoft']) await page.getByRole('button', { name }).waitFor();
  assert.equal(await page.getByRole('button', { name: /Facebook/ }).count(), 0);
  const create = () => page.getByRole('button', { name: 'Create account' }).click();
  const problems = page.getByTestId('auth-problems');
  await create();
  await problems.getByText('Enter your email').waitFor();
  await page.getByLabel('Email').fill('dana@school.edu');
  await page.getByLabel('Password', { exact: true }).fill('short');
  await create();
  await problems.getByText('at least 8 characters').waitFor();
  await page.getByLabel('Password', { exact: true }).fill('long enough now');
  await page.getByLabel('Type the password again').fill('not the same');
  await create();
  await problems.getByText("don't match").waitFor();
  assert.equal(fake.state.accounts.size, 0, 'nothing was created yet');
  assert.equal(await page.getByLabel('Password', { exact: true }).getAttribute('type'), 'password');
  await page.getByLabel('Show password').check();
  assert.equal(await page.getByLabel('Password', { exact: true }).getAttribute('type'), 'text');
  await page.getByLabel('Type the password again').fill('long enough now');
  await create();
  await page.getByRole('button', { name: /Account menu for dana@school.edu/ }).waitFor();
  assert.match(page.url(), /#\/$/, 'it lands on Today');

  // The email isn't confirmed yet, and the student can ask for it again.
  await nav(page, 'Settings');
  await page.getByTestId('confirm-email').waitFor();
  await page.getByRole('button', { name: 'Send it again' }).click();
  await page.getByRole('button', { name: 'Sent again' }).waitFor();
  assert.equal(fake.state.accounts.get('dana@school.edu').confirmations, 2);

  // Work saves online like any other account.
  await addNote(page, 'Email note', 'Saved by an email account');
  await saved(page);
  await signOutButton(page);
  await signInButton(page).waitFor();

  // A wrong password gets one message that doesn't reveal whether the account exists.
  await signInButton(page).click();
  await page.getByLabel('Email').fill('dana@school.edu');
  await page.getByLabel('Password', { exact: true }).fill('wrong password');
  await page.getByRole('main').getByRole('button', { name: 'Log in', exact: true }).click();
  await problems.getByText("That email and password don't match").waitFor();
  const wrongMessage = await problems.innerText();
  await page.getByLabel('Email').fill('nobody@school.edu');
  await page.getByRole('main').getByRole('button', { name: 'Log in', exact: true }).click();
  await page.waitForTimeout(150);
  assert.equal(await problems.innerText(), wrongMessage);
  await page.getByLabel('Email').fill('dana@school.edu');
  await page.getByLabel('Password', { exact: true }).fill('long enough now');
  await page.getByRole('main').getByRole('button', { name: 'Log in', exact: true }).click();
  await page.getByRole('button', { name: /Account menu for dana@school.edu/ }).waitFor();
  await saved(page);
  await nav(page, 'Notes');
  await page.getByRole('link', { name: 'Email note' }).waitFor();
  await signOutButton(page);
  await signInButton(page).waitFor();

  // Signing up again with the same email points to signing in.
  await page.getByRole('navigation', { name: 'Account' }).getByRole('link', { name: 'Log In / Sign Up', exact: true }).click();
  await page.getByRole('link', { name: 'Sign Up', exact: true }).click();
  // Both tabs have an Email box, so wait for the sign-up form before typing into it.
  await page.getByLabel('Type the password again').waitFor();
  await page.getByLabel('Email').fill('dana@school.edu');
  await page.getByLabel('Password', { exact: true }).fill('another password');
  await page.getByLabel('Type the password again').fill('another password');
  await create();
  await problems.waitFor();
  assert.match(await problems.innerText(), /already exists/);
});

test('forgot password never reveals who has an account', async () => {
  const page = await device('emailer', null);
  await signInButton(page).click();
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await page.getByRole('alert').getByText('Enter your email').waitFor();
  await page.getByLabel('Email').fill('dana@school.edu');
  await page.getByRole('button', { name: 'Send reset link' }).click();
  const sentText = (await page.getByTestId('reset-sent').innerText()).replace('dana@school.edu', 'X');
  assert.deepEqual(fake.state.resets, ['dana@school.edu']);
  await page.getByRole('link', { name: 'Back to log in' }).click();
  await page.getByRole('heading', { name: 'Log in', exact: true }).waitFor();
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await page.getByRole('heading', { name: 'Reset your password' }).waitFor();
  await page.getByLabel('Email').fill('stranger@school.edu');
  await page.getByRole('button', { name: 'Send reset link' }).click();
  assert.equal((await page.getByTestId('reset-sent').innerText()).replace('stranger@school.edu', 'X'), sentText);
  assert.equal(fake.state.resets.length, 1, 'no email goes to an address with no account');
});

test('signed-in settings show the email and reset only after a deliberate request', async () => {
  const email = 'recovery@example.test';
  fake.state.accounts.set(email, { password: 'demo-unused-password', confirmed: true, confirmations: 0 });
  const page = await device('account-recovery-settings', null);
  await signInButton(page).click();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('demo-unused-password');
  await page.getByRole('main').getByRole('button', { name: 'Log in', exact: true }).click();
  await page.getByRole('button', { name: /Account menu for recovery@example.test/ }).waitFor();
  await page.goto(URL_BASE + '#/settings/account');
  const section = page.getByRole('region', { name: 'Sign-in details' });
  await section.getByText(email, { exact: true }).waitFor();
  assert.equal(await section.locator('input[type="password"]').count(), 0);
  const before = [...fake.state.resets];
  await section.getByRole('link', { name: 'Reset password', exact: true }).click();
  await page.getByRole('heading', { name: 'Reset your password', exact: true }).waitFor();
  const field = page.getByLabel('Email', { exact: true });
  assert.equal(await field.inputValue(), email);
  assert.equal(await field.getAttribute('readonly'), '');
  assert.equal(page.url().includes(email), false);
  assert.deepEqual(fake.state.resets, before, 'opening the recovery form sends no email');
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await page.getByTestId('reset-sent').waitFor();
  assert.deepEqual(fake.state.resets, [...before, email]);
  await page.getByRole('link', { name: 'Back to Account settings', exact: true }).click();
  await section.waitFor();
});

test('forgot email shows shortened hints from this browser, which can be removed', async () => {
  const page = await device('emailer', null);
  await signInButton(page).click();
  await page.getByRole('link', { name: 'Forgot which email you used?' }).click();
  const known = page.getByTestId('known-accounts');
  await known.getByText('da***@school.edu').waitFor();
  assert.match(await known.innerText(), /Signed in with email and password/);
  assert.doesNotMatch(await page.content(), /dana@school\.edu/, 'the full address is not kept');
  await page.screenshot({ path: path.join(shots, 'forgot-email.png') });
  await page.getByRole('button', { name: 'Remove these hints from this browser' }).click();
  await page.getByText('No accounts have been used in this browser').waitFor();
  await page.reload();
  await page.getByText('No accounts have been used in this browser').waitFor();
});

test('privacy is one tap from signing in and says what is kept', async () => {
  const page = await device('emailer', null);
  await signInButton(page).click();
  await page.getByRole('main').getByRole('link', { name: 'Privacy Policy' }).click();
  const text = await page.getByTestId('privacy').innerText();
  for (const words of ['Files and recordings themselves aren\'t saved online by Study Forge', 'your own Google Drive', 'Removing your data', 'no ads', 'tracking cookies']) assert.ok(text.includes(words), words);
  await page.getByRole('link', { name: 'Terms of Use' }).first().click();
  await page.getByTestId('terms').getByRole('heading', { name: 'Use it honestly' }).waitFor();
  await close('emailer');
});

test('Microsoft uses the same sign-in path as Google', async () => {
  const page = await device('social', { uid: 'social-uid', email: 'sam@outlook.com' });
  await signInButton(page).click();
  await page.getByRole('button', { name: 'Continue with Microsoft' }).click();
  await page.getByRole('button', { name: /Account menu for sam@outlook.com/ }).waitFor();
  await nav(page, 'Settings');
  await page.getByTestId('sync-status').waitFor();
  assert.equal(await page.getByTestId('confirm-email').count(), 0, 'only password accounts are asked to confirm');
  await close('social');
});

test('one account can have backup ways in: add a password and Yahoo, remove Google, never the last way', async () => {
  const page = await device('ways', { uid: 'ways-uid', email: 'wes@gmail.com' });
  await signInButton(page).click();
  await googleButton(page).click();
  await page.getByRole('button', { name: /Account menu for wes@gmail.com/ }).waitFor();
  await page.goto(URL_BASE + '#/settings/account');
  const ways = page.getByTestId('sign-in-ways');
  await ways.getByText('Google', { exact: true }).waitFor();
  // With only one way in, it can't be removed.
  assert.equal(await ways.getByRole('button', { name: /^Remove / }).count(), 0);
  await ways.getByText('can’t be removed until you add another').waitFor();
  // A backup password, which must be Study Forge's own and typed twice.
  await ways.getByRole('button', { name: 'Add a password' }).click();
  const form = page.getByTestId('add-password');
  await form.getByText('not the one for your email account').waitFor();
  await form.getByLabel('New password').fill('short');
  await form.getByLabel('Type it again').fill('short');
  await form.getByRole('button', { name: 'Save password' }).click();
  await ways.getByRole('alert').getByText('at least 8 characters').waitFor();
  await form.getByLabel('New password').fill('a long new password');
  await form.getByLabel('Type it again').fill('a long new password');
  await form.getByRole('button', { name: 'Save password' }).click();
  await ways.getByRole('status').getByText('also sign in with wes@gmail.com').waitFor();
  await ways.getByText('Email and password', { exact: true }).waitFor();
  await ways.getByRole('button', { name: 'Add Yahoo' }).click();
  await ways.getByRole('status').getByText('Yahoo is connected').waitFor();
  // The owner liked these rows as they were: no bullets, and Remove at the far end, never against the name.
  const rows = await ways.locator('.sign-in-way').evaluateAll((items) => items.map((item) => {
    const name = item.querySelector('strong').getBoundingClientRect(), button = item.querySelector('button').getBoundingClientRect();
    return { style: getComputedStyle(item).display, gap: button.left - name.right, sameLine: button.top < name.bottom && button.bottom > name.top };
  }));
  assert.ok(rows.length === 3 && rows.every((row) => row.style === 'flex' && row.gap > 40 && row.sameLine), JSON.stringify(rows));
  // Taking Google away leaves the other two, and the work isn't touched.
  await ways.getByRole('button', { name: 'Remove Google sign-in' }).click();
  await ways.getByRole('status').getByText('Your work wasn’t changed').waitFor();
  assert.equal(await ways.getByText('Google', { exact: true }).count(), 0);
  await ways.getByRole('button', { name: 'Add Google' }).waitFor();
  await ways.getByRole('button', { name: 'Remove Yahoo sign-in' }).click();
  await ways.getByRole('status').getByText('Yahoo sign-in was removed').waitFor();
  assert.equal(await ways.getByRole('button', { name: /^Remove / }).count(), 0, 'the last way in stays');
  // A sign-in that belongs to someone else's account is refused in plain words.
  await page.evaluate(() => { window.__testLink = 'auth/credential-already-in-use'; });
  await ways.getByRole('button', { name: 'Add Microsoft' }).click();
  await ways.getByRole('alert').getByText('belongs to a different Study Forge account').waitFor();
  await close('ways');
});

test('a sign-in to an email that already has an account connects after signing in the old way', async () => {
  const page = await device('connect', null);
  await signInButton(page).click();
  await page.getByRole('link', { name: 'Sign Up', exact: true }).click();
  await page.getByLabel('Type the password again').waitFor();
  await page.getByLabel('Email').fill('mom@yahoo.com');
  await page.getByLabel('Password', { exact: true }).fill('her own password');
  await page.getByLabel('Type the password again').fill('her own password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('button', { name: /Account menu for mom@yahoo.com/ }).waitFor();
  await signOutButton(page);
  await signInButton(page).waitFor();
  // Yahoo finds the email already has a password account.
  await page.evaluate(() => { window.__testSignIn = 'auth/account-exists-with-different-credential'; window.__testSignInEmail = 'mom@yahoo.com'; });
  await signInButton(page).click();
  await page.getByRole('button', { name: 'Continue with Yahoo' }).click();
  const problems = page.getByTestId('auth-problems');
  await problems.getByText('Yahoo will be connected to it').waitFor();
  assert.equal(await page.getByLabel('Email').inputValue(), 'mom@yahoo.com', 'the email is filled in');
  await page.getByLabel('Password', { exact: true }).fill('her own password');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await page.getByRole('button', { name: /Account menu for mom@yahoo.com/ }).waitFor();
  await page.goto(URL_BASE + '#/settings/account');
  const ways = page.getByTestId('sign-in-ways');
  await ways.getByText('Yahoo', { exact: true }).waitFor();
  await ways.getByText('Email and password', { exact: true }).waitFor();
  await close('connect');
});

test('a failed Microsoft sign-in never blames an email or password, and trying again works', async () => {
  const page = await device('retry', 'auth/invalid-credential');
  await signInButton(page).click();
  await page.getByRole('button', { name: 'Continue with Microsoft' }).click();
  const alert = page.getByTestId('auth-problems');
  await alert.getByText("Microsoft sign-in didn't finish").waitFor();
  assert.doesNotMatch(await alert.innerText(), /password/i);
  await page.evaluate(() => { window.__testSignIn = { uid: 'retry-uid', email: 'retry@outlook.com' }; });
  await page.getByRole('button', { name: 'Continue with Microsoft' }).click();
  await page.getByRole('button', { name: /Account menu for retry@outlook.com/ }).waitFor();
  await close('retry');
});

test('files can come from Google Drive and Dropbox, and problems are explained', async () => {
  const page = await device('importer', null);
  await page.evaluate(() => { window.__testCloudPick = { files: ['Drive slides.txt', 'Second.txt'], failed: ['Too big.mov'] }; });
  await nav(page, 'Library');
  await page.getByRole('button', { name: 'From Google Drive' }).click();
  await page.getByRole('alert').getByText("These couldn't be copied from Google Drive: Too big.mov").waitFor();
  await page.getByRole('link', { name: 'Drive slides.txt' }).waitFor();
  await page.getByRole('link', { name: 'Second.txt' }).waitFor();
  await page.screenshot({ path: path.join(shots, 'library-cloud.png') });
  await page.evaluate(() => { window.__testCloudPick = 'cancelled'; });
  await page.getByRole('button', { name: 'From Dropbox' }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent === 'From Dropbox' && !b.disabled));
  assert.equal(await page.getByRole('alert').count(), 0, 'cancelling stays quiet');
  await page.evaluate(() => { window.__testCloudPick = "That service couldn't be reached."; });
  await page.getByRole('button', { name: 'From Dropbox' }).click();
  await page.getByRole('alert').getByText("That service couldn't be reached").waitFor();
  await page.evaluate(() => { window.__testCloudPick = { files: ['Dropbox reading.txt'] }; });
  await page.getByRole('button', { name: 'From Dropbox' }).click();
  await page.getByRole('link', { name: 'Dropbox reading.txt' }).waitFor();
  await page.reload();
  await page.getByRole('link', { name: 'Dropbox reading.txt' }).waitFor();
  await close('importer');
});

test('a half-typed answer stays on its own device', async () => {
  const items = fake.state.items('alice-uid').filter((item) => item.collection === 'checkpointProgress');
  assert.equal(JSON.parse(items[0].json).draft, '');
});

test('a file\'s record follows the student, but its contents stay on the device for now', async () => {
  const laptop = await device('laptop');
  await nav(laptop, 'Library');
  await laptop.getByTestId('file-input').first().setInputFiles(textFile);
  await laptop.locator('.save-panel li[data-phase=saved]').waitFor();
  await laptop.locator('.save-panel').getByRole('link', { name: 'Open' }).click();
  await laptop.getByText('Chapter one text').waitFor();
  await saved(laptop);
  const collections = new Set(fake.state.items('alice-uid').map((item) => item.collection));
  assert.ok(collections.has('materials'), 'the file\'s name and place travel');
  assert.ok(!collections.has('blobs'));
  assert.ok(!JSON.stringify(fake.state.items('alice-uid')).includes('Chapter one text'), 'file contents never leave');
  const phone = await device('phone');
  await saved(phone);
  await nav(phone, 'Library');
  await phone.getByRole('link', { name: 'chapter.txt' }).click();
  // Honest about where the file is, rather than claiming it was lost.
  await phone.getByTestId('file-elsewhere').waitFor();
  assert.equal(await phone.getByText('no longer on this device').count(), 0);
});

test('a change on one device appears on another that is already open, without pressing anything', async () => {
  const laptop = await device('laptop');
  const phone = await device('phone');
  await nav(phone, 'Notes');
  await addNote(laptop, 'Live arrival', 'Typed on the laptop');
  await saved(laptop);
  const started = Date.now();
  await phone.getByRole('link', { name: 'Live arrival', exact: true }).waitFor({ timeout: 15000 });
  assert.ok(Date.now() - started < 15000);
});

test('the sync indicator shows the real state, and tapping it only shows details', async () => {
  const laptop = await device('laptop');
  await saved(laptop);
  await nav(laptop, 'Notes');
  const badge = laptop.getByTestId('sync-badge');
  assert.equal(await badge.count(), 1, 'one indicator, not two');
  await laptop.locator('[data-testid=sync-badge][data-tone=synced]').waitFor();
  assert.match(await badge.innerText(), /Synced/);
  const before = laptop.url();
  await badge.click();
  const details = laptop.getByTestId('sync-popover');
  await details.waitFor();
  assert.equal(laptop.url(), before, 'it never opens Settings');
  assert.match(await details.innerText(), /Synced just now/);
  assert.match(await details.innerText(), /No changes are waiting/);
  assert.equal(await details.getByRole('button').count(), 0, 'nothing to press when all is well');
  await laptop.keyboard.press('Escape');
  await details.waitFor({ state: 'detached' });
  // A change that hasn't reached the account yet is amber, never green.
  fake.state.mode = 'down';
  await addNote(laptop, 'Waiting note', 'Not online yet');
  await laptop.locator('[data-testid=sync-badge]:not([data-tone=synced])').waitFor();
  await laptop.locator('[data-testid=sync-badge][data-tone=pending], [data-testid=sync-badge][data-tone=failed]').waitFor({ timeout: 20000 });
  await badge.click();
  assert.match(await details.innerText(), /Some changes are waiting to sync/);
  // Retry is offered only now that something is wrong.
  const retry = details.getByRole('button', { name: 'Retry sync' });
  await retry.waitFor();
  fake.state.mode = 'ok';
  await retry.click();
  await laptop.locator('[data-testid=sync-badge][data-tone=synced]').waitFor({ timeout: 20000 });
  assert.ok(laptop.url().includes('#/notes'), 'still where the student was');
  // On a phone the indicator is still there and fits.
  await laptop.setViewportSize({ width: 390, height: 844 });
  const box = await badge.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390);
  await laptop.setViewportSize({ width: 1280, height: 900 });
});

test('a pin made on the phone and the look chosen on the laptop reach the other device', async () => {
  const laptop = await device('laptop');
  const phone = await device('phone');
  // Appearance: the light/dark choice made on the laptop reaches the phone by itself.
  const wasDark = await laptop.evaluate(() => document.documentElement.dataset.theme === 'dark');
  await laptop.getByRole('button', { name: wasDark ? 'Switch to light mode' : 'Switch to dark mode' }).click();
  await saved(laptop);
  assert.ok(fake.state.items('alice-uid').some((item) => item.collection === 'settings'), 'appearance was saved online');
  await phone.waitForFunction((dark) => (document.documentElement.dataset.theme === 'dark') === dark, !wasDark, { timeout: 15000 });
  // A pin made on the phone reaches the laptop.
  await nav(phone, 'Library');
  await phone.getByRole('link', { name: 'chapter.txt' }).click();
  await phone.getByRole('button', { name: 'Pin', exact: true }).click();
  await phone.getByRole('button', { name: 'Unpin', exact: true }).waitFor();
  await saved(phone);
  await nav(laptop, 'Library');
  await laptop.getByRole('link', { name: 'chapter.txt' }).click();
  await laptop.getByRole('button', { name: 'Unpin', exact: true }).waitFor({ timeout: 15000 });
});

test('Trash has one navigation shortcut inside Manage on desktop and phones', async () => {
  const laptop = await device('trash-navigation-laptop', { ...ALICE, uid: 'trash-navigation-fixture' });
  await signIn(laptop);
  const checkAccount = async () => {
    await openMenu(laptop);
    assert.equal(await laptop.getByTestId('account-dropdown').getByRole('link', { name: 'Trash', exact: true }).count(), 0);
    await laptop.getByRole('button', { name: /Account menu for/ }).click();
    await laptop.getByTestId('account-dropdown').waitFor({ state: 'detached' });
  };
  for (const width of [1280, 393, 360]) {
    await laptop.setViewportSize({ width, height: 760 });
    await checkAccount();
    await mainTab(laptop, 'Manage').click();
    const trash = tools(laptop, 'Manage').getByRole('link', { name: 'Trash', exact: true });
    await trash.waitFor();
    assert.ok((await trash.boundingBox()).height >= 44);
  }
  await laptop.getByTestId('nav-trash').click();
  await laptop.getByRole('heading', { name: 'Trash', level: 1 }).waitFor();
  await close('trash-navigation-laptop');
});

test('class and university wording follows the same account between laptop and phone', async () => {
  const student = { ...ALICE, uid: 'school-wording-uid', email: 'wording@tcnj.edu' };
  const laptop = await device('wording-laptop', student);
  const phone = await device('wording-phone', student);
  try {
    await signIn(laptop);
    await signIn(phone);
    await phone.setViewportSize({ width: 390, height: 844 });
    await laptop.goto(URL_BASE + '#/settings/school');
    await phone.goto(URL_BASE + '#/settings/school');
    await laptop.getByTestId('course-label').selectOption('classes');
    await laptop.getByTestId('college-label').selectOption('university');
    await saved(laptop);
    await phone.waitForFunction(() => (
      document.querySelector('[data-testid="course-label"]')?.value === 'classes' &&
      document.querySelector('[data-testid="college-label"]')?.value === 'university'
    ), null, { timeout: 20000 });
    assert.equal(await phone.getByTestId('school-level').inputValue(), 'college');
    await phone.goto(URL_BASE + '#/courses');
    await phone.getByRole('heading', { name: 'Classes', level: 1 }).waitFor();
    assert.equal(await phone.getByTestId('school-level').count(), 0);
  } finally {
    await close('wording-laptop');
    await close('wording-phone');
  }
});

test('signing in on a brand new browser brings the saved look, and never replaces it with the plain one', async () => {
  // A new browser used to record its plain look as the newest choice before downloading anything,
  // which wiped the student's own colors there and then on every other device.
  const laptop = await device('laptop');
  const look = (page) => page.evaluate(() => ({ theme: document.documentElement.dataset.theme, accent: localStorage.getItem('study-forge-accent'), tone: localStorage.getItem('study-forge-canvas-tone') }));
  await laptop.goto(`${URL_BASE}#/settings/appearance`);
  await laptop.getByRole('button', { name: /^Red & black/ }).click();
  await saved(laptop);
  const chosen = await look(laptop);
  assert.equal(chosen.accent, 'red');
  assert.equal(chosen.tone, 'neutral');

  const fresh = await device('new-browser', ALICE);
  await signIn(fresh);
  await saved(fresh);
  assert.deepEqual(await look(fresh), chosen, 'the new browser takes the saved look');
  const online = fake.state.items('alice-uid').find((item) => item.collection === 'settings' && item.id === 'appearance');
  assert.equal(JSON.parse(online.json).value.accent, 'red', 'the online copy still holds the chosen look');
  await saved(laptop);
  assert.deepEqual(await look(laptop), chosen, 'and the first device keeps it');
  await close('new-browser');
});

test('a study setting chosen on the laptop reaches the phone, whichever setting it is', async () => {
  /*
   * This is the bug this test exists for: the receiving side had a hand-written list of six
   * preference names, so the Study tools settings added later were saved and sent and then quietly
   * ignored on the other device. The list is now read from the preferences themselves, and these
   * two settings stand for every one of them.
   */
  const laptop = await device('laptop');
  const phone = await device('phone');
  await nav(laptop, 'Settings');
  await laptop.getByTestId('setting-cardSide').getByRole('radio', { name: 'The back' }).check();
  await laptop.getByTestId('setting-explanations').getByRole('radio', { name: 'All together at the end' }).check();
  await saved(laptop);

  await nav(phone, 'Settings');
  const look = () => phone.evaluate(() => {
    const checked = (id) => {
      const box = document.querySelector(`[data-testid=setting-${id}]`);
      if (!box) return 'the setting is not on the page';
      return [...box.querySelectorAll('input[type=radio]')].findIndex((one) => one.checked);
    };
    return { cardSide: checked('cardSide'), explanations: checked('explanations'), signedIn: !!document.querySelector('[aria-label^="Account menu for"]') };
  });
  let saw = await look();
  for (let waited = 0; waited < 25000 && !(saw.cardSide === 1 && saw.explanations === 1); waited += 500) {
    await phone.waitForTimeout(500);
    saw = await look();
  }
  const stored = async (page) => page.evaluate(async () => {
    const names = (await indexedDB.databases()).map((one) => one.name).filter(Boolean);
    const out = {};
    for (const name of names) {
      const db = await new Promise((done) => { const ask = indexedDB.open(name); ask.onsuccess = () => done(ask.result); ask.onerror = () => done(null); });
      if (!db || !db.objectStoreNames.contains('settings')) { db?.close(); continue; }
      const rows = await new Promise((done) => { const ask = db.transaction('settings').objectStore('settings').getAll(); ask.onsuccess = () => done(ask.result); ask.onerror = () => done([]); });
      const row = rows.find((one) => one.id === 'appearance');
      if (row) out[name] = { cardSide: row.value?.cardSide, explanations: row.value?.explanations, updatedAt: row.updatedAt };
      db.close();
    }
    return out;
  });
  assert.deepEqual({ cardSide: saw.cardSide, explanations: saw.explanations }, { cardSide: 1, explanations: 1 },
    `the phone never took the laptop's choices: phone shows ${JSON.stringify(saw)}; laptop stored ${JSON.stringify(await stored(laptop))}; phone stored ${JSON.stringify(await stored(phone))}`);

  /*
   * And it really applies, rather than only showing as chosen.
   *
   * Opened by the deck's own address, the way the study-tools test does it, rather than by clicking
   * a "Review" link that is only there while a card is due. An earlier version of this looked for a
   * link by a loose pattern, matched the "Terms of Use" link in the footer and clicked that — the
   * sort of false pass a test should never have.
   *
   * With "the back shows first", the side the student meets is the answer and the question is what
   * stays hidden until they reveal it.
   */
  await nav(phone, 'Flashcards');
  const deck = phone.getByTestId('deck-row').getByRole('link', { name: 'Synced deck', exact: true });
  const deckHref = await deck.getAttribute('href');
  const deckId = (deckHref ?? '').split('/cards/')[1];
  assert.ok(deckId, `a deck to study with, from ${deckHref}`);
  await phone.goto(`${URL_BASE}#/cards/review?deck=${deckId}&mode=practice`);
  await phone.getByTestId('flashcard').waitFor();
  assert.match(await phone.getByTestId('flashcard').innerText(), /^Back/, 'the back of the card is what shows first');
});

test('a second student on the same computer cannot open the first student\'s work', async () => {
  const laptop = await device('laptop');
  await nav(laptop, 'Settings');
  await signOutButton(laptop);
  await signInButton(laptop).waitFor();
  await nav(laptop, 'Notes');
  await laptop.getByRole('link', { name: 'Guest note' }).waitFor();
  assert.equal(await laptop.getByRole('link', { name: 'Shared note', exact: true }).count(), 0, 'signed out shows only no-account work');
  await nav(laptop, 'Library');
  // The empty Library, which is the point: none of the other student's files are on this screen.
  // The wording of this message changed in a polish pass and this line had to change with it.
  await laptop.getByText('Your slides, readings and recordings will live here').waitFor();

  await close('laptop');
  const asBob = await device('laptop', BOB);
  await signIn(asBob);
  await asBob.getByRole('button', { name: /Account menu for bob@gmail.com/ }).waitFor();
  await asBob.locator('.avatar-letter', { hasText: 'B' }).waitFor(); // No picture shows their first letter.
  await nav(asBob, 'Notes');
  await asBob.getByText('No notes yet').waitFor();
  await nav(asBob, 'Library');
  await asBob.getByText('Your slides, readings and recordings will live here').waitFor();
  await addNote(asBob, 'Bob private', 'Only for Bob');
  await saved(asBob);
  assert.ok(!fake.state.items('alice-uid').some((item) => item.json.includes('Only for Bob')));
  assert.ok(!fake.state.items('bob-uid').some((item) => item.json.includes('Edited on the phone')));
  await nav(asBob, 'Settings');
  await signOutButton(asBob);
  await signInButton(asBob).waitFor();
  await close('laptop');

  // Alice returns, and her work, including her file, is still here.
  const asAlice = await device('laptop', ALICE);
  await signIn(asAlice);
  await nav(asAlice, 'Library');
  await asAlice.getByRole('link', { name: 'chapter.txt' }).waitFor();
  await nav(asAlice, 'Notes');
  await asAlice.getByRole('link', { name: 'Shared note', exact: true }).waitFor();
  assert.equal(await asAlice.getByRole('link', { name: 'Bob private' }).count(), 0);
});

test('signing out is one click, works offline, and keeps the work on this device', async () => {
  const laptop = await device('laptop');
  fake.state.mode = 'down';
  await signOutButton(laptop);
  await signInButton(laptop).waitFor();
  assert.equal(await laptop.getByRole('dialog').count(), 0, 'no questions asked');
  fake.state.mode = 'ok';
  await close('laptop');
  const back = await device('laptop', ALICE);
  await signIn(back);
  await nav(back, 'Library');
  await back.getByRole('link', { name: 'chapter.txt' }).waitFor();
});

test('offline and full quota say so, keep the work, and catch up later', async () => {
  const laptop = await device('laptop');
  await nav(laptop, 'Settings');
  fake.state.mode = 'quota';
  await laptop.getByRole('button', { name: 'Save online now' }).click();
  await laptop.locator('[data-testid=sync-status][data-phase=quota]').waitFor();
  await laptop.screenshot({ path: path.join(shots, 'account-quota.png') });
  await addNote(laptop, 'During quota', 'Still saved here');
  await nav(laptop, 'Settings');
  fake.state.mode = 'down';
  await laptop.getByRole('button', { name: 'Save online now' }).click();
  await laptop.locator('[data-testid=sync-status][data-phase=offline]').waitFor();
  fake.state.mode = 'denied';
  await laptop.getByRole('button', { name: 'Save online now' }).click();
  await laptop.locator('[data-testid=sync-status][data-phase=denied]').waitFor();
  fake.state.mode = 'ok';
  assert.ok(!fake.state.items('alice-uid').some((item) => item.json.includes('Still saved here')));
  await saved(laptop);
  assert.ok(fake.state.items('alice-uid').some((item) => item.json.includes('Still saved here')));
});

test('work closed before saving online goes up on the next visit', async () => {
  const laptop = await device('laptop');
  await addNote(laptop, 'Closed quickly', 'Then the lid shut');
  await close('laptop');
  assert.ok(!fake.state.items('alice-uid').some((item) => item.json.includes('Then the lid shut')));
  const again = await device('laptop');
  await saved(again);
  assert.ok(fake.state.items('alice-uid').some((item) => item.json.includes('Then the lid shut')));
});

test('removing from a shared computer asks first, needs a good sync, and clears the device', async () => {
  const laptop = await device('laptop');
  await nav(laptop, 'Settings');
  fake.state.mode = 'down';
  await laptop.getByRole('button', { name: 'Remove my work from this device' }).click();
  await laptop.getByRole('dialog').getByRole('button', { name: 'Remove and sign out' }).click();
  await laptop.getByRole('alert').getByText('nothing was removed from this device').waitFor();
  fake.state.mode = 'ok';
  await nav(laptop, 'Library');
  await laptop.getByRole('link', { name: 'chapter.txt' }).waitFor();
  await nav(laptop, 'Settings');
  await laptop.getByRole('button', { name: 'Remove my work from this device' }).click();
  await laptop.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await laptop.getByTestId('sync-status').waitFor();
  await laptop.getByRole('button', { name: 'Remove my work from this device' }).click();
  await laptop.getByRole('dialog').getByRole('button', { name: 'Remove and sign out' }).click();
  await signInButton(laptop).waitFor();
  const left = await laptop.evaluate(async () => {
    const dbs = (await indexedDB.databases()).map((database) => database.name);
    const root = await navigator.storage.getDirectory();
    const folders = [];
    for await (const name of root.keys()) folders.push(name);
    return { dbs, folders };
  });
  assert.ok(!left.dbs.some((name) => name.includes('alice')), left.dbs.join());
  assert.ok(!left.folders.some((name) => name.includes('alice')), left.folders.join());
  // The text and the file's record are still in the account, on signing back in. The file's
  // contents are gone from this device, as the warning said, and the viewer says so honestly.
  await close('laptop');
  const back = await device('laptop', ALICE);
  await signIn(back);
  await back.locator('[data-testid=sync-status][data-phase=synced]').waitFor();
  await nav(back, 'Notes');
  await back.getByRole('link', { name: 'Shared note', exact: true }).waitFor();
  await nav(back, 'Library');
  await back.getByRole('link', { name: 'chapter.txt' }).click();
  await back.getByTestId('file-elsewhere').waitFor();
});

test('deleting the online copy asks first, signs out, and keeps this device\'s copy', async () => {
  const phone = await device('phone');
  await saved(phone);
  await nav(phone, 'Settings');
  await phone.getByRole('button', { name: 'Delete my online copy' }).click();
  await phone.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  assert.ok(fake.state.items('alice-uid').length > 0);
  await phone.getByRole('button', { name: 'Delete my online copy' }).click();
  await phone.getByRole('dialog').getByRole('button', { name: 'Delete online copy' }).click();
  await signInButton(phone).waitFor();
  assert.equal(fake.state.items('alice-uid').length, 0);
});

test('deleting the account asks first, needs a fresh sign-in, and removes the sign-in and online copy', async () => {
  const page = await device('leaver', { uid: 'leaver-uid', email: 'lee@yahoo.com' });
  await signInButton(page).click();
  await page.getByRole('button', { name: 'Continue with Yahoo' }).click();
  await page.getByRole('button', { name: /Account menu for lee@yahoo.com/ }).waitFor();
  await addCourse(page, 'Leaving course');
  await saved(page);
  assert.ok(fake.state.items('leaver-uid').length > 0);
  await page.getByRole('button', { name: 'Delete my account' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText(/every way you sign in to it[\s\S]*can.t be undone/).waitFor();
  // It names the account, so the wrong one can't be deleted by mistake.
  await dialog.getByText('Delete the account lee@yahoo.com?').waitFor();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  // A sign-in that isn't fresh stops it before anything is deleted.
  await page.evaluate(() => { window.__testStaleSignIn = true; });
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await dialog.getByRole('button', { name: 'Delete my account' }).click();
  await page.getByRole('alert').getByText("Your account wasn't deleted").waitFor();
  assert.ok(fake.state.items('leaver-uid').length > 0, 'nothing was deleted');
  await page.evaluate(() => { window.__testStaleSignIn = false; });
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await dialog.getByRole('button', { name: 'Delete my account' }).click();
  await signInButton(page).waitFor();
  assert.equal(fake.state.items('leaver-uid').length, 0, 'the online copy is gone');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('test-deleted-accounts') ?? '[]')), ['lee@yahoo.com']);
  await close('leaver');
});

test('after signing in with Google, that calendar connects in one tap, and other sign-ins are not asked', async () => {
  const page = await device('calendar', { uid: 'calendar-uid', email: 'student@gmail.com', usesGoogle: true });
  page.setDefaultTimeout(20000);
  // A fixed clock keeps the dates the same on every machine, so the month never drifts.
  await page.clock.setFixedTime(new Date('2026-11-04T09:00:00-05:00'));
  await page.goto(URL_BASE);
  let scopes = '';
  let hint = '';
  await page.exposeFunction('__tokenAsked', (scope, who) => { scopes = scope; hint = who; });
  await page.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `window.google = { accounts: { oauth2: { initTokenClient(config) { return { requestAccessToken: async () => { await window.__tokenAsked(config.scope, config.hint); config.callback({ access_token: 'fake', expires_in: 3600 }); } }; } } } };`,
  }));
  const stamp = (date, time) => new Date(`${date}T${time}:00-05:00`).toISOString();
  const soon = '2026-11-06';
  const events = {
    'student@gmail.com': [{ id: 'eco', recurringEventId: 'ecos', summary: 'ECO 231', start: { dateTime: stamp(soon, '10:00') }, end: { dateTime: stamp(soon, '10:50') } }],
    canvas: [{ id: 'quiz', summary: 'Quiz 1 [1268-ECO231-03]', start: { dateTime: stamp(soon, '14:00') }, end: { dateTime: stamp(soon, '14:00') } }],
    birthdays: [{ id: 'bday', summary: 'Sam birthday', start: { date: soon }, end: { date: soon } }],
  };
  await page.route('https://www.googleapis.com/calendar/v3/**', (route) => {
    const url = new URL(route.request().url());
    const headers = { 'access-control-allow-origin': '*', 'content-type': 'application/json', 'access-control-allow-headers': 'authorization' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (url.pathname.endsWith('/calendarList')) return route.fulfill({ status: 200, headers, body: JSON.stringify({ items: [{ id: 'student@gmail.com', summary: 'Me', primary: true }, { id: 'canvas', summary: 'Canvas Calendar' }, { id: 'birthdays', summary: 'Birthdays' }] }) });
    const id = decodeURIComponent(url.pathname.split('/calendars/')[1].split('/')[0]);
    return route.fulfill({ status: 200, headers, body: JSON.stringify({ items: events[id] ?? [] }) });
  });
  await signInButton(page).click();
  await googleButton(page).click();
  const offer = page.getByTestId('calendar-offer');
  await offer.waitFor();
  assert.match(await offer.innerText(), /student@gmail.com/);
  await page.waitForFunction(() => !!window.google);
  await offer.getByRole('button', { name: 'Connect Google Calendar' }).click();
  const done = page.getByTestId('calendar-offer-done');
  await done.waitFor();
  assert.match(await done.innerText(), /1 added to your calendar/);
  assert.match(await done.innerText(), /1 deadline added to your Planner/);
  assert.equal(hint, 'student@gmail.com', 'it asks about the same account');
  assert.match(scopes, /calendar\.events\.readonly/);
  // The Planner is the plainest check that the Canvas deadline came in.
  await nav(page, 'Planner');
  await page.getByRole('heading', { name: 'Planner', exact: true }).waitFor();
  await page.getByRole('link', { name: 'Quiz 1', exact: true }).first().waitFor();
  await nav(page, 'Calendar');
  await page.getByRole('link', { name: 'Plan Calendar' }).click();
  await page.locator(`[data-date="${soon}"]`).getByText('ECO 231').waitFor();
  assert.equal(await page.getByText('Sam birthday').count(), 0, 'calendars that are not for school stay out');
  await page.getByRole('link', { name: 'Deadline Calendar' }).click();
  await page.locator(`[data-date="${soon}"]`).getByText('Quiz 1').waitFor();
  await page.getByRole('link', { name: 'Google Calendar', exact: true }).waitFor();

  events['student@gmail.com'][0].summary = 'ECO 231 moved';
  await page.getByRole('button', { name: 'Refresh calendars' }).click();
  await page.getByTestId('calendar-update-note').getByText('1 updated').waitFor();
  await page.reload();
  await page.getByRole('heading', { name: 'Study Forge Calendar', exact: true }).waitFor();
  assert.equal(await offer.count(), 0, 'once connected it stops asking');

  await nav(page, 'Courses');
  await page.getByTestId('no-courses').waitFor();
  assert.equal(await page.getByRole('link', { name: /ECO 231/ }).count(), 0,
    'a Google Calendar import adds events and deadlines, not course folders');
  await close('calendar');

  const other = await device('calendar-later', { uid: 'later-uid', email: 'later@gmail.com', usesGoogle: true });
  await signInButton(other).click();
  await googleButton(other).click();
  await other.getByTestId('calendar-offer').getByRole('button', { name: 'Not now' }).click();
  await other.getByTestId('calendar-offer').waitFor({ state: 'detached' });
  await other.reload();
  await other.getByRole('button', { name: /Account menu for/ }).waitFor();
  assert.equal(await other.getByTestId('calendar-offer').count(), 0, 'not now is remembered');
  await other.goto(URL_BASE + '#/settings/account');
  assert.equal(await other.getByTestId('calendar-settings-link').getAttribute('href'), '#/calendar/google');
  await close('calendar-later');

  const microsoft = await device('calendar-microsoft', { uid: 'ms-uid', email: 'ms@outlook.com' });
  await signInButton(microsoft).click();
  await microsoft.getByRole('button', { name: 'Continue with Microsoft' }).click();
  await microsoft.getByRole('button', { name: /Account menu for/ }).waitFor();
  assert.equal(await microsoft.getByTestId('calendar-offer').count(), 0, 'it only offers Google Calendar to Google accounts');
  await close('calendar-microsoft');
  // Yahoo signs in the same way, and is not offered Google Calendar either.
  const yahoo = await device('calendar-yahoo', { uid: 'yahoo-uid', email: 'student@yahoo.com' });
  await signInButton(yahoo).click();
  await yahoo.getByRole('button', { name: 'Continue with Yahoo' }).click();
  await yahoo.getByRole('button', { name: 'Account menu for student@yahoo.com' }).waitFor();
  assert.equal(await yahoo.getByTestId('calendar-offer').count(), 0);
  await close('calendar-yahoo');
});

test('files and recordings sync through the student\'s own Google Drive, checked on both ends', async () => {
  const laptop = await device('laptop');
  // Large enough to go up in several resumable pieces.
  const big = path.join(work, 'lecture-notes.txt');
  fs.writeFileSync(big, `DRIVE-START\n${'Drive line for the lecture\n'.repeat(400_000)}`);
  await nav(laptop, 'Library');
  await laptop.getByTestId('file-input').first().setInputFiles(big);
  await laptop.locator('.save-panel li[data-phase=saved]').waitFor({ timeout: 60000 });
  await nav(laptop, 'Settings');
  const section = laptop.getByTestId('drive-backup');
  await section.getByRole('button', { name: 'Sync files with my Google Drive' }).click();
  await section.locator('[data-testid=drive-status][data-phase=idle]').getByText(/^1 of 1 file is in your Google Drive/).waitFor({ timeout: 60000 });
  assert.ok(fake.state.drive.pieces >= 2, `sent in ${fake.state.drive.pieces} piece(s)`);
  assert.deepEqual(fake.state.drive.contents('lecture-notes.txt'), fs.readFileSync(big), 'Drive has the exact file');
  // The record saying where the copy is reaches the account, so other devices can find it.
  await saved(laptop);
  const record = fake.state.items('alice-uid').map((item) => JSON.parse(item.json)).find((item) => item.name === 'lecture-notes.txt');
  assert.ok(record?.driveFileId, 'the file record knows where the Drive copy is');

  // A device that has never had the file signs in and brings it over.
  const phone = await device('tablet', ALICE);
  await signIn(phone);
  await phone.locator('[data-testid=sync-status][data-phase=synced]').waitFor();
  await nav(phone, 'Library');
  await phone.getByRole('link', { name: 'lecture-notes.txt' }).click();
  await phone.getByTestId('file-in-drive').getByRole('button', { name: /Get it from Google Drive/ }).click();
  await phone.getByText('DRIVE-START').first().waitFor({ timeout: 60000 });
  assert.equal(await phone.getByTestId('file-in-drive').count(), 0);
});

test('an upload cut off part-way picks up where it stopped instead of starting again', async () => {
  const laptop = await device('laptop');
  const big = path.join(work, 'long-lecture.webm');
  fs.writeFileSync(big, Buffer.alloc(20 * 1024 * 1024, 7));
  const before = fake.state.drive.received;
  fake.state.drive.cutAfterPieces = 1; // the first 8 MB arrive, then the connection drops
  await nav(laptop, 'Library');
  await laptop.getByTestId('file-input').first().setInputFiles(big);
  await laptop.locator('.save-panel li[data-phase=saved]').waitFor({ timeout: 60000 });
  await nav(laptop, 'Settings');
  await laptop.locator('[data-testid=drive-status][data-phase=offline], [data-testid=drive-status][data-phase=error]').waitFor({ timeout: 30000 });
  assert.equal(fake.state.drive.contents('long-lecture.webm'), null, 'nothing half-finished counts as a file');
  await saved(laptop); // the next sync tries the files again
  await laptop.locator('[data-testid=drive-status][data-phase=idle]').waitFor({ timeout: 60000 });
  assert.deepEqual(fake.state.drive.contents('long-lecture.webm'), fs.readFileSync(big), 'Drive has the exact file');
  const sent = fake.state.drive.received - before;
  assert.ok(sent < 1.5 * 20 * 1024 * 1024, `resumed rather than restarted: ${sent} bytes sent for a 20 MB file`);
});

test('a copy that arrives damaged in Drive is never marked as synced, and a good retry is', async () => {
  const laptop = await device('laptop');
  const small = path.join(work, 'handout.txt');
  fs.writeFileSync(small, 'Handout text\n');
  fake.state.drive.mode = 'corrupt';
  await nav(laptop, 'Library');
  await laptop.getByTestId('file-input').first().setInputFiles(small);
  await laptop.locator('.save-panel li[data-phase=saved]').waitFor();
  await nav(laptop, 'Settings');
  const status = laptop.getByTestId('drive-status');
  await laptop.locator('[data-testid=drive-status][data-phase=error]').waitFor({ timeout: 30000 });
  await laptop.getByText(/handout\.txt didn't arrive in Google Drive intact/).waitFor();
  await status.getByText(/^2 of 3 files/).waitFor();
  await saved(laptop);
  const record = () => fake.state.items('alice-uid').map((item) => JSON.parse(item.json)).find((item) => item.name === 'handout.txt');
  assert.equal(record()?.driveFileId, undefined, 'not marked as synced');
  fake.state.drive.mode = 'ok';
  await saved(laptop); // A successful sync tries the files again.
  await status.getByText(/^3 of 3 files are in your Google Drive/).waitFor({ timeout: 30000 });
  await saved(laptop);
  assert.ok(record()?.driveFileId);
});

test('no uncaught errors happened on any device', () => {
  for (const [name, entry] of open) assert.deepEqual(entry.errors, [], name);
});

test('Classroom setup is a dismissible Courses prompt for eligible Google accounts and always opens from Account settings', async () => {
  const profile = 'classroom-prompt';
  const page = await device(profile, { uid: 'classroom-prompt-uid', email: 'student@gmail.com', usesGoogle: true });
  try {
    await signInButton(page).click();
    await googleButton(page).click();
    await page.getByRole('button', { name: /Account menu for/ }).waitFor();
    assert.equal(await page.getByTestId('classroom-offer').count(), 0);
    await nav(page, 'Courses');
    const offer = page.getByTestId('classroom-offer');
    const setup = offer.getByRole('link', { name: 'Set up Google Classroom' });
    await setup.waitFor();
    assert.equal(await setup.getAttribute('href'), '#/classroom');
    assert.equal(await page.getByTestId('classroom-link').count(), 0);
    await offer.getByRole('button', { name: 'Not now' }).click();
    await offer.waitFor({ state: 'detached' });
    await page.reload();
    await page.getByRole('heading', { name: 'Courses', exact: true }).waitFor();
    assert.equal(await offer.count(), 0);
    await page.goto(URL_BASE + '#/settings/account');
    const settings = page.getByRole('region', { name: 'School connections' });
    assert.equal(await settings.getByTestId('calendar-settings-link').getAttribute('href'), '#/calendar/google');
    await settings.getByTestId('classroom-link').click();
    await page.getByRole('heading', { name: 'Google Classroom', exact: true }).waitFor();
  } finally { await close(profile); }
});
