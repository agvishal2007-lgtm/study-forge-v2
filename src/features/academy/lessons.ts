/*
 * Academy lessons. Each teaches one skill in a few short parts: a sentence or two, a look at where
 * it lives, a hands-on activity in a practice copy (never the student's real work), and feedback.
 * A lesson is finished only when its activity is done. Every lesson is about something that exists
 * and works today, and its honest limits are in its tip rather than in a long article.
 */

/** A pretend screen for "find it" activities: a menu down the side, a top bar, and the page's buttons. */
export interface MockScreen {
  page: string;
  nav: string[];
  top: string[];
  buttons: string[];
}

const NAV = ['Plan', 'Learn & Capture', 'Review', 'Manage'];
const TOP = ['+', 'Search', 'Light / dark', '?'];
export const screen = (page: string, buttons: string[]): MockScreen => ({ page, nav: NAV, top: TOP, buttons });

export type Activity =
  | { type: 'find'; screen: MockScreen; target: string; prompt: string; hint: string }
  | { type: 'choice'; question: string; options: { text: string; correct: boolean; why: string }[] }
  | { type: 'course' }
  | { type: 'topic' }
  | { type: 'flashcard' }
  | { type: 'note' }
  | { type: 'trash' }
  | { type: 'steps' }
  | { type: 'rename' };

export interface Lesson {
  id: string;
  title: string;
  /** One or two sentences: what this is. */
  intro: string;
  /** Where it lives, shown on a pretend screen with the part highlighted. */
  demo?: { screen: MockScreen; highlight: string; caption: string };
  activity: Activity;
  /** What just happened, shown once the activity is done. */
  feedback: string;
  /** One honest limit or tip, shown when the lesson is finished. */
  tip?: string;
}

export interface Module {
  id: string;
  title: string;
  description: string;
  level: 'Start here' | 'Everyday' | 'Going further';
  icon: string;
  lessons: Lesson[];
}

