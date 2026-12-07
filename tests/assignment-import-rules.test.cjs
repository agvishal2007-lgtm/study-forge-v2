const { test } = require('node:test');
const assert = require('node:assert/strict');
const rules = () => import('../src/data/assignmentImportRules.ts');

test('draft keeps labeled directions, rubric and source separate until review', async () => {
  const { draftAssignment, assignmentDetails } = await rules();
  const draft = draftAssignment('Title: Lab report\nDue: February 5, 2027\nInstructions:\nInterpret the data.\nRubric:\n10 points for evidence.\nRequirements: Attach a chart.', 'https://course.example.edu/assignment?session=secret#page', 'biology');
  assert.equal(draft.title, 'Lab report');
  assert.equal(draft.dueDate, '2027-02-05');
  assert.equal(draft.courseId, 'biology');
  assert.equal(draft.rubric, '10 points for evidence.');
  assert.match(assignmentDetails(draft), /Interpret the data.\nAttach a chart.\n\nRubric:/);
  assert.equal(draft.sourceUrl, 'https://course.example.edu/assignment');
});

test('no date is guessed from conflicting, ambiguous, relative or invalid deadlines', async () => {
  const { draftAssignment } = await rules();
  assert.equal(draftAssignment('Read the chapter tomorrow.').dueDate, '');
  for (const raw of ['Due: 06/07/2027', 'Due: tomorrow', 'Due: 2027-02-29', 'Due: Feb 3', 'Due: 2027-10-01\nDeadline: 2027-10-02']) {
    const draft = draftAssignment(raw);
    assert.equal(draft.dueDate, '', raw);
    assert.equal(draft.dateNeedsReview, true, raw);
  }
});

test('only HTTPS sources without embedded credentials are accepted', async () => {
  const { assignmentSource } = await rules();
  for (const url of ['javascript:alert(1)', 'file:///Users/test/a.html', 'https://user:password@example.edu/', 'http://example.org']) {
    assert.equal(assignmentSource(url), null);
  }
});
