import { getDb } from '../../data/db';
import { showsExamTools, type SchoolLevel } from '../../data/schoolLevelRules';

export interface TourAction {
  /** Checks saved data. If this is already true, the student isn't asked again. */
  isDone: () => Promise<boolean>;
  /** Shown while Next is locked. */
  instruction: string;
  /** Shown once it's done. */
  doneMessage: string;
  /** Later screens this action passes through, and what to highlight on them. */
  follow?: { match: RegExp; target: string[] }[];
}

export interface TourStep {
  id: string;
  /** The screen to open for this step. Leave out to stay on the current screen. */
  route?: string;
  /** What to spotlight, first match wins. Leave out for a message in the middle of the screen. */
  target?: string[];
  title: string;
  body: string;
  details?: { label: string; sections: readonly string[] };
  /** Something the student must really do before moving on. */
  action?: TourAction;
  /**
   * What this step says and points at where there is no side menu — a phone, or a narrow window.
   *
   * One tour, not two: the steps, their order and the student's place in them are the same on every
   * device, and only the parts that are really different are written twice. Two separate tours
   * would drift apart, and the one nobody was looking at would be the one that broke.
   */
  phone?: Partial<Pick<TourStep, 'title' | 'body' | 'target' | 'route'>>;
}

/** The width where the side menu goes away. The same number as the stylesheet's. */
export const NO_SIDEBAR = 720;

/** Exam Hall isn't part of elementary school, so its step isn't either. */
export const tourStepsFor = (level: SchoolLevel, full = true): TourStep[] =>
  TOUR_STEPS.filter((step) => (step.id !== 'exams' || showsExamTools(level)) && (full || SHORT_TOUR.includes(step.id)))
    // Campus directions are only for college, so younger students never read about them.
    .map((step) => (level === 'college' || !step.details ? step
      : { ...step, details: { ...step.details, sections: step.details.sections.filter((words) => !words.startsWith('New to campus?')) } }));

/** The short tour. Everything else is said the first time its page opens. */
const SHORT_TOUR = ['welcome', 'sections', 'add', 'courses', 'finish'];
export const pageTipFor = (pathname: string, level: SchoolLevel): TourStep | undefined =>
  tourStepsFor(level).find((step) => step.route === pathname && step.route !== '/' && !SHORT_TOUR.includes(step.id));

/** The step as this device should see it. */
export const stepFor = (step: TourStep, phone: boolean): TourStep => (phone && step.phone ? { ...step, ...step.phone } : step);

const hasAny = (store: 'courses' | 'lessons' | 'notes') => async () => (await (await getDb()).count(store)) > 0;

/**
 * Each step describes only what really exists on the site today. Keep each one short: what the
 * highlighted part does and why a student would use it. Details belong on the screens themselves.
 * Targets point at the actual control where there is one, so the highlight fits it closely.
 */