export const MODULES: Module[] = [
  {
    id: 'getting-started',
    title: 'Getting started',
    description: 'Find your way around and set up your first course.',
    level: 'Start here',
    icon: '/',
    lessons: [
      {
        id: 'today',
        title: 'Your Today dashboard',
        intro: 'Today is your homepage: your schedule, and one list of work with late things first, then today, then this week. Start studying suggests one next step and says why.',
        demo: { screen: screen('Today', ['Start studying', 'Also worth doing', 'Next 7 days']), highlight: 'Start studying', caption: 'Start studying sits at the top of Today. Open Next 7 days, day by day to see the whole week.' },
        activity: { type: 'find', screen: screen('Today', ['Next 7 days', 'Start studying', 'Your last 7 days', 'Also worth doing']), target: 'Start studying', prompt: 'Tap the button that picks your next study task.', hint: 'It’s the one that starts studying for you.' },
        feedback: 'That’s it. Each task shows its next suggested study time. Today also suggests saved assignment steps, and Work to do links you to the assignment and its working document or materials when you’ve saved them. Flashcards, progress and recent work are under More at the bottom.',
      },
      {
        id: 'navigation',
        title: 'Getting around',
        intro: 'Tap Plan, Learn & Capture, Review, or Manage to open it. Its tools are in the bar at the top. Plan opens Today, and Manage opens Settings, with Backups, Trash, and Academy beside it.',
        demo: { screen: screen('Today', ['Start studying']), highlight: 'Plan', caption: 'Plan opens Today, with Planner and Calendar alongside it.' },
        activity: { type: 'find', screen: screen('Today', ['Start studying']), target: 'Plan', prompt: 'You have an essay due Friday. Which workspace contains Planner?', hint: 'Choose the workspace for planning your days and deadlines.' },
        feedback: 'Right: open Plan, then Planner for assignments, exams, and due dates. The + at the top can add one too.',
        tip: 'Tap Simple Mode in the top bar, or use Settings → Appearance, to put everyday tools first. Open More on a workspace home to see the rest.',
      },
      {
        id: 'school-level',
        title: 'School settings',
        intro: 'Open Settings → School to choose your school level, term format, and whether the app says Courses or Classes. You can add a class without setting up a term.',
        demo: { screen: screen('Settings', ['School', 'Appearance', 'Study tools']), highlight: 'School', caption: 'School level, school years and wording live here.' },
        activity: {
          type: 'choice',
          question: 'You pick Middle school. What happens?',
          options: [
            { text: 'Everything stays on this device, with no account and no syncing', correct: true, why: 'Right. Elementary and Middle school keep all your work on the one device, so there is no sign-in and Google and Dropbox stay off. Study Forge never asks your age.' },
            { text: 'Your classes and marks are deleted and set up again', correct: false, why: 'No. Changing your school only changes wording and what is offered. Nothing you have made is touched.' },
            { text: 'You have to enter your age first', correct: false, why: 'No. Study Forge never asks anyone\u2019s age. The school you pick is all it goes by.' },
          ],
        },
        feedback: 'Your classes are grouped under the term you name, so next year\u2019s stay apart from this year\u2019s. You pick your school on the first screen, and can change it any time in Settings.',
        tip: 'Turn on rotation in Settings → School. Choose the cycle and class blocks in Calendar → My Schedule.',
      },
      {
        id: 'create-course',
        title: 'Create a course',
        intro: 'A course holds your files, notes, recordings, and assignments. Up next shows the next scheduled meeting or deadline, along with recent material.',
        demo: { screen: screen('Courses', ['Create course', 'Start a new semester']), highlight: 'Create course', caption: 'Tap Add a course to reveal the form. If you already have courses, it opens below your cards. Enter the class name and press Create course.' },
        activity: { type: 'course' },
        feedback: 'You made a practice course. Your real one opens with three ways to start, and Show every section brings up the rest. It works the same way, and you can start from a template such as Lecture or Lab.',
      },
      {
        id: 'add-topic',
        title: 'Add a topic',
        intro: 'Topics split a course into parts, such as chapters or units. Files, notes and recordings can sit in a topic.',
        activity: { type: 'topic' },
        feedback: 'Topics appear inside the course in the order you add them. You can rename, move or put them in Trash later.',
      },
    ],
  },
  {
    id: 'study-tools',
    title: 'Study tools',
    description: 'Flashcards, notes with lists, practice questions and the calculator.',
    level: 'Everyday',
    icon: '/cards',
    lessons: [
      {
        id: 'flashcards',
        title: 'Make and review a flashcard',
        intro: 'A flashcard has a front and a back. After you answer, you say how it went, and Study Forge schedules the next review. Talk through my cards lets you answer out loud. Review also lists due decks and weak cards.',
        activity: { type: 'flashcard' },
        feedback: 'Good moves a card one step along its schedule (1, 5, 10, then 15 days). Again brings it back today, Hard tomorrow, and Easy skips a step. With an exam coming up in the course, cards come back before it.',
        tip: 'Tap a card to flip it. Then drag it left for Again, down to the middle for Unsure (Hard), or right for Good, or use the arrow keys. Read the back reads the answer out loud when you want it. In Review, choose Open Matching. Choose a flashcard deck and go straight to the game. Retry missed pairs without changing your flashcard schedule. More study games includes Typed Recall and Category Sort.',
      },
      {
        id: 'make-study-materials',
        title: 'Turn class material into study tools',
        intro: 'In Review, choose Create from study materials. Start with a note, a readable file, or a transcript. Pick what to make with the picture buttons, then tick the cards or questions to keep. You can fix a card right there.',
        demo: { screen: screen('Class handout', ['Download', 'Make study materials', 'Back to Library']), highlight: 'Make study materials', caption: 'Start from the saved material, then choose the kind of practice you want. The original stays where it is.' },
        activity: {
          type: 'choice',
          question: 'You want a practice set based on an imported lecture recording. What should you use?',
          options: [
            { text: 'Make and check its transcript, then preview a practice set from it', correct: true, why: 'The transcript is the readable source. Check names, numbers, and anything the model might have heard wrong.' },
            { text: 'Make questions directly from the audio without a transcript', correct: false, why: 'Make a transcript first. Study Forge uses the saved text, not guesses about the audio.' },
            { text: 'Start a new empty class', correct: false, why: 'Start with the recording you already saved. Its class and source are kept with the study materials.' },
          ],
        },
        feedback: 'Right. Review the preview and save what you want. Choose Create lesson from my materials in Study. Guided Learn shows where you are in each group. Read the ideas, check them with choices when available, then recall them without choices. Answers come from your selected notes or cards, not the web.',
        tip: 'Study materials use readable text. A slide that is only a picture or a scanned page may need OCR or copied text, and transcript mistakes can carry through.',
      },
      {
        id: 'notes-lists',
        title: 'Notes with bullet lists',
        intro: 'Choose a note template or start blank. Quick lecture suggests a title like Lecture 3. Notes save as you type, and bold looks bold right away. Bullets and Numbering start a list, and Enter continues it.',
        activity: { type: 'note' },
        feedback: 'Enter added the next bullet for you, and pressing Enter on an empty bullet ends the list. Numbered lists work the same way.',
        tip: 'In a course, Make topic notes finds excerpts in the class notes you select. Review the excerpts, then save a new note named for the topic. The original notes stay unchanged.',
      },
      {
        id: 'practice-answer',
        title: 'Answering a practice question',
        intro: 'Practice shows one question at a time. Nothing is checked until you press Submit. High school also offers SAT and PSAT practice on the main Practice page.',
        activity: {
          type: 'choice',
          question: 'Practice: a plant is kept in the dark for a week and its leaves turn pale. What did it stop making?',
          options: [
            { text: 'Chlorophyll', correct: true, why: 'Plants need light to keep making chlorophyll, the green pigment in their leaves.' },
            { text: 'Oxygen for its roots', correct: false, why: 'Roots take oxygen from the soil. The pale leaves point to the missing green pigment.' },
            { text: 'Water', correct: false, why: 'A plant takes in water; it doesn’t make it. Pale leaves mean less chlorophyll.' },
          ],
        },
        feedback: 'That’s how Practice works: choose, press Submit, then read why. Your latest answer to each question is what counts. At the end, you can make flashcards from what you missed.',
        tip: 'After practice or a checked exam, retry what you missed now or schedule it for later. If a question has a saved source, open it to see the original material.',
      },
      {
        id: 'calculator',
        title: 'Using the calculator honestly',
        intro: 'The calculator has a Scientific mode and a Graphing mode, and opens from notes and Practice.',
        activity: {
          type: 'choice',
          question: 'Your professor allows a calculator in tomorrow’s exam. Can you use Study Forge’s?',
          options: [
            { text: 'Only if your instructor’s and exam provider’s rules allow it', correct: true, why: 'It is a study tool, not an officially approved exam calculator. Their rules decide.' },
            { text: 'Yes, any calculator is fine if one is allowed', correct: false, why: 'Exams often allow only approved models. Check your instructor’s and exam provider’s rules.' },
            { text: 'Yes, it closes itself during exams', correct: false, why: 'It closes itself in a Study Forge mock exam, not in your school’s exams. Follow your school’s rules.' },
          ],
        },
        feedback: 'Right. You are responsible for using it honestly, and Study Forge isn’t responsible for any use that breaks a school or exam rule.',
      },
      {
        id: 'focus-sounds',
        title: 'Sound to study to',
        intro: 'Steady background sound, from the top bar (⋯ More on a phone) or Settings: brown, pink and white noise, a fan and wind. Your browser makes it as it plays: nothing downloads, and there are no words.',
        demo: { screen: screen('Settings', ['Focus sounds', 'Play Brown noise', 'Overall volume', 'Stop after a while']), highlight: 'Play Brown noise', caption: 'Press a sound to start it. Play more than one to mix them.' },
        activity: {
          type: 'choice',
          question: 'You start Brown noise, then go to your notes. What happens to the sound?',
          options: [
            { text: 'It keeps playing, the same one, until you stop it', correct: true, why: 'Right. Moving around Study Forge never restarts it or starts a second copy.' },
            { text: 'It stops, because you left the page', correct: false, why: 'It carries on, so you can study while it plays.' },
            { text: 'It starts again from the beginning', correct: false, why: 'Nothing restarts. It is one sound, playing once.' },
          ],
        },
        feedback: 'Each sound has its own volume, and there is one overall volume. The timer fades out rather than cutting off.',
        tip: 'It never starts on its own when you open Study Forge, and it comes out of your speakers, so stop it before recording a lecture.',
      },
    ],
  },
  {
    id: 'recording',
    title: 'Recording and transcripts',
    description: 'Record lectures, take notes tied to the moment, and understand transcripts.',
    level: 'Everyday',
    icon: '/record',
    lessons: [
      {
        id: 'record-lecture',
        title: 'Recording a lecture',
        intro: 'Record lectures in person with your microphone, or virtual ones with your screen and sound. The class meeting now is picked for you, and you can name and file it while it records.',
        demo: { screen: screen('Record', ['In person', 'Virtual', 'Start recording']), highlight: 'In person', caption: 'In person records the room with your microphone.' },
        activity: { type: 'find', screen: screen('Record', ['Virtual', 'Start recording', 'In person']), target: 'Virtual', prompt: 'Your lecture is on Zoom. Which choice records it with its sound?', hint: 'The lecture is on your screen, not in the room.' },
        feedback: 'Right. Virtual records your screen and the lecture audio; when the browser asks, share the lecture and turn on its sound. It needs a Chrome-based browser on a computer.',
      },
      {
        id: 'transcripts',
        title: 'Understanding transcripts',
        intro: 'Your device makes the transcript without sending audio to a speech service. If you sign in, saved transcript text can sync across devices. Your notes stay tied to the lecture time.',
        activity: {
          type: 'choice',
          question: 'Your transcript says “the balance cheat” where the professor said “the balance sheet”. What’s going on?',
          options: [
            { text: 'Transcripts can contain mistakes, so check anything important against the recording', correct: true, why: 'Speech recognition makes mistakes, especially with noise or new terms. The recording is the real source.' },
            { text: 'The recording is damaged', correct: false, why: 'The recording is fine. The transcript is a best guess at the words, and guesses can be wrong.' },
            { text: 'Study Forge changed what was said', correct: false, why: 'Nothing is changed on purpose. Speech recognition just misheard it.' },
          ],
        },
        feedback: 'Right. Tap a moment note to jump to that point in the recording and hear it for yourself.',
      },
      {
        id: 'video-moment-notes',
        title: 'Taking notes on an online video',
        intro: 'In Notes, choose Take notes from a video link. Paste a YouTube or public Vimeo link and enter the time and your note. If the address already includes a time, you can leave that box blank.',
        activity: {
          type: 'choice',
          question: 'The explanation starts at 12:34. How can you get back to that moment later?',
          options: [
            { text: 'Save 12:34 as a video moment with your note', correct: true, why: 'The timestamp link opens the video provider at that moment.' },
            { text: 'Wait for Study Forge to download the video', correct: false, why: 'The video stays with its provider. Study Forge keeps the link and the note.' },
            { text: 'Make a transcript first', correct: false, why: 'You can write and save a timestamp without a transcript.' },
          ],
        },
        feedback: 'Right. Add more moments in the same note, and download Markdown if you want a copy with the links.',
      },
    ],
  },
  {
    id: 'planning',
    title: 'Planning',
    description: 'Assignments, steps, the calendar and grades.',
    level: 'Everyday',
    icon: '/planner',
    lessons: [
      {
        id: 'tick-tasks',
        title: 'Ticking things off',
        intro: 'Every task has a real checkbox. Tapping it is the save: there is no Save button anywhere, and it is kept on this device and sent to your other devices on its own.',
        demo: { screen: screen('Planner', ['Add item', 'Everything', 'Still to do', 'Done']), highlight: 'Done', caption: 'A new item needs only a name; More details holds the rest. Choose Done for finished work. If a course or kind filter hides it, clear your filters and choose Done again.' },
        activity: {
          type: 'choice',
          question: 'In Settings you choose "Steps aside" for finished tasks. You tick off "Read chapter 4". Where is it?',
          options: [
            { text: 'In Done, still ticked and still readable', correct: true, why: 'Right. Stepping aside only takes it out of the active list. The task itself is unchanged and Done always has it.' },
            { text: 'Deleted', correct: false, why: 'No. None of the three choices ever deletes or changes a task.' },
            { text: 'Crossed out in the list', correct: false, why: 'That is the "Crossed out" choice. "Steps aside" takes it out of the list instead.' },
          ],
        },
        feedback: 'Three choices in Settings and no more: a ticked task stays put and readable, stays and is crossed out, or steps aside. Un-ticking it anywhere puts it straight back.',
        tip: 'Your checklist shows no score on purpose. The Progress section has the numbers if you want them.',
      },
      {
        id: 'assignment-steps',
        title: 'Break an assignment into steps',
        intro: 'Open any Planner item to split it into steps with your own target dates. The real due date never changes.',
        activity: { type: 'steps' },
        feedback: 'Each tick moved the progress on. Finishing every step only offers to mark the item done; it never does it by itself.',
      },
      {
        id: 'calendar',
        title: 'Using the calendar',
        intro: 'Calendar shows classes, events and deadlines by date. Use My Schedule to view or print class meetings or a school timetable. Use Calendar → My Schedule → Add class schedule to import or enter meetings.',
        demo: { screen: screen('My Schedule', ['Add class schedule', 'Manage meeting links', 'Print schedule']), highlight: 'Add class schedule', caption: 'Add class schedule reads pictures, documents, and pasted lists. The editable review is separate from the paste box. Check each class’s first and last dates before saving; a shorter session can end before the rest of the term. If the dates aren’t printed, enter them rather than guessing. A room listed as “To be announced” stays visible in Study Forge and in the calendar copy. For middle or high school, a labeled period list can add class folders and a timetable without inventing bell times.' },
        activity: { type: 'find', screen: screen('Calendar', ['Google Calendar', 'Add to calendar', 'My Schedule']), target: 'Add to calendar', prompt: 'You have a study group on Thursday at 6 pm. Tap the button to put it on your calendar.', hint: 'A one-off thing you want on your calendar is an event.' },
        feedback: 'Right. Events can belong to a course, and Planner deadlines appear automatically. To copy your calendar to Google, Apple or Outlook, choose Sync to another calendar. Connect Google before saving a course link to update matching copies there.',
      },
      {
        id: 'study-plan',
        title: 'Let Study Forge plan your studying',
        intro: 'Calendar → Study plan makes itself. It reads your classes, events and what’s due, then fits study time into the free parts of your day.',
        demo: { screen: screen('Calendar', ['My Schedule', 'Study plan', 'Add to calendar']), highlight: 'Study plan', caption: 'Open When I can study to change your days, hours, session length and free time. Each school level starts with hours that suit it.' },
        activity: {
          type: 'choice',
          question: 'Your plan has you studying when you want to see friends. What’s the quickest fix?',
          options: [
            { text: 'Keep that evening free, or take that session out', correct: true, why: 'Right. The plan moves the work to another free time before it’s due, or tells you what no longer fits.' },
            { text: 'Delete the assignment', correct: false, why: 'The work is still due. Change the plan, not the assignment.' },
            { text: 'Nothing, the plan can’t change', correct: false, why: 'It’s yours. Take out any session, or change your hours, and it plans again.' },
          ],
        },
        feedback: 'Walking, meals, rest and time off are already counted, so they don’t show as tasks. Add this plan to my calendar puts the sessions on your Study Forge calendar, and you can undo it.',
        tip: 'Give work a time estimate in Planner and the plan fits you better.',
      },
      {
        id: 'reminders',
        title: 'What reminders can and can’t do',
        intro: 'Study Forge shows what’s due on Today and the calendar. While it’s open, it also says when to leave for class, with a few minutes to pack up. It can’t promise reminders while the site is closed.',
        activity: {
          type: 'choice',
          question: 'You close Study Forge on Monday. An essay is due Wednesday. What happens?',
          options: [
            { text: 'Nothing until you open it again; then Today shows the essay', correct: true, why: 'A free website can’t reliably send reminders while it’s closed. Today shows everything due when you open it.' },
            { text: 'Study Forge texts you on Tuesday', correct: false, why: 'Study Forge doesn’t send texts or emails.' },
            { text: 'A notification always arrives the day before', correct: false, why: 'Background reminders aren’t offered, because they can’t be promised while the site is closed.' },
          ],
        },
        feedback: 'Right. For a reminder that must arrive, also put the deadline in a calendar app that alerts you.',
      },
      {
        id: 'own-sections',
        title: 'Your own sections',
        intro: 'Your list can be grouped by when things are due, or by sections you make up yourself, like Morning routine or Wellness. Group by switches between the two.',
        demo: { screen: screen('Planner', ['Group by', 'Morning routine', 'Wellness', 'No section']), highlight: 'Group by', caption: 'Group by swaps between due dates and your own sections.' },
        activity: {
          type: 'choice',
          question: 'You tick off a task that sits in your Morning routine section. What happens to it?',
          options: [
            { text: 'It stays in Morning routine, ticked and still easy to read', correct: true, why: 'Right. Ticking a box never moves a task or crosses it out, unless you ask for that in Settings.' },
            { text: 'It moves out to a finished list and leaves its section', correct: false, why: 'Only if you choose Steps aside in Settings. Normally it stays exactly where it was.' },
            { text: 'It is copied, so it is in two places at once', correct: false, why: 'Nothing is ever copied. A task is one record however many ways you look at it.' },
          ],
        },
        feedback: 'Sections are yours to name. Type a new one on any task, and it is offered on the next one. In the to-do list, + New list makes one straight away — College, Family, Work, whatever you keep track of. Open the list with the checklist button in the top bar. On a phone, it’s under ⋯ More in the top bar.',
        tip: 'Changing Group by never changes a task — it only changes how the same list is gathered.',
      },
      {
        id: 'measurable-goal',
        title: 'A goal you can measure',
        intro: 'Some tasks are not just done or not done. A task can carry a goal, like reading 15 pages, and you record what you actually did.',
        demo: { screen: screen('Planner', ['Read the chapter', '15 pages goal, 30 done']), highlight: 'Read the chapter', caption: 'The goal sits under the task in plain words.' },
        activity: {
          type: 'choice',
          question: 'Your goal is 15 pages and you read 30. How does Study Forge put it?',
          options: [
            { text: '15 pages goal, 30 done', correct: true, why: 'Reaching the goal is done, and going past it is a bonus. It is never counted against you.' },
            { text: '200% of your goal', correct: false, why: 'There are no percentages on your checklist. Plain words only.' },
            { text: 'You went 15 pages over your goal', correct: false, why: 'Nothing nags you about the difference. The goal is a baseline, not a limit.' },
          ],
        },
        feedback: 'Goals are optional. Leave them empty and a task is an ordinary tick box.',
      },
    ],
  },
  {
    id: 'organization',
    title: 'Organizing',
    description: 'Rename and move things, use Trash, and get deleted things back.',
    level: 'Everyday',
    icon: '/library',
    lessons: [
      {
        id: 'course-names',
        title: 'Courses that came in as codes',
        intro: 'Canvas and most school calendars send only a code, like BIO 101, so an imported course can arrive with that as its name. Open the course and choose Edit course to give it a real name.',
        activity: {
          type: 'choice',
          question: 'You rename "BIO 101" to "Intro to Biology", then get the latest from your calendar again next week. What happens to the name?',
          options: [
            { text: 'It stays "Intro to Biology"', correct: true, why: 'Right. The code is kept separately, and it is the code that an update matches on, so your name is never written over.' },
            { text: 'It goes back to "BIO 101"', correct: false, why: 'No. That was the old problem. Your name is kept from now on.' },
            { text: 'A second course called "BIO 101" appears', correct: false, why: 'No. The code matches the course you already have, so nothing is added twice.' },
          ],
        },
        feedback: 'The code is kept separately, and it is the code that later updates match on. So the name you give stays.',
        tip: 'Study Forge never guesses a course name from a code: the same code means different classes at different schools.',
      },
      {
        id: 'rename-move',
        title: 'Rename and move a file',
        intro: 'Any file or link can be renamed and moved to another course or topic. Undo appears straight after.',
        activity: { type: 'rename' },
        feedback: 'Renaming and moving never change the file itself, and Undo puts things back if you change your mind.',
      },
      {
        id: 'trash',
        title: 'Using Trash and restoring',
        intro: 'Deleting something moves it to Trash. Nothing is gone until you permanently delete it, or until the time you chose runs out.',
        activity: { type: 'trash' },
        feedback: 'Restore put it back where it was. Permanently delete always asks first, because it can’t be undone.',
      },
      {
        id: 'trash-keeps',
        title: 'How long Trash keeps things',
        intro: 'In Settings, Trash can empty itself after 7, 14, 30, 60 or 90 days — or never. The time starts when you put something in, and restoring it stops the clock.',
        activity: {
          type: 'choice',
          question: 'You have had Study Forge for months, and this setting has just appeared. What happens to what is already in your Trash?',
          options: [
            { text: 'Nothing. It stays until you delete it, or until you choose a time yourself', correct: true, why: 'Right. Your Trash was filled when nothing went until you said so, and an update is not permission to start deleting it.' },
            { text: 'Anything older than 30 days is deleted the next time you open Study Forge', correct: false, why: 'No. 30 days is only the starting point for a brand-new account. Nothing is chosen for you.' },
            { text: 'It is emptied, because the setting is on by default', correct: false, why: 'No. Nothing in your Trash is ever deleted because of an update.' },
          ],
        },
        feedback: 'And if you pick a shorter time that would delete something straight away, Study Forge names what would go and asks first.',
        tip: 'Anything past its date goes the next time you open Study Forge, not while it’s closed.',
      },
    ],
  },
  {
    id: 'account',
    title: 'Account, sync and privacy',
    description: 'Accounts across devices, backups, notifications, appearance and privacy.',
    level: 'Going further',
    icon: '/progress',
    lessons: [
      {
        id: 'sync-status',
        title: 'Reading the sync badge',
        intro: 'When you’re signed in, a badge by your picture shows whether your work is saved online.',
        activity: {
          type: 'choice',
          question: 'The badge says “Offline”. What should you do?',
          options: [
            { text: 'Keep working; it saves online by itself when you’re back online', correct: true, why: 'Changes wait on the device and sync as soon as there’s a connection.' },
            { text: 'Stop, or your work will be lost', correct: false, why: 'Work is kept on the device while offline, and syncs later.' },
            { text: 'Sign out and back in', correct: false, why: 'Not needed. It retries by itself.' },
          ],
        },
        feedback: 'Right. The badge says Synced when everything is saved online, and Sync failed if something went wrong and is being retried. Tap your picture to read the same thing in words, such as “Offline, waiting to sync”.',
      },
      {
        id: 'devices-offline',
        title: 'Other devices and offline',
        intro: 'Sign in with the same account on each device. Without internet, Study Forge still opens and works.',
        activity: {
          type: 'choice',
          question: 'You edit the same note on your laptop and your phone before they sync. What happens?',
          options: [
            { text: 'Both versions are kept, so nothing you wrote is lost', correct: true, why: 'When two devices change the same note, Study Forge keeps both versions.' },
            { text: 'The laptop’s version always wins', correct: false, why: 'Neither device simply wins for notes; both versions are kept.' },
            { text: 'The note is deleted', correct: false, why: 'Nothing is deleted. Both versions are kept.' },
          ],
        },
        feedback: 'Right. File contents travel through your own Google Drive if you turn that on in Settings. If one device looks older than another, tap ? Help → Check for updates on it.',
        tip: 'Before you go offline, open Settings → Install and offline and make a study pack with your saved notes, cards, and files. Check that it says Ready offline on the device you’ll take.',
      },
    ],
  },
];

