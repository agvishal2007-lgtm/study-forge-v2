// Follow the real two-level workspace navigation rather than assuming every route is a main tab.
const areas = {
  Plan: ['Today', 'Courses', 'Classes', 'Planner', 'Calendar', 'Library'],
  'Learn & Capture': ['Study', 'Notes', 'Record', 'Study materials'],
  Review: ['Flashcards', 'Practice', 'Exam Hall', 'Progress'],
  Manage: ['Settings', 'Trash', 'Connections', 'Backups', 'Academy'],
};
const defaults = { Plan: 'Today', 'Learn & Capture': 'Study', Review: 'Flashcards', Manage: 'Settings' };
const main = (page) => page.getByRole('navigation', { name: 'Main', exact: true });
const mainTab = (page, name) => main(page).locator('[data-testid="workspace-primary"]').getByRole('link', { name, exact: true });
const tools = (page, area) => page.getByRole('navigation', { name: `${area} tools`, exact: true });
async function openTool(page, label) {
  if (Object.hasOwn(areas, label)) return mainTab(page, label).click();
  const area = Object.keys(areas).find(group => areas[group].includes(label));
  if (!area) return page.getByRole('navigation', { name: 'Account' }).getByRole('link', { name: label, exact: true }).click();
  await mainTab(page, area).click();
  const tool = tools(page, area).getByRole('link', { name: label, exact: true });
  if (defaults[area] !== label) await tool.click();
  await tool.and(page.locator('[aria-current="page"]')).waitFor();
}
module.exports = { main, mainTab, tools, openTool };
