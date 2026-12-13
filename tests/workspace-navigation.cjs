// Follow the real two-level workspace navigation rather than assuming every route is a main tab.
const areas = {
  Plan: ['Today', 'Courses', 'Classes', 'Planner', 'Calendar', 'Library'],
  'Learn & Capture': ['Study', 'Notes', 'Record', 'Study materials'],
  Review: ['Flashcards', 'Practice', 'Exam Hall', 'Progress'],
  Manage: ['Settings', 'Trash', 'Connections', 'Backups', 'Academy'],
};
const defaults = { Plan: 'Today' };
const main = (page) => page.getByRole('navigation', { name: 'Main', exact: true });
const mainTab = (page, name) => main(page).locator('[data-testid="workspace-primary"]').getByRole('link', { name, exact: true });
const tools = (page, area) => page.getByRole('navigation', { name: `${area} tools`, exact: true });
async function follow(page, link) {
  const target = await link.getAttribute('href');
  await link.click();
  await page.waitForURL(url => url.hash === target);
}
async function openTool(page, label) {
  if (Object.hasOwn(areas, label)) return follow(page, mainTab(page, label));
  const area = Object.keys(areas).find(group => areas[group].includes(label));
  if (!area) return page.getByRole('navigation', { name: 'Account' }).getByRole('link', { name: label, exact: true }).click();
  await follow(page, mainTab(page, area));
  const tool = tools(page, area).getByRole('link', { name: label, exact: true });
  if (defaults[area] !== label) await follow(page, tool);
  await tool.and(page.locator('[aria-current="page"]')).waitFor();
  // Settings opens on its list of categories; the old one-long-page view is a tap away.
  if (label === 'Settings') await page.getByRole('link', { name: 'Show every setting on one page' }).click();
}
async function revealCourseForm(page) {
  const section = page.locator('#add-course');
  const toggle = page.locator('button[aria-controls="add-course"]');
  // Wait for the list to load: either the first-course form or its disclosure is visible.
  await section.or(toggle).filter({ visible: true }).first().waitFor();
  if (await toggle.isVisible() && (await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
}
module.exports = { main, mainTab, tools, openTool, revealCourseForm };