/** A question with one right answer; the right answer's place varies so it can't be guessed by position. */
const ask = (question: string, right: [string, string], ...wrong: [string, string][]): Activity => {
  const options = wrong.map(([text, why]) => ({ text, correct: false, why }));
  options.splice(question.length % (wrong.length + 1), 0, { text: right[0], correct: true, why: right[1] });
  return { type: 'choice', question, options };
};
const find = (page: string, buttons: string[], target: string, prompt: string, hint: string): Activity => ({ type: 'find', screen: screen(page, buttons), target, prompt, hint });

// Honest limits for the first lessons, shown when each is finished.
const TIPS: Record<string, string> = {
  today: 'Due today is the actual deadline. Work today only changes your plan. Events stay listed until marked done, even after their scheduled time.',
  'create-course': 'Archive and Move to Trash are at the bottom of a class or course page (in Simple Mode, under More options there). Archiving keeps your work; items in Trash can be restored while they’re still there.',
  flashcards: 'Write your own cards or preview cards from a source. A line like “Estuary: A coastal area…”, or a list of “Term: definition” lines, uses each term as the question and keeps your exact definition.',
  'notes-lists': 'Notes are plain text with simple marks, not a word processor, and nothing in a note can run as code.',
  'record-lecture': 'Ask permission before recording where your class requires it. Audio is saved every 5 seconds, so a crash loses only a few seconds.',
  transcripts: 'In Transcript tools, export Text, Word, Markdown, or PDF. Captions require timestamps. If you already have the text, paste it in Transcript setup; it won’t have clickable timestamps.',
  calendar: 'The incoming Google Calendar connection is read-only. After saving, choose Sync to another calendar, select Google Calendar, and confirm to add a one-time copy. Incoming assignment codes match existing folders, not new ones.',
  trash: 'Courses, topics and files you delete stay where they were but hidden, so restoring is instant. The Trash page itself says how long things are kept, with one tap to change it.',
  'sync-status': 'Signing in, syncing and Google Drive need the internet; everything else works offline after your first visit.',
};
for (const module of MODULES) for (const lesson of module.lessons) if (TIPS[lesson.id]) lesson.tip = TIPS[lesson.id];

