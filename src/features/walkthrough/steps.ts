import { getDb } from '../../data/db';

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

/** The step as this device should see it. */
export const stepFor = (step: TourStep, phone: boolean): TourStep => (phone && step.phone ? { ...step, ...step.phone } : step);

const hasAny = (store: 'courses' | 'lessons' | 'notes') => async () => (await (await getDb()).count(store)) > 0;

/**
 * Each step describes only what really exists on the site today. Keep each one short: what the
 * highlighted part does and why a student would use it. Details belong on the screens themselves.
 * Targets point at the actual control where there is one, so the highlight fits it closely.
 */
export const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    route: '/',
    title: 'Welcome to Study Forge',
    body: 'Your one place for courses, files, lectures, notes and studying. This short tour shows you around. Close it anytime with the X, and it remembers where you were. On the setup screen, Back to Study Forge returns to the welcome page without accepting the terms.',
  },
  {
    id: 'sections',
    route: '/',
    target: ['.nav-links'],
    title: 'Your sections',
    body: 'Choose one of four workspaces: Plan, Learn & Capture, Review, or Manage. Each opens its own home, with shortcuts to the tools inside. Tap the main tab again to return to that home.',
    phone: {
      body: 'The four tabs at the bottom open Plan, Learn & Capture, Review, and Manage. Each opens its own home and shows its tools. Tap the same tab again to return to its home. On a phone, the four tabs share the width evenly, and shortcut cards fill the content area.',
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
    body: 'Open Log In / Sign Up here to choose Log In or Sign Up. Sign in with email, Google, Microsoft, or Yahoo. Accounts are optional: notes and progress can sync, while files and recordings need Google Drive sync. Settings → Account shows your sign-in email and lets you request a password reset link.',
    phone: {
      body: 'Tap Log In / Sign Up, then pick a tab and use email or a supported provider. You can go back without an account. Find your sign-in email and Reset password in Settings → Account. Files and recordings need Google Drive sync to follow you.',
    },
  },
  {
    id: 'today',
    route: '/',
    target: ['[data-testid=start-studying]', '#content .page h1'],
    title: 'Today',
    body: 'Today is your homepage for classes, calendar plans, due dates, and the work you choose to do today. Start studying suggests a next step. The greeting name stays on this device. Find the clock and greeting right below today’s date. The clock follows Heading alignment and Text size in Appearance. Use See calendar in Next 7 days for the full calendar. Try Simple Mode to keep one suggested action and move the detailed dashboard and quick shortcuts out of the way. On a new account, the course form opens only when asked. Use Switch to Full view to restore the dashboard.',
  },
  {
    id: 'courses',
    route: '/courses',
    target: ['[data-tour="add-course"]'],
    title: 'Courses',
    body: 'Tap Add a course to open the form. With courses already saved, the form opens below the cards. To reorder cards in the same group, drag by the handle or tap it for Move earlier and Move later. Start blank or from a template such as Lecture, Lab, Writing, or Math. Inside a course, see the next meeting and deadline, and reopen your latest note or audio/video. Topics hold files and notes together. Edit course can say what kind of thing it is, which sets the word for its parts — Chapters, Modules, Sections. For optional Google Classroom or Google Calendar setup, use Settings → Account → School connections.',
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
    body: 'Add files from your device or Google Drive. On iPhone or iPad, web apps can’t receive files directly from Share. Use Share → Save to Files first, then Add files here or in your class. Select up to ten files and choose Study selected files to use them together. Study Reader can highlight a passage and take you back to the original.',
  },
  {
    id: 'planner',
    route: '/planner',
    target: ['[data-tour="add-planner"]'],
    title: 'Planner',
    body: 'Add assignments and exams, or select Import assignment to preview a link or pasted instructions. Upload Syllabus automatically fills in the deadlines, grading weights, and instructor names and emails it finds for you to review. The original stays in the course. Open Instructor contacts on the course page to see saved addresses or type contact details without a syllabus. Review a draft checks your paste against a saved rubric. Writing Helper flags grammar, punctuation, flow, and repeated wording. Open a saved assignment → Research sources to link a source and its citation.',
  },
  {
    id: 'study',
    route: '/study',
    target: ['[data-tour="study-intro"]'],
    title: 'Study',
    body: 'In Study, choose Create lesson from my materials. Guided Learn teaches and checks answers against your selected notes or cards, without a web lookup. Or choose Create from study materials, search in Choose sources, and select up to ten sources and make notes, flashcards, practice questions, or a short podcast. In the podcast player, ask about the sources or download the audio.',
  },
  {
    id: 'flashcards',
    route: '/cards',
    target: ['[data-tour="new-deck"]'],
    title: 'Flashcards',
    body: 'Open Review for Flashcards, Practice, and Exam Hall where available. Use Create from study materials to start from notes, supported files, or saved lecture transcripts. Make decks of cards and test yourself, or choose Open Matching and pick a flashcard deck for an untimed game. More study games includes Typed Recall and Category Sort. Use Combine flashcard decks to copy saved decks into one without changing the originals. Exam Hall turns your practice questions into timed mock exams.',
  },
  {
    id: 'practice',
    route: '/practice',
    target: ['[data-tour="new-practice"]'],
    title: 'Practice',
    body: 'Write your own questions, answer them without your notes, and check your work. Study Forge shows what you missed. Combine practice sets copies their saved questions into one new set. The calculator is here when a question needs working out.',
  },
  {
    id: 'calendar',
    route: '/calendar',
    target: ['[data-tour="calendar-add"]'],
    title: 'Your calendar',
    body: 'See your classes, events, and deadlines. Open My Schedule to view and print your schedule: college shows course meetings by weekday; school timetables can use periods, blocks, or a daily routine. Timetable edits save automatically. Use Calendar → My Schedule → Add class schedule to read a picture from your phone, choose a file, paste a schedule, or enter meetings. The editable Review your schedule panel is separate from the paste box. Review names, weekdays, dates, times, and rooms. For college, the printed semester fills in when clear. Confirm or change it in the preview. You can archive the whole group from Courses when it ends. Classes stop at their actual last date. Check printed dates for each class or enter its semester, shorter session, or school-year dates. School timetable dates can also be set in My Schedule. A room listed as “To be announced” stays visible, including in a calendar copy. Course folders and meetings are saved in StudyForge. Each new course already has Instructor contacts and Grades fields, ready to fill in later. Google Calendar is optional. Incoming assignments with a matching code use the existing course folder and color, even after a rename. For a school period list, review the classes and save class folders or fill My Schedule without guessing bell times. To send meetings to Google Calendar, choose Sync to another calendar after saving, select Google Calendar, then confirm the account. This adds those meetings once; it is not a subscription. Missing end times can be sent as start-only markers. Use Manage meeting links in My Schedule to choose individual online dates, or set a course link only when every meeting is online. To update already-exported Google copies with the course link, connect Google before saving. For an A/B or other rotating school schedule, turn it on in Settings → School, then set the cycle and assign classes in Calendar → My Schedule.',
  },
  {
    id: 'notes',
    route: '/notes',
    target: ['[data-tour="new-note"]'],
    title: 'Notes',
    body: 'Notes save as you type. Use Note templates for Cornell notes, worked examples, and more. Quick lecture uses a title like Lecture 3. In a course, Make topic notes pulls excerpts on one topic from selected class notes. The new note is named for the topic, and the originals stay intact. Use Combine notes to keep several saved notes together in a new copy. The buttons above a note add headings, lists that continue when you press Enter, checklists, and equations picked from a menu. Calculator opens a scientific or TI-84-style graphing calculator; it’s a study tool, not an exam calculator.',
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
    body: 'From a course, Record a lecture preselects that course and suggests the next title. Choose In person for the room or Virtual for your screen and lecture audio. Mark a moment without stopping the recording. Later, draft full notes or build on yours. In Transcript tools → Export format, download the full text or choose Print / Save as PDF.',
  },
  {
    id: 'backup',
    route: '/settings',
    target: ['[data-tour="backup-actions"]', '[data-tour="backup"]'],
    title: 'Back up your work',
    body: 'A backup saves everything in one file you can keep anywhere and restore on any computer. For the Home Screen app and offline study packs, open Settings → Install and offline.',
  },
  {
    id: 'trash',
    route: '/settings',
    target: ['[data-testid=nav-trash]', '[aria-labelledby=trash-heading]'],
    title: 'Nothing is deleted straight away',
    body: 'Anything you delete anywhere in Study Forge waits in Trash. Open the Manage workspace, then Trash. Restore puts it back where it was, and you can have Trash empty itself after a time you choose.',
    phone: {
      target: ['[data-testid=nav-trash]', '[aria-labelledby=trash-heading]'],
      body: 'Anything you delete anywhere in Study Forge waits in Trash under Manage. Open Trash inside Manage, or use Open Trash here in Settings. Restore puts it back where it was, and you can have Trash empty itself after a time you choose.',
    },
  },
  {
    id: 'search',
    route: '/search',
    target: ['[data-tour="search-box"] input', '[data-tour="search-box"]'],
    title: 'Search everything',
    body: 'Search your notes, files, flashcards, practice, planner and lessons, including the words inside PDFs, documents and pictures.',
  },
  {
    id: 'finish',
    route: '/',
    title: 'You’re ready',
    body: 'In Settings → Appearance, try Quick looks or change colors yourself. Adjust reading preferences or align headings and buttons separately. The ? at the top opens this tour again or takes you to Study Forge Academy for practice.',
  },
];