const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    route: '/',
    title: 'Welcome to Study Forge',
    body: 'Your one place for courses, files, lectures, notes and studying. This short tour shows you around. Close it anytime with the X, and it remembers where you were.',
  },
  {
    id: 'sections',
    route: '/',
    target: ['.nav-links'],
    title: 'Your sections',
    body: 'Choose one of four workspaces: Plan, Learn & Capture, Review, or Manage. Each shows its tools in a bar at the top. Plan opens Today, Manage opens Settings, and the other two open a home with shortcuts.',
    phone: {
      body: 'The four tabs at the bottom open Plan, Learn & Capture, Review, and Manage. Each shows its tools in a bar at the top. Plan opens Today, Manage opens Settings, and the other two open a home with shortcuts.',
    },
  },
  {
    id: 'add',
    route: '/',
    target: ['[data-tour=smart-add]'],
    title: 'Create or Add Something',
    body: 'Use the + button to add study materials, create notes or flashcards, record lectures, and organize your courses and topics. Study Forge helps you place everything where it belongs.',
  },
  {
    id: 'account',
    route: '/',
    target: ['[data-tour=account]', '.topbar'],
    title: 'Your account',
    body: 'Open Log In / Sign Up here (it just says Log in when the window is narrower) to choose Log In or Sign Up. Sign in with email, Google, Microsoft, or Yahoo. Accounts are optional: notes and progress can sync, while files and recordings need Google Drive sync. Settings → Account shows your sign-in email, a password reset link, and Ways to sign in, where you can add a backup way in.',
    phone: {
      body: 'Tap Log in, then pick a tab and use email or a supported provider. You can go back without an account. Settings → Account has your sign-in email, Reset password, and Ways to sign in for a backup way in. Files and recordings need Google Drive sync to follow you.',
    },
  },
  {
    id: 'today',
    route: '/',
    target: ['[data-testid=start-studying]', '#content .page h1'],
    title: 'Today',
    body: "See what’s scheduled, and everything due in one list: late work first, then today, then this week. Start studying suggests one next step. For a shorter view, tap Simple Mode in the top bar. It’s the same switch as Settings → Appearance. On a phone, ⋯ More, next to your picture or Log in, holds the to-do list, focus sounds, and light/dark.",
    details: { label: "More about Today", sections: [
      "Today’s schedule also shows today’s study plan times as suggestions. They aren’t added to your calendar unless you add the plan. Flashcards, practice, progress and recent work are under More at the bottom; open it once and it stays open.",
      "The work you choose for today never changes its deadline, and each task shows its next suggested study time. Signed in, your chosen work days and study hours follow you to other devices. Today’s schedule shows classes and events that aren’t marked done. Use See full calendar for the rest. Flashcards to review and practice mistakes have their own cards nearby.",
      "The day before an exam, Today offers your exam plan. After a few days away, it lists what came due. On Sundays, it looks back at your week.",
      "Today greets you by name once you add one. Change or clear it in Settings → Appearance. Signed in, it follows your account. The clock follows Heading alignment and Text size in Appearance. On Learn & Capture and Review, Simple Mode puts common tools first. Open More for the rest. Archiving a class or course and moving it to Trash are at the bottom of its page. The same switch turns it off everywhere.",
    ] },
  },
  {
    id: 'courses',
    route: '/courses',
    target: ['[data-tour="add-course"]'],
    title: 'Courses',
    body: 'Tap Add a course to open the form. Start blank or from a template such as Lecture, Lab, Writing, or Math. A new course shows three ways to start. Choose Show every section for grades, topics and the rest.',
    details: { label: 'More about courses', sections: ['With courses already saved, the form opens below the cards. To reorder cards in the same group, drag by the handle or tap it for Move earlier and Move later. Inside a course, see the next meeting and deadline, and reopen your latest note or audio/video. Edit course can say what kind of thing it is, which sets the word for its parts — Chapters, Modules, Sections. For optional Google Classroom or Google Calendar setup, use Settings → Account → School connections.'] },
    action: {
      isDone: hasAny('courses'),
      instruction: 'Try it: add one of your real classes, then press Create course.',
      doneMessage: 'Nice, you have a course. You can add more anytime.',
    },
  },
  {
    id: 'library',
    route: '/library',
    target: ['[data-tour="add-files"]'],
    title: 'Add your files',
    body: 'Add files from your device or Google Drive. On iPhone or iPad, web apps can’t receive files directly from Share. Use Share → Save to Files first, then Add files here or in your class.',
    details: { label: 'More about files', sections: ['Select up to ten files and choose Study selected files to use them together. Study Reader can highlight a passage and take you back to the original.'] },
  },
  {
    id: 'planner',
    route: '/planner',
    target: ['[data-tour="add-planner"]'],
    title: 'Planner',
    body: "Use Planner to track work and deadlines. Add an item yourself or choose Import assignment to review a link or pasted instructions.",
    details: { label: "Syllabi, rubrics, and sources", sections: [
      "Upload Syllabus in a course to fill in any deadlines, grading weights, instructor names, and emails it finds. Check the results before adding them. The original file stays in the course. Instructor contacts also accepts manual entries.",
      "Check my writing looks at grammar, flow, and repeated wording, and at a saved rubric if you pick one.",
      "If no items match your current view, Clear filters brings you back to the full Planner list.",
      "A name, course and due date are enough. More details holds the rest. From a course, Add assignment brings you back there. After saving, you can attach instructions or a rubric, add steps, or link and cite Research sources.",
    ] },
  },
  {
    id: 'study',
    route: '/study',
    target: ['[data-tour="study-intro"]'],
    title: 'Study',
    body: 'Turn your own notes or cards into a guided lesson: read each idea, check it, then recall it. Missed questions can become flashcards. It uses only what you choose, not the web.',
    details: { label: 'More about Study', sections: ['In Study, choose Create lesson from my materials. For anything else, choose Create from study materials in Review, search in Choose sources, and select up to ten sources to make notes, flashcards, practice questions, or a short podcast. Pick what to make with the picture buttons, then keep only the cards you want. A podcast also quizzes you: answer by typing, or use Talk with the host where your browser supports it. In the player, ask about the sources or download the audio.'] },
  },
  {
    id: 'flashcards',
    route: '/cards',
    target: ['[data-tour="new-deck"]'],
    title: 'Flashcards',
    body: 'Make a deck of cards and test yourself. Tap to flip, then drag the card or use the arrow keys, or talk through your cards out loud. Each card comes back when it’s due, and before your exam. Review shows what’s due right now, and your last seven days. Review also has Practice and study games.',
    details: { label: 'More about flashcards', sections: ['Use Create from study materials to start from notes, supported files, or saved lecture transcripts. Choose Open Matching and pick a deck for an untimed game; More study games includes Typed Recall and Category Sort. Combine flashcard decks copies saved decks into one without changing the originals. Exam Hall turns your practice questions into timed mock exams.', 'Write clear definitions such as “Estuary: A coastal area where fresh and salt water mix.” A list of “Term: definition” lines works too. Study Forge can put each term on the front and your definition on the back. Preview the cards before saving.'] },
  },
  {
    id: 'practice',
    route: '/practice',
    target: ['[data-tour="new-practice"]'],
    title: 'Practice',
    body: 'Write your own questions, answer them without your notes, and check your work. Study Forge shows what you missed, and Why was I wrong? opens where the answer came from. When you finish, missed questions can become flashcards. Combine practice sets copies their saved questions into one new set. The calculator is here when a question needs working out.',
  },
  {
    id: 'games',
    route: '/review/games',
    target: ['[data-tour="review-games"]'],
    title: 'Study games',
    body: 'Play with the flashcards you already have. Typed Recall asks you to type the answer, Category Sort has you group terms, and Matching pairs them up. Games never change when a card comes back.',
  },
  {
    id: 'exams',
    route: '/exams',
    target: ['[data-tour="exam-start"]'],
    title: 'Exam Hall',
    body: 'Take a timed mock exam made from your own practice questions. Answers stay hidden until you finish. Exam Hall also shows what to practice next and what’s left before each exam.',
  },
  {
    id: 'progress',
    route: '/progress',
    target: ['[data-tour="progress-streak"]'],
    title: 'Progress',
    body: 'See your study streak, what you reviewed this week, and which topics need another look. Work on next takes you straight to them. It counts your saved work only and never predicts a grade.',
  },
  {
    id: 'calendar',
    route: '/calendar',
    target: ['[data-testid="calendar-my-schedule"]', '[data-tour="calendar-add"]'],
    title: 'Your calendar',
    body: "See classes, events and due dates together. In My Schedule, add your classes from a picture, a file or by hand. Study plan then fits study time around them for you, with room for meals, rest and friends.",
    details: { label: "Schedule imports and Google Calendar", sections: [
      "If a replacement file can’t be read, the previous review stays available. Try another file, paste the schedule, or add a class by hand.",
      "Use My Schedule to view, edit, and print your schedule. College meetings use weekdays; school timetables can use periods, blocks, or a daily routine. Turn on A/B rotation in Settings → School, then set the cycle in My Schedule.",
      "The import preview is separate from the paste box. Check course names, weekdays, times, rooms, and the dates classes start and end. Confirm the term if it was detected; no dates or bell times should be guessed. A room marked “To be announced” stays visible. You can archive a completed term from Courses.",
      "Saving creates or updates courses and meetings in Study Forge. Instructor contacts and Grades are ready in each course. Incoming calendar assignments use an existing course and its color when the course code matches.",
      "Study plan makes itself from your classes, events and what’s due. Take out a session, change when you can study, or add the plan to your calendar.",
      "New to campus? is a button on the Calendar page for college students. Enter your college and it gives walking directions to each class building.",
      "While Study Forge is open, it says when to leave for class. Change or turn that off in Settings, under Reminders.",
      "Sync to another calendar, on the Calendar page, sends a copy to Google, Apple, Outlook or any other calendar.",
      "Google Calendar is optional. Choose Sync to another calendar → Google Calendar to send a one-time copy, not a subscription. Missing end times can be exported as start-only markers. Use Manage meeting links for individual online dates, or set a course-wide link only when every meeting is online. Connect Google before saving changes to meeting links you already exported.",
    ] },
  },
  {
    id: 'notes',
    route: '/notes',
    target: ['[data-tour="new-note"]'],
    title: 'Notes',
    body: 'Notes save as you type, and bold looks bold right away. Use Note templates for Cornell notes, worked examples, and more. The buttons above a note add headings, lists, checklists, and equations.',
    details: { label: 'More about notes', sections: ['Quick lecture uses a title like Lecture 3. In a course, Make topic notes pulls excerpts on one topic from selected class notes. The new note is named for the topic, and the originals stay intact. Use Combine notes to keep several saved notes together in a new copy. Calculator opens a scientific or TI-84-style graphing calculator; it’s a study tool, not an exam calculator.'] },
    action: {
      isDone: hasAny('notes'),
      instruction: 'Try it: press New note and type anything. It saves by itself.',
      doneMessage: 'Your note is saved. You can find it in Notes anytime.',
      follow: [{ match: /^\/notes\/.+/, target: ['.note-body-label'] }],
    },
  },
  {
    id: 'record-type',
    route: '/record',
    target: ['[data-tour="record-source"]', '#content .page h1'],
    title: 'Record lectures',
    body: 'Choose In person or Virtual, then Start recording. If a class is meeting now, it’s picked for you. Name and file it while it records.',
    details: { label: 'More about recordings', sections: ['From a course, Record a lecture preselects that course and suggests the next title. If you already have transcript text, paste it into the recording’s Transcript setup. Later, draft full notes or build on yours. In Transcript tools → Export format, download the full text or choose Print / Save as PDF.'] },
  },
  {
    id: 'backup',
    route: '/settings/storage',
    target: ['[data-tour="backup-actions"]', '[data-tour="backup"]'],
    title: 'Back up your work',
    body: 'A backup saves everything in one file you can keep anywhere and restore on any computer. For the Home Screen app and offline study packs, open Settings → Install and offline.',
  },
  {
    id: 'trash',
    route: '/trash',
    target: ['[data-testid=nav-trash]'],
    title: 'Nothing is deleted straight away',
    body: 'Anything you delete anywhere in Study Forge waits in Trash. Open Manage, then Trash in the bar at the top. Restore puts it back where it was, and you can have Trash empty itself after a time you choose.',
    phone: {
      body: 'Anything you delete anywhere in Study Forge waits in Trash. Tap Manage, then Trash in the bar at the top. Restore puts it back where it was, and you can have Trash empty itself after a time you choose.',
    },
  },
  {
    id: 'search',
    route: '/search',
    target: ['[data-tour="search-box"] input', '[data-tour="search-box"]'],
    title: 'Search everything',
    body: 'Search your notes, files, flashcards, practice, planner and lessons, including the words inside PDFs, documents and pictures. Press / on most pages to jump here. If a word is misspelled, it suggests the right one.',
  },
  {
    id: 'finish',
    route: '/',
    title: 'You’re ready',
    body: 'You’re set. Start on Today, or add your first course. Each page says what it’s for the first time you open it. The ? at the top shows how any page works, opens this tour again, or takes you to Study Forge Academy.',
    details: { label: 'Make it yours', sections: ['In Settings → Appearance, try Quick looks or change colors yourself. Adjust reading preferences or align headings and buttons separately.'] },
  },
];