const MORE: Record<string, Lesson[]> = {
  'getting-started': [
    {
      id: 'accounts',
      title: 'Do you need an account?',
      intro: 'Accounts are optional. Signing in with email, Google, Microsoft or Yahoo turns on sync between your devices.',
      activity: ask('You use Study Forge without signing in. Where is your work kept?',
        ['Only on this device, so make backups', 'Without an account nothing goes online. A backup file in Settings protects you if the device is lost.'],
        ['Online, in your school account', 'Nothing goes online unless you sign in.'],
        ['Nowhere: it disappears when you close the tab', 'It stays on the device between visits. It just isn’t copied anywhere else.']),
      feedback: 'Right. Sign in when you want your work on more than one device.',
      tip: 'Some school accounts block sign-in with Google or Microsoft. You can still use Study Forge without signing in.',
    },
    {
      id: 'smart-add',
      title: 'The + button',
      intro: 'The + at the top adds anything from anywhere: a file, link, note, flashcards, questions, a recording, a topic or a course.',
      activity: find('Notes', ['New note'], '+', 'You’re reading notes and want to save a web link for this course. Tap the quickest way to add it.', 'It’s at the top, and it adds anything.'),
      feedback: 'Right. The + suggests the course and topic you’re looking at, and you can change them before saving.',
    },
    {
      id: 'templates',
      title: 'Course templates',
      intro: 'A template starts a course with topics and grade categories already in place: Lecture, Lab, Writing, Math or Independent study, or your own.',
      activity: ask('What does a template add to a new course?',
        ['Topic names and grade category names', 'That’s all. You set the weights from your own syllabus.'],
        ['Deadlines from your professor', 'Templates never invent deadlines or requirements.'],
        ['Files and notes from an old course', 'Templates never copy files, notes or grades.']),
      feedback: 'Right. Save any course as your own template from Edit course, and reuse it next term.',
      tip: 'Applying a template only adds what’s missing, so using it twice never makes duplicates.',
    },
    {
      id: 'new-semester',
      title: 'Starting a new semester',
      intro: 'Open Settings → School and choose Start a new semester, or the equivalent for your term format, to review the term that’s ending and prepare the next one.',
      activity: ask('You press Start a new semester. When does anything actually change?',
        ['Only after you review the full list and press Make these changes', 'Every step just collects your choices. Nothing happens until you confirm.'],
        ['As soon as you open it', 'Opening it changes nothing.'],
        ['After each step', 'The steps only gather choices. You confirm everything at the end.']),
      feedback: 'Right. Finished courses are archived, never deleted, and official deadlines are never moved.',
    },
    {
      id: 'what-this-is',
      title: 'Saying what a course is',
      intro: 'Edit course asks What this is: a class you are taking, software you are learning, a skill for work, an exam, something you are learning on your own, or a certification.',
      activity: ask('What does answering it change?',
        ['The word Study Forge uses for the parts of the course', 'A class gets Chapters, software gets Lessons, an exam gets Sections — so you are not correcting the same word every time.'],
        ['How much you have to do to master something', 'No. Mastery is the same standard whatever kind of course it is, so you always know what it takes.'],
        ['Which courses Today suggests first', 'No. Today goes by your deadlines and where you left off, not by the kind of course.']),
      feedback: 'Not saying is a real answer, and the default. A course that never says keeps the neutral word, Lesson.',
      tip: 'Nothing is guessed from a course’s name, and changing this later only changes a suggested word — never anything you have written.',
    },
  ],
  'study-tools': [
    {
      id: 'equations',
      title: 'Writing equations',
      intro: 'Notes can draw real equations: fractions, roots, integrals, matrices, chemistry and more.',
      activity: find('Notes', ['Bold', 'Heading', 'Bullets', 'Equation', 'Calculator', 'Preview'], 'Equation', 'You need to write a fraction in your note. Tap the button that adds one.', 'It’s the button named after maths writing.'),
      feedback: 'Right. Equation opens over 50 kinds. The highlighted blank is ready to type over, and Preview shows it drawn.',
    },
    {
      id: 'guided-lessons',
      title: 'Guided lessons in Study',
      intro: 'Study teaches one idea at a time: an explanation, an example, then one question. A lesson can turn questions you missed into flashcards.',
      activity: ask('When does a checkpoint count as mastered?',
        ['After you answer, apply it and explain it in your own words', 'Mastery needs evidence. Opening or clicking through never counts.'],
        ['As soon as you read it', 'Reading isn’t evidence. You have to answer, apply and explain.'],
        ['After one right answer', 'One answer isn’t enough. It takes several answers, an application and an explanation.']),
      feedback: 'Open Study and choose Create lesson from my materials to build a lesson from your notes or flashcards.',
      tip: 'On a course you can say what it is — a class, software, an exam — and Study Forge will suggest calling its lessons chapters, lessons or sections to match. Saying nothing is fine; nothing changes.',
    },
    {
      id: 'review-or-restart',
      title: 'Reviewing is not starting over',
      intro: 'A mastered checkpoint offers both. Review runs its questions again; Start over gives you a fresh attempt at the whole thing.',
      activity: ask('You mastered a checkpoint in September and want a refresher before an exam. What happens to that September if you press Review?',
        ['Nothing. Reviewing never changes what you mastered', 'Right. A review records only that it happened, even if you get everything wrong.'],
        ['It is cleared, because you are studying it again', 'No. That would make a refresher cost you the thing you were refreshing.'],
        ['It is replaced by today, if today goes better', 'No. Your mastery and its date stay exactly as they were.']),
      feedback: 'And if you do press Start over, what you did before is still kept — the lesson shows it, with the date.',
      tip: 'Once everything in a lesson is mastered, Today suggests the checkpoint you have not looked at for longest, to review.',
    },
    {
      id: 'picking-it-up',
      title: 'Picking up where you stopped',
      intro: 'Stop in the middle of a checkpoint and Study Forge keeps the exact place — the question, the step, even a half-written explanation.',
      activity: ask('How do you find out where you left off?',
        ['The lesson says so under the checkpoint', 'Right: "Paused at question 2 of 6 · 4 days ago", without opening anything.'],
        ['Open it and see', 'You can, but you should not have to. The lesson tells you before you open it.'],
        ['You cannot — you start that checkpoint again', 'No. Nothing you did is lost by stopping.']),
      feedback: 'Today says it too, on the Study next card, so the thing you were in the middle of is easy to start again.',
      tip: 'This holds when you leave by accident. Switch apps, take a call or let the screen lock part-way through typing an answer, and the answer is saved as you had it.',
    },
    {
      id: 'exam-hall',
      title: 'Mock exams and Cram Mode',
      intro: 'Exam Hall times a mock exam made from your practice questions. Cram Mode helps when time is short.',
      activity: ask('You score 85% on a mock exam. What does that tell you?',
        ['How you did on your own questions today, not your real grade', 'Mock exams show what you attempted and got right. They can’t predict a real grade.'],
        ['You’ll get 85% on the real exam', 'It can’t predict your grade: the real exam has different questions.'],
        ['You’ve mastered the course', 'One mock exam isn’t mastery.']),
      feedback: 'Right. Unanswered questions count as wrong, and written answers are checked by you. Your result shows the score first, then what to practice next.',
      tip: 'The calculator closes itself during a timed mock exam.',
    },
  ],
};

const FILES: Module = {
  id: 'files',
  title: 'Files, links and textbooks',
  description: 'Add files, read them inside, save links, and keep your place in textbooks.',
  level: 'Everyday',
  icon: '/library',
  lessons: [
    {
      id: 'add-files',
      title: 'Adding files',
      intro: 'Add slides, readings, spreadsheets, pictures, audio and video, and open most of them right inside Study Forge.',
      demo: { screen: screen('Library', ['Add files', 'From Google Drive', 'Save a link instead']), highlight: 'Add files', caption: 'Add files is on the Library and on each course. On a computer you can also drag files straight in.' },
      activity: find('Library', ['Save a link instead', 'From Google Drive', 'Add files'], 'From Google Drive', 'Your reading is in your Google Drive. Tap the way to bring it in.', 'It’s named after where the file is.'),
      feedback: 'Right. A file only says Saved once every byte is on this device and checked, and Download always gives you the original.',
      tip: 'Without Google Drive sync, files live only on this device, so make backups.',
    },
    {
      id: 'share-from-iphone',
      title: 'Importing a shared file on iPhone',
      intro: 'On iPhone and iPad, the Study Forge web app can’t receive a file directly from another app’s Share menu. Save it to Files first, then open Study Forge and choose where it belongs.',
      demo: { screen: screen('iPhone Share menu', ['Copy', 'Save to Files', 'Print']), highlight: 'Save to Files', caption: 'First save a copy in Files. Then open Study Forge → Settings → Install and offline → Import from Files, choose your class or Library, and pick the saved file.' },
      activity: ask('You have a Word document in Mail and want it in your Biology folder. What do you do first?',
        ['Use Share → Save to Files', 'This puts a copy where the Study Forge web app can pick it up.'],
        ['Look for Study Forge in the iPhone Share menu', 'The web app can’t receive files directly from that menu. Save the file to Files first.'],
        ['Paste the attachment into Planner', 'The Planner is for dates and tasks. Save to Files first, then import to Biology.']),
      feedback: 'Right. Save the file first, then import it into the class folder or Library. The original stays where you saved it.',
      tip: 'Use Upload Syllabus if you want Study Forge to look for deadlines. A regular file import just saves a copy.',
    },
    {
      id: 'file-types',
      title: 'What opens inside',
      intro: 'PDFs, Word, Excel, PowerPoint, EPUB, text, code, pictures, audio and video open inside Study Forge.',
      activity: ask('You add an old .doc file from 2003. What happens?',
        ['It’s kept safely and can be downloaded, but doesn’t open inside', 'Older .doc, .xls and .ppt files are kept, and the page explains how to convert them.'],
        ['It’s refused', 'Nothing is refused. It’s kept and downloadable.'],
        ['It opens as an editor', 'Office files open as reading views, and old .doc files don’t open inside at all.']),
      feedback: 'Right. Word, Excel and PowerPoint open as reading views, and nothing in a file is ever run.',
      tip: 'PowerPoint shows words, pictures and speaker notes rather than the exact slide design.',
    },
    {
      id: 'pdf-textbooks',
      title: 'Reading a PDF textbook',
      intro: 'PDFs have Contents, Go to page and bookmarks, and reopen on the page you stopped at.',
      activity: find('Chapter 4.pdf', ['Contents', 'Go to page', 'Bookmark page', 'Note this page', 'Notes beside it'], 'Bookmark page', 'You want to come back to page 112 later. Tap the button that keeps your place.', 'You’re marking a page to return to.'),
      feedback: 'Right. Name the bookmark if you like. Note this page writes a note tied to that page, with a jump back.',
      tip: 'Contents only appear when the PDF includes a table of contents. Scanned books often don’t, so use bookmarks there.',
    },
    {
      id: 'links',
      title: 'Saving links',
      intro: 'Save any web address, such as articles, Canvas, YouTube or Google Docs, next to the course it belongs to.',
      activity: ask('You save a link to a Google Doc. What does Study Forge keep?',
        ['A shortcut that opens the Doc in Google', 'A saved link is just a shortcut. To keep a copy, download it from Google and add the file.'],
        ['A full copy of the Doc', 'Links aren’t copied. Download the Doc if you want a copy.'],
        ['Your Google password', 'Never. You log in to Google yourself, as usual.']),
      feedback: 'Right. Deleting a link never deletes the page it points to.',
    },
    {
      id: 'online-textbooks',
      title: 'Online textbooks like Cengage',
      intro: 'Links to Cengage, Connect, MyLab, WebAssign, VitalSource and similar sites become Online textbooks.',
      activity: ask('Can Study Forge show your Cengage book’s pages?',
        ['No: the book opens on Cengage with your account, and Study Forge keeps your place in your own words', 'Paid sites need your own login, so the book always opens there. Type where you are, like “Chapter 4, page 112”.'],
        ['Yes, it copies the book', 'It never copies paid books or gets around logins.'],
        ['Only if you give it your password', 'Study Forge never asks for or sees your login.']),
      feedback: 'Right. Save spots like “Homework 5” with a direct address, and link the book to assignments.',
      tip: 'If a site isn’t recognised, set the link’s Kind to Online textbook on its page.',
    },
    {
      id: 'shelves',
      title: 'Your personal library',
      intro: 'Shelves keep things worth keeping beyond one course, such as research, career information and writing guides.',
      activity: find('Library', ['Everything', 'Personal library', 'Add files'], 'Personal library', 'Tap the tab that shows your shelves.', 'It’s your own library, apart from your courses.'),
      feedback: 'Right. Tick files, type a shelf name and press Put on shelf. Shelving never copies or moves a file.',
    },
    {
      id: 'search',
      title: 'Finding anything',
      intro: 'Search looks through notes, files, links, flashcards, practice, planner and lessons at once.',
      activity: ask('You search “mitosis”. Where can it find the word?',
        ['Inside PDFs, Office files, scanned pages, pictures and transcripts too', 'Search reads the words inside them, on your device.'],
        ['Only in file names', 'It reads inside files as well, not only names.'],
        ['Only in notes', 'It searches everything you’ve saved.']),
      feedback: 'Right. Press / on most pages to search, and look for “Did you mean” if a word is misspelled. Every word has to match, and a PDF result opens on the right page.',
      tip: 'Files over 300 MB aren’t searched inside. Searching happens on your device, so nothing is sent anywhere.',
    },
  ],
};

const PLANNING_MORE: Lesson[] = [
  {
    id: 'priorities',
    title: 'Ordering your work',
    intro: 'The Planner can sort by due date, points, grade impact, quickest first, importance, or your own mix.',
    activity: ask('A 10-point quiz is in a category worth 40% of your grade. A 50-point homework is in a 10% category. Which matters more to your grade?',
      ['The quiz', 'Grade impact depends on the category weight, not just the points. The quiz is a bigger share of your grade.'],
      ['The homework', 'More points, but its category counts for far less of your grade.'],
      ['They’re the same', 'Points and grade impact are different things.']),
    feedback: 'Right. Greatest grade impact sorts this way for you, and Pin keeps anything at the top.',
    tip: 'Missing points or estimates are never made up; items without them say so.',
  },
  {
    id: 'grades',
    title: 'Tracking grades',
    intro: 'Each course has Grades: add categories and weights, enter scores, and try a what-if. One mark is enough to see how you’re doing so far.',
    activity: ask('An assignment hasn’t been graded yet. How does it affect your grade in Study Forge?',
      ['It doesn’t count until it has a score', 'Work not yet graded never counts as a zero.'],
      ['It counts as zero', 'Never. Ungraded work is left out until you enter a score.'],
      ['It counts as full marks', 'It isn’t counted at all until you enter a score.']),
    feedback: 'Right. “If everything left scores…” shows a what-if without changing your real grades.',
  },
];

const RECORDING_MORE: Lesson[] = [
  {
    id: 'moment-notes',
    title: 'Notes tied to the moment',
    intro: 'While recording, notes can be tied to the exact moment in the lecture.',
    activity: find('Record', ['Stop', 'Note this moment', 'Pause'], 'Note this moment', 'The professor says “this will be on the exam”. Tap the button that marks this moment.', 'You want to remember this exact moment.'),
    feedback: 'Right. Later, tapping that note plays the lecture from that moment. Notes can be downloaded or printed.',
  },
];

const ACCOUNT_MORE: Lesson[] = [
  {
    id: 'drive-sync',
    title: 'Files across devices',
    intro: 'Notes and course details sync when you sign in. Files themselves travel through your own Google Drive, if you turn it on.',
    activity: ask('You turn on Sync files with my Google Drive. What can Study Forge see in your Drive?',
      ['Only the files it put there', 'It uses a permission limited to its own Study Forge folder.'],
      ['All your Drive files', 'No. It only sees the files it puts in its own folder.'],
      ['Nothing; it uses its own storage', 'Files go to your own Drive space, in a Study Forge folder.']),
    feedback: 'Right. A file counts as synced only after Drive confirms it arrived intact.',
  },
  {
    id: 'backups',
    title: 'Making a backup',
    intro: 'A backup saves everything, including your original files, to one .zip you keep.',
    activity: find('Settings', ['Appearance', 'Create backup', 'Restore from backup', 'Device permissions'], 'Create backup', 'You’re about to get a new laptop. Tap the button that saves everything to a file.', 'You’re making a backup.'),
    feedback: 'Right. Restore from backup on the new laptop only adds what’s missing, so nothing is overwritten.',
    tip: 'Appearance settings like light or dark aren’t in backups.',
  },
  {
    id: 'notifications',
    title: 'Notifications and permissions',
    intro: 'Your browser decides about the microphone, camera and notifications. Settings shows what it allows.',
    activity: ask('Notifications won’t turn on in Safari on your iPhone. What’s needed first?',
      ['Add Study Forge to your Home Screen and open it from there', 'On iPhone and iPad, notifications only work from the Home Screen.'],
      ['A paid account', 'Nothing is paid. It’s how Apple handles website notifications.'],
      ['Turning off Wi-Fi', 'That won’t help. Add it to the Home Screen.']),
    feedback: 'Right. In Safari, open Share → Add to Home Screen, then open Study Forge from its icon. Settings → Install and offline has the installation steps and offline study packs.',
  },
  {
    id: 'appearance',
    title: 'Make the workspace yours',
    intro: 'Switch Light and Dark at the top (on a phone, it’s under ⋯ More). Open Settings → Appearance to choose an accent, background, contrast, and reading font, line spacing, and width. Links there adds or removes underlines.',
    activity: find('Today', ['Start studying'], 'Light / dark', 'It’s late and the screen is too bright. Tap the quickest way to switch to dark.', 'It’s the sun or moon at the top. On a phone, it’s under ⋯ More, next to your picture or Log in.'),
    feedback: 'Right. Match Device and Sunrise/Sunset are also available. Quick looks include dark Navy & violet and Red & pine, light Paper & amber, and Classic teal that follows your device. Adjust the mode, accent, or background separately afterward.',
  },
  {
    id: 'privacy',
    title: 'Your privacy',
    intro: 'The Terms of Use and Privacy Policy are linked in Settings. You agreed to both before starting.',
    activity: ask('What does Study Forge use your information for?',
      ['Only to run Study Forge: no ads, tracking cookies or analytics, and it’s never sold', 'That’s what the Privacy Policy promises.'],
      ['Showing you ads', 'There are no ads.'],
      ['Selling it to schools', 'Your information is never sold.']),
    feedback: 'Right. In Settings → Account, under Remove or delete, Delete my online copy removes what’s saved online, and Delete my account removes the account itself too.',
  },
  {
    id: 'undo',
    title: 'Undo',
    intro: 'After renaming, moving or deleting something, Undo appears at the bottom of the screen.',
    activity: ask('You moved a file to the wrong course an hour ago and then closed Study Forge. Can Undo fix it now?',
      ['No: Undo lasts for your current visit, so move it back yourself', 'Undo is for straight after a change. Later, just move it back, or restore it from Trash if you deleted it.'],
      ['Yes, Undo works forever', 'Undo only lasts for your current visit.'],
      ['Only if you’re signed in', 'Signing in doesn’t change how long Undo lasts.']),
    feedback: 'Right. If something changed since, Undo explains why it can’t and changes nothing.',
  },
];

// Keep these groups tied to the real screens, and keep practice away from actual accounts and files.
const RELEASE_GUIDES: Record<'files' | 'recording' | 'planning' | 'account', Lesson[]> = {
  files: [
    {
      id: 'combine-study-materials',
      title: 'Make study material from one source or several',
      intro: 'Open Create from study materials in Review, or pick files in Library. Combine up to ten readable files, notes, transcripts, card decks, practice sets, or pasted excerpts. Pasted text counts as one source. Preview your output before saving.',
      demo: { screen: screen('Review', ['Create from study materials', 'Open Matching']), highlight: 'Create from study materials', caption: 'Search within Choose sources. Use Add other outputs to preview notes, summaries, flashcards, or quizzes from one selection.' },
      activity: ask('Can you combine an Excel table, class notes, and a WAV recording?',
        ['Yes, when the recording has a saved transcript and the other sources are readable', 'The recording contributes its saved transcript, not untranscribed audio.'],
        ['Yes, Study Forge quietly skips anything it cannot read', 'No. If a picked source is unreadable, Study Forge tells you before making the preview.'],
        ['No, it only takes one PDF', 'Compatible sources can be combined, or used one at a time.']),
      feedback: 'Right. Pick what to make, use Preview from selected sources, then review before saving. Originals stay unchanged.',
      tip: 'A scan or image needs text recognized in Search first. Links alone do not supply text; paste an excerpt if needed.',
    },
    {
      id: 'combine-saved-study-sets',
      title: 'Study several saved sets together',
      intro: 'Use Combine flashcard decks in Flashcards, Combine practice sets in Practice, or Combine notes in Notes. Name the new copy and select at least two originals of the same kind.',
      activity: ask('You made two flashcard decks and now want to review both together. What should you choose?',
        ['Combine flashcard decks', 'It copies all cards into a new deck. The originals keep their cards and review progress.'],
        ['Create from study materials', 'That makes a new preview from excerpts. Combining keeps the original study items.'],
        ['Delete one deck and start again', 'You do not need to delete or rewrite anything.']),
      feedback: 'Right. The combined copy has fresh review progress. Combined notes include links back to the original notes.',
    },
    {
      id: 'reader-passages',
      title: 'Find and explain a passage in the Study Reader',
      intro: 'In a saved readable file, note, or recording transcript, open Study Reader → Open passage tools. Search for a few exact words or use the readable text drawer to find a selection.',
      activity: find('Study Reader', ['Open original passage', 'Explain this passage', 'Find passage'], 'Open original passage',
        'You want to verify where this quote came from. What opens the source?', 'Look for the button that takes you back to the original.'),
      feedback: 'Right. Use the highlighted excerpt to double-check it. A PDF link can jump to its physical page; a transcript link can jump to the saved passage start when the time is verified.',
      tip: 'Plain-language explanations use a supported browser model on your device. Otherwise the reader shows the excerpt and its context. It does not guess printed page numbers, slide numbers, or cell addresses.',
    },
    {
      id: 'podcast-source-questions',
      title: 'Ask a question while listening to a study podcast',
      intro: 'Make podcast audio from saved material. Pause to ask about a source by typing or talking. The host quizzes you when audio ends; answer aloud or typed. Quiz me works without audio.',
      activity: ask('You want to check a claim that is not answered by your lecture or reading. What can you do?',
        ['Open Google from the search box using your own search terms', 'Only the query you type is sent to Google; your saved files and notes are not sent.'],
        ['Assume the podcast checked the whole web for you', 'The player answers from its saved sources and does not summarize Google results.'],
        ['Open the downloaded WAV and use its question button', 'The WAV is audio only. The interactive controls live in Study Forge.']),
      feedback: 'Right. Study Forge links back to supporting passages where available. Google can help you check outside sources in a separate tab.',
      tip: 'Missed questions return once. Voice needs a supporting browser, which may send your voice to its maker. Mixed-source podcasts use one excerpt per source.',
    },
  ],
  recording: [
    {
      id: 'lecture-notes-after',
      title: 'Fill in lecture notes after recording',
      intro: 'Mark the moment you want while recording. You can fill it in later without needing to pause the lecture. Afterward, open a saved transcript and choose Draft notes from transcript.',
      activity: ask('You took some notes, but the lecture moved too quickly. Which choice keeps your own notes and fills missing details?',
        ['Build on my notes', 'Choose the note you already wrote. Study Forge makes a draft you can review without overwriting your original.'],
        ['Delete the original note and start over', 'There is no need to delete it. You can build on the existing note.'],
        ['Pause the recording next time you hear a new point', 'You can mark a moment while the recording keeps going.']),
      feedback: 'Right. If you didn’t take any notes, you can draft full lecture notes instead. Check important words and times against the original recording.',
    },
  ],
  planning: [
    {
      id: 'import-assignment-syllabus',
      title: 'Import an assignment or upload a syllabus',
      intro: 'Use Import assignment for one assignment. From a course, Add assignment already selects the course. Save it to attach instructions or a rubric and add steps. Upload Syllabus saves the original and prefills the details it finds.',
      activity: find('Planner', ['Add item', 'Import assignment', 'Upload Syllabus'], 'Upload Syllabus',
        'You have your course syllabus and want its class deadlines. Which action keeps it with the class?', 'Use the action named for the syllabus, not the single assignment.'),
      feedback: 'Right. Check the prefilled deadlines, grading weights, and instructor details before saving. You can add missing details by hand.',
      tip: 'Saved instructor contacts are on the course page. Copy an email or start a draft; Study Forge does not send it.',
    },
    {
      id: 'link-assignment-research-source',
      title: 'Link a research source to an assignment',
      intro: 'Open a saved assignment in Planner. In Research sources, choose Add research source. Enter the original link and citation details. You can add a note about what the source supports.',
      activity: find('Assignment', ['Add research source', 'Check my writing', 'Add directions'], 'Add research source',
        'You found an article that supports a claim in your paper. Where do you link it?', 'Use Research sources on the saved assignment.'),
      feedback: 'Right. Choose a citation list and use Save and link to assignment. Open source takes you back to the original; the citation does not verify the claim for you.',
    },
    {
      id: 'open-and-print-my-schedule',
      title: 'Open and print My Schedule',
      intro: 'Open Calendar → My Schedule to view or print class meetings. You can also add classes, manage online meeting links, or use Set timetable dates to choose when your school timetable applies.',
      activity: find('Calendar', ['My Schedule', 'Add to calendar', 'Study plan'], 'My Schedule',
        'You want a hard copy of your existing class timetable. What do you open first?', 'Open the saved timetable, then choose Print schedule.'),
      feedback: 'Right. Print it or save a PDF from your browser’s print dialog. If you edited a school timetable, wait for “Schedule saved” first. If a replacement schedule can’t be read, the previous review stays available while you try another file or paste the text.',
      tip: 'Check the imported weekdays and semester. New course pages already have contact and grade fields. Archive a whole college semester from Courses.',
    },
    {
      id: 'writing-helper',
      title: 'Check your writing',
      intro: 'Open a note and choose Check my writing, or choose it in Planner and paste your text. Look over punctuation, grammar, flow, and repeated wording, then select Show in pasted draft to jump to the relevant text.',
      activity: ask('Check my writing asks about the source for a number. What should you do?',
        ['Check the source and decide if the citation should be clearer', 'The helper highlights wording and asks a question; you decide whether to revise.'],
        ['Let the helper insert a citation for you', 'It doesn’t open sources or insert citations.'],
        ['Use its score to prove you wrote the draft', 'It does not assign a score or judge who wrote the text.']),
      feedback: 'Right. Review the wording in context. For a possible repeat, compare the earlier and later passages. Keep deliberate emphasis and new evidence. The helper selects text in your paste, never in the original document.',
    },
    {
      id: 'temporary-rubric-draft-review',
      title: 'Check a pasted draft against a saved rubric',
      intro: 'Save an instructor’s rubric under a Planner assignment. Open Check my writing from that rubric, or from Planner. Choose the saved rubric, then paste the text you want to check.',
      activity: ask('The checker found a required phrase. Does that mean the criterion is satisfied?',
        ['No. Read the actual excerpt and check its meaning and context.', 'An exact phrase is a useful lead, but the tool cannot judge whether the surrounding argument is good.'],
        ['Yes. It will award full points.', 'Study Forge does not score the instructor’s assessment. Any point range is based on the numbers you enter yourself.'],
        ['Yes, and it updates the Google Doc.', 'It never reads or edits your original document.']),
      feedback: 'Right. Check the “Next” suggestion alongside each rubric line. Pasted text and the review stay in this tab and aren’t saved.',
      tip: 'Images, slide layouts, citations, and nuanced claims still need your review in the original file.',
    },
  ],
  account: [
    {
      id: 'account-entrance',
      title: 'Sign in or keep using this device',
      intro: 'Open Log In / Sign Up (it says Log in on a phone or tablet) and choose an available provider or email. Back to Study Forge exits sign-in or setup without accepting the terms.',
      activity: find('Study Forge sign-in', ['Log In', 'Sign Up', 'Continue with Google', 'Forgot your password?'], 'Sign Up',
        'You want a new account with an email address. Which tab do you open?', 'You are making a new account, not returning to an old one.'),
      feedback: 'Right. Use Log In or Forgot your password? if you already have an account. When signed in, Settings → Account shows your sign-in email and lets you request a reset link, not reveal your old password.',
      tip: 'Elementary and Middle school workspaces are device-only and do not offer sign-in.',
    },
    {
      id: 'backup-sign-in',
      title: 'Add a backup way to sign in',
      intro: 'Settings → Account → Ways to sign in lists every way into your account: Google, Microsoft, Yahoo, or an email and password. Each one opens the same account and the same synced work.',
      activity: ask('You sign in with Google. If Google ever stops working for you, how do you still get in?',
        ['Add a password (or Microsoft or Yahoo) under Ways to sign in now, while you can', 'Any way listed there opens this same account.'],
        ['Make a second account with my email', 'A second account would be empty and separate from your work.'],
        ['Use my Google password on Study Forge', 'A Study Forge password is its own, never your Google one.']),
      feedback: 'Right. Add one more way while you’re signed in. A way can be removed later, but never the last one, so you can’t lock yourself out.',
      tip: 'Signed in with one way and an old account already uses another? Sign in the old way once and Study Forge connects the new way for you.',
    },
    {
      id: 'classroom-connection',
      title: 'Find and connect Google Classroom',
      intro: 'Settings → Account → School connections keeps Google Classroom and Google Calendar available, even after you dismiss a prompt. They are separate, optional connections.',
      activity: ask('You dismissed the Classroom prompt. Where can you connect later?',
        ['Settings → Account → School connections', 'Both Google setup links stay available even when an offer is dismissed.'],
        ['My Schedule', 'My Schedule holds your timetable and its print view.'],
        ['Study plan', 'The study plan uses your classes and deadlines. It does not connect any school accounts.']),
      feedback: 'Right. Classroom access is read-only. You can review what to import, and school-managed accounts may need their administrator’s approval.',
      tip: 'Elementary and Middle school workspaces stay on this device and do not show the Classroom connection.',
    },
    {
      id: 'layout-and-start-page',
      title: 'Align headings and buttons, and choose your start page',
      intro: 'In Settings → Appearance, Heading alignment and Button alignment each offer Left, Center, and Right. Today’s clock also follows Heading alignment and Text size.',
      activity: find('Appearance', ['Heading alignment', 'Button alignment', 'Start page', 'Today quick actions'], 'Button alignment',
        'You want centered action buttons but left-aligned headings. Which setting moves the buttons?', 'The headings and the action buttons have independent controls.'),
      feedback: 'Right. You can mix the two. Choosing a start page changes bare launches, not saved links or bookmarks. Hiding Today shortcuts never hides their tools.',
    },
  ],
};

for (const [id, lessons] of Object.entries(MORE)) MODULES.find((module) => module.id === id)!.lessons.push(...lessons);
MODULES.find((module) => module.id === 'planning')!.lessons.push(...PLANNING_MORE);
MODULES.find((module) => module.id === 'recording')!.lessons.push(...RECORDING_MORE);
MODULES.find((module) => module.id === 'account')!.lessons.push(...ACCOUNT_MORE);
MODULES.splice(1, 0, FILES);
for (const [id, lessons] of Object.entries(RELEASE_GUIDES)) MODULES.find((module) => module.id === id)!.lessons.push(...lessons);

export const ALL_LESSONS = MODULES.flatMap((module) => module.lessons.map((lesson) => ({ ...lesson, moduleId: module.id })));
export const lessonById = (id: string) => ALL_LESSONS.find((lesson) => lesson.id === id) ?? null;
