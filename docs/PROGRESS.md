# Progress

## Milestone 1: "Save it, close it, find it"

**The goal:** a student can save a file, close the browser, come back, and open that same file.

### What works
- Courses and topics: create and delete them. Deleting either one keeps its files.
- Saving files: choose or drag several at once, with real progress and a Cancel button.
- Duplicates: the same file is recognized by its contents, even under a new name. The student can open the existing copy, move it here, or cancel.
- Library: every file in one place, with search by name.
- Opening files: PDFs with page turning and zoom, images, audio, video, and plain text. Anything else offers a download.
- Moving a file to another course or topic.
- Deleting a file: always asks first.
- Settings: shows how much space is used and asks the browser to keep files.
- A phone layout, and one screen can fail without taking down the rest of the app.

### How it was tested
`tests/app.test.cjs` drives a real Chromium browser, including fully closing and reopening it with the same profile. It checks that a downloaded file is byte-for-byte identical to the original, that audio and video actually advance when played, and that a cancelled 300 MB save leaves nothing behind.

### Not tested yet
- Safari, iPhone, Firefox, and real phones. Only Chromium was used, with phone-sized windows.
- MP4 and MOV playback. The test browser can't play those formats, so only a WebM video and a deliberately broken MP4 were tried.
- Files larger than 300 MB. The 10 GB goal is unproven.
- Real course files, such as a long scanned PDF.

### Not built yet
- Working offline after the first visit. Saved files stay on the device, but the site itself still has to load from the internet.
- Search inside PDFs, PDF outlines, and next/previous file buttons.
- Viewing Office files such as Word and PowerPoint. They can be saved and downloaded.
- Renaming courses and topics, and the course details in the blueprint, such as instructor and schedule.
- Automatic test runs on GitHub, and a code style checker.

## Milestone 2: Lecture recording

**The goal:** a student can record a lecture from the microphone, and a crash or a closed browser loses only the last few seconds.

### What works
- Recording with a name, course, and topic, plus pause and resume.
- A sound bar that shows the microphone is really hearing something.
- Audio is saved to the device every 5 seconds while recording.
- Recording continues across screens, with a bar on every other screen so it can't be forgotten.
- Closing the browser mid-recording: Today and Record offer to save or discard what was captured. Discarding asks first.
- Clear messages for a blocked microphone, no microphone, a lost microphone, a browser that can't record, and a full device.
- Replaying with a working seek bar. Recordings also appear in the course, topic, and Library.
- Adding recordings made in another app.
- Existing students' saved data is kept when the site updates.

### How it was tested
`tests/recording.test.cjs` uses Chromium's simulated microphone. It decodes the saved file to check for real sound in both halves, closes the browser mid-recording and recovers the audio, and upgrades an older saved database. `npm test` ran all 26 tests six times in a row without a failure.

Running the tests repeatedly also found and fixed two real bugs: deleting a file could send the student to the wrong place or out of the app, and progress redrew too often on large files.

### Not tested yet
- **A real microphone and a real lecture.** All testing used a simulated microphone and recordings under a minute.
- **iPhone and Safari.** Bug reports from 2023 say installed iPhone web apps lose the microphone when the screen locks, and Safari records in a different format. This is the biggest open risk.
- Recording for several hours, or until a device runs out of space. The space message itself was not triggered in a test.
- A true power loss or browser crash. The test closes the browser abruptly, which is close but not identical.

### Not built yet in recording
- Transcription, and summaries or flashcards from a lecture. These come later and are optional.
- MP3 output. Recordings are saved in the format the browser produces, usually WebM on laptops.

## Virtual lecture recording

**The goal:** a student watching a lecture online can capture the screen and all of its sound.

### What works
- The Record screen asks whether the lecture is in person or virtual.
- Virtual records the shared tab, window, or screen with its audio, about 500 MB per hour.
- An option adds the student's microphone, mixed into the same file.
- A clear warning if the lecture's sound isn't being captured, and a notice after 20 seconds of silence in either mode.
- The browser's own Stop sharing button saves the recording.
- Closing the browser mid-recording keeps what was captured, the same as in-person recording.
- Devices that can't share a screen see an explanation, and in-person recording still works.

### How it was tested
`tests/screen.test.cjs` uses Chromium's simulated screen and sound. It checks for a real picture in the saved file, and tests the lecture sound and microphone separately to prove each one reaches it. With the fixes below, all 39 tests across the three test files passed eight runs in a row.

Earlier repeat runs found a real bug, now fixed: a save cut off by a reload could leave an empty entry in storage. The Cancelled label also appeared before a save had actually stopped.

### Limits that come from browsers
- **Phones:** iPhones and Android browsers generally can't share their screen with a website, so virtual recording is for computers.
- **Sound:** Chrome and Edge capture a shared tab's sound on every computer type. Capturing the whole computer's sound, such as the Zoom or Teams app, is mainly a Windows and ChromeOS option. On a Mac, a browser tab is the reliable route.
- **Safari and Firefox:** these may record the picture with no sound. The app shows its warning when that happens.

### Not tested yet
- A real screen, real lecture, and real sharing choices. The picker itself was skipped in testing, so a person must check it.
- Long recordings. Several hours would be over 1 GB, and joining that many pieces hasn't been tried.
- Whether the saved video's seek bar works well on long recordings.

## Notes

**The goal:** a student's own writing lives with their courses and is never lost by accident.

### What works
- Notes save as you type, including when leaving the screen or the page right after typing.
- A note can be filed under a course and topic, and can be about a specific file or recording.
- Notes appear in Notes, on their course, under their topic, on their file, and on Today.
- Search covers titles and note text.
- A blank note saves nothing.
- If two tabs edit one note, the student chooses which version to keep. Leaving without choosing keeps both.
- If a save fails, the app says so, keeps the text on screen, and offers a retry.
- Deleting a note asks first. Deleting its course, topic, or file keeps the note.

### Not built yet
- Formatting, such as bold, headings, and lists. Notes are plain text.
- Jumping to a moment in a recording from a note.
- Turning notes into flashcards or practice questions.

## Backup and restore

**The goal:** losing a device doesn't mean losing everything.

### What works
- Settings creates one .zip file with folders a person can browse, so files and notes open without Study Forge.
- Browsers that allow it write straight to the chosen location, so a large backup doesn't have to be built in memory first. Others build it in browser storage, then download it.
- Each backup's contents are listed and checked after it's created. Files the browser has lost are named.
- Restore shows what's in the backup first and only ever adds. Nothing on the device is replaced or deleted.
- Every restored file is checked against the fingerprint saved in the backup. Damaged files are named and skipped, and the rest still restore.
- Restoring twice changes nothing. A note that differs from the device's version comes back as a copy marked "from backup".
- Cancelling is safe at any point, and restoring again finishes the job.
- Files that aren't Study Forge backups, are damaged, were recompressed, or came from a newer version are refused with a clear message.
- Today reminds the student if they've never backed up, or haven't in 14 days.

### How it was tested
`tests/backup.test.cjs` restores a real backup into a fresh browser and compares every file byte for byte, including a recording, a non-English file name, and two files with the same name. Python's zip tools independently confirm the file is a valid zip. Hand-damaged and deliberately unsafe backups are tried too. `tests/notes.test.cjs` covers notes.

All 73 tests that existed then passed six runs in a row. Every publish now runs the tests first, and a failure stops it.

### Not tested yet
- **Backups over 350 MB.** The format for zips over 4 GB was only tested with a small hand-built file, so a real multi-gigabyte backup still needs a try.
- Safari, Firefox, and real phones. Only Chromium was used. Browsers without a save-location choice may struggle with very large backups.
- Restoring until a device runs out of space.

### Not built yet
- Automatic or scheduled backups, and syncing between devices. A student makes each backup by hand.
- Backups don't include interrupted recordings, until they're saved. The app warns about this.

## Guided Study

**The goal:** students understand a topic, not just memorize answers. The sequence is teach, example, practice, explain, evaluate, mastery, progress, next topic.

### What works
- The Study screen, with a sample lesson and a way for students to write their own lessons. Lessons can be called lessons, chapters, modules, or units.
- Teaching always comes before practice, in small steps. A checkpoint with no teaching can't be started.
- One question at a time, with nothing preselected, an explicit Submit, and the answer kept out of the page until then.
- Multiple choice grades itself. Typed answers grade themselves on an exact match, and otherwise the student compares against a model answer.
- A miss gets targeted reteaching with a different example, then a new question. Earlier right answers are kept.
- Missing the same idea twice marks it Needs Review, with choices to try another example, review the source, or move on. Nobody is blocked.
- After practice, the student explains it in their own words, then compares that to the saved key points.
- Progress is shown throughout, and counts rise only from real evidence. Today and Study recommend what's next and why.
- Every action saves as it happens, so a reload or double-click can't lose or double-count anything.
- Lessons and progress are in backups.

### The mastery rule
`src/data/mastery.ts` holds these rules and numbers. All of them must be true:
1. Teaching was shown, or the student chose "I already know this".
2. At least 3 questions were answered, or all of them if there are fewer.
3. At least 80% of the latest answers are right.
4. At least one application question or worked problem is right, if the checkpoint has one.
5. The student's explanation covered every key point.

The numbers are starting values, not research findings, and should change after real use.

### How it was tested
`tests/mastery.test.cjs` tests the rules directly, and `tests/guided.test.cjs` follows the spec's acceptance tests in a real browser, including part of a session with the internet off. All 112 tests across the seven test files passed five runs in a row.

### Known limits
- **Without AI, explanations are self-checked.** Students compare their own work to the key points, so mastery depends on their honesty. The app labels this clearly.
- Typed answers need a model answer written in advance, and nothing judges a free-written answer.
- Lessons have to be written by hand, apart from the sample. Generating them from uploaded files needs AI.
- Spaced review isn't built, so a mastered checkpoint doesn't come back later yet.
- Checkpoints can't be reordered after they're created.
- The sample lesson hasn't been reviewed by an accounting instructor.

## Google sign-in and saving online

**The goal:** students can sign in with Google so their work follows them, and nobody can reach anyone else's work.

### What works
- Sign-in is optional. Students who don't sign in save nothing online, though every screen loads the sign-in code so Google's window can open on the first tap.
- Courses, topics, notes, lessons, and study progress save online a few seconds after changes. Files and recordings stay on the device.
- Each account has separate storage on the device, so a second student on a shared computer can't open the first student's work in the app.
- Sign out is one click, and the student's work stays on the device under their account. For shared computers, Settings has an option to remove it, which warns that files will be deleted and refuses unless the text saved online first.
- Work from before signing in is only added to an account if the student chooses.
- If two devices change a note or checkpoint, both versions are kept. Progress combines the answers from both devices. A course, topic, or lesson renamed on two devices keeps the name on the device that syncs last.
- Being offline, reaching the free daily limit, or being refused all show plain messages. Work stays safe on the device and catches up later.
- Students can delete their online copy.

### How privacy works
`firestore.rules` allows a signed-in student to reach only their own items and refuses everything else. It also limits what can be stored, so the free storage is harder to abuse.

Whoever owns the Firebase project can technically view stored data in its admin console, and the app says so. The data isn't end-to-end encrypted.

### How it was tested
- `tests/firebase.test.mjs` runs the real rules and sync code on Google's Auth and Firestore emulators on GitHub. Another student and someone not signed in are refused for reading, listing, changing, and deleting.
- `tests/account.test.cjs` runs two-device sync and shared-computer separation in real browsers, using a stand-in for the online service.
- All 128 browser and rule tests passed four runs in a row here, and GitHub's full run passed, including all 11 emulator tests.

### Not tested yet
- **Real Google sign-in, and any TCNJ account.** Automated tests skip Google's real sign-in window, so the owner must try it. TCNJ may block unapproved apps, and accounts marked under 18 may need the school's approval.
- The real Firebase project, including whether its rules were saved correctly.
- Sign-in on phones. Google's window can behave differently there, and pop-up blockers may interfere.

### Limits
- Saving online shares Firebase's free daily limits across all students: about 50,000 reads, 20,000 writes, and 1 GB of storage. On the free plan, it stops rather than charging, so the project must stay on the free plan unless the owner chooses otherwise.
- On a new device, notes keep their text, but links to files that aren't on that device don't open.
- A single note or checkpoint over about 900 KB stays on the device, and the app names it.
- A Google account's data is separate from the student's backups, which are still the only protection for files and recordings.

## Walkthrough

**The goal:** a new student learns what each part of the site does, on the real screens.

### What works
- It never opens by itself. Students start it with the question mark at the top right, or a link on the welcome screen.
- There are 15 steps, covering only what exists today. Planner, Exam Hall, and Tutor aren't built, so they aren't included.
- Everything goes dark except a box around the part being explained, and nothing outside the walkthrough can be clicked or reached by keyboard.
- It opens each real screen by itself and scrolls to the right spot.
- An X closes it at any time, as does Esc. Back, Next, Start over, and Finish are there where they apply.
- It starts at 0%, and only finished steps count.
- Reopening it resumes at the same step, unless it was finished, which starts it over.
- If a part isn't on screen, it says so and carries on instead of crashing.
- Starting it from the lesson editor warns first, because moving between screens would lose unsaved changes.

### How it was tested
`tests/walkthrough.test.cjs` checks every step in a real browser: the right screen, a box matching the section, and the explanation on screen. It also covers blocked clicks, keyboard use, resuming, cleanup, and phone size.

### Known limits
- Three steps are hands-on so far, and Next stays locked until they're done: adding a course, adding the sample lesson, and writing a note. Work already done isn't asked for again, and what students make is real and stays. Other parts, such as adding a file or recording, are only explained, because not everyone has a file or a microphone ready.
- Its place is remembered per device, not across devices.
- On small phones, the explanation can cover part of a tall highlighted section.
- It hasn't been tried on a real phone yet.

## Look and feel

The owner asked to replace the yellow and square buttons. The site now uses a sky blue accent on navy, fully rounded bubble buttons, and softer corners throughout. Older courses with the yellow color update automatically, including when restored from a backup.

## Planner

Students add assignments, exams, quizzes, projects, presentations, readings, and study sessions, each with an optional course, due date, due time, priority, estimated hours, and details. Each item has one of six statuses, from Not Started through Completed.

What it does:
- The Planner groups items into Overdue, Today, Tomorrow, Next 7 days, Later, No due date, and Done, with the soonest first and importance breaking ties.
- Today shows a Due soon list covering anything overdue or due within 7 days, above the existing study recommendation.
- Submitted, Waiting for Grade, and Completed count as done, so finished work never shows as overdue.
- Dates are kept as the calendar date the student wrote, so they don't shift between time zones.
- Study Forge never makes up assignments or dates. It shows only what the student entered.
- Deleting a course keeps its planner items, with no course attached. Deleting an item asks first.
- Items are included in backups and saved online. If two devices change the same item, the most recent change wins.

Tested with a real browser and a fixed clock: the groups and wording, month and year changes, the US clock change, the form's checks, marking done from Today, filtering by course, backup and restore into a fresh browser, updating from the previous version's database, a phone-sized screen, and two devices syncing. Syncing is tested against a stand-in server and the Firebase emulator, not two real devices.

Not built yet:
- Reminders or notifications.
- Linking an item to specific files or notes.
- A calendar view, repeating items, and completion percentage.
- Weak-topic recommendations mixed into one queue. Today shows Due soon and Study next side by side, and there's no time-based ranking between them.

## Flashcards

Students write cards in decks, optionally filed under a course and topic, then review them. The answer isn't in the page until Reveal answer is pressed. After that, Again, Hard, Good, and Easy each show when the card will come back.

The schedule, from the blueprint's 1, 5, 10, and 15 day steps:
- Good moves a card to the next step. Easy skips a step. A new card's first Good is 1 day, and Easy is 5 days.
- Hard brings it back tomorrow without moving it forward.
- Again starts it over and shows it again in the same session.
- Weak means Again was the last answer, or Again came up twice or more and Good hasn't followed twice in a row since.
- These numbers are starting values, to adjust after real use.

Practice all and Practice weak cards never change the schedule. Keyboard: Space reveals, and 1 to 4 rate. Deleting a course keeps its decks. Deleting a deck or card asks first. Cards and their schedule are in backups and saved online, and the most recent change wins if two devices differ.

Tested in a real browser with a fixed clock: the answer hidden until revealed, ratings and dates, resuming after a reload, a double key press counting once, practice leaving the schedule alone, editing, deleting, backup and restore, updating from the previous database, and a phone-sized screen. Syncing is tested against a stand-in server and the Firebase emulator, not two real devices.

Not built yet:
- Making cards from documents, notes, or lecture transcripts, which needs AI.
- Importing cards, pictures on cards, and text formatting.
- A smarter schedule that adapts to each student.

## Dashboard

Today now follows the owner's Daily Dashboard format: a dated title, a one-line summary, a row of count tiles, then cards listing what needs attention. A course shelf, recent work, and shortcut buttons from the blueprint are included too.

- The tiles count items due in 7 days, overdue items, flashcards due, weak cards, and lessons needing review.
- Each deadline shows when it's due, its next step, its priority, and its course, with a one-tap Done button.
- The next step comes only from the item's type and status, such as Start studying or Submit it.
- Overdue work sits in Still open from before, as in the Daily Dashboard format. It also appears in the tiles and the summary, so it can't be missed at the top.
- What this counts explains every number on the page.

Tested in a real browser with a fixed clock: the welcome screen for new students, honest zeros, tiles and lists matching saved work, numbers updating after changes, and a phone-sized screen.

Not built yet: study streaks, practice accuracy, exam readiness, and AI usage from the blueprint's dashboard list, because the features behind them don't exist yet. Exams aren't separated from other deadlines yet.

## Practice

Students write question sets by course and topic, then answer without their notes. Types are multiple choice, short answer, fill in the blank, definition, formula application, worked problem, and concept explanation.

- Nothing is selected at the start, an empty answer can't be submitted, and the answer isn't in the page until after submitting.
- Multiple choice grades itself, and typed answers matching an accepted answer do too. Other typed answers are compared with the model answer and labelled self-checked.
- An optional "How sure are you?" lets feedback call out being sure and wrong as a likely misunderstanding.
- A reload restores the same question and any draft. Each presented question counts once.
- Accuracy uses the latest answer to each question, with partly right counting as half. Under 70% is a weak topic, which is a starting value.
- Review mistakes and weak-topic practice repeat what was missed. Accuracy and weak topics appear on Today.
- Sets, questions, and answers are in backups and saved online.

Not built yet: making questions with AI, timed mock exams, and Cram Mode. Practice on a phone uses small section buttons, since nine now share the bottom bar.

## Sign up, email login, and recovery

- A Sign up button sits beside Sign in, and both open a page with email and password plus Google. Microsoft is on. Facebook was removed, because Meta asked for legal business documents that Study Forge doesn't have.
- Password accounts get a confirmation email, with a reminder and resend in Settings. Confirming isn't required to use the account.
- Forgot password sends Firebase's reset email and never reveals whether an account exists.
- Forgot email shows shortened hints of accounts used in this browser, plus places to look. It can't search by name, because that would reveal who has an account.
- A Privacy page says what's kept and how to remove it.

Tested with a stand-in server, plus the real sign-in code against Firebase's emulator for email accounts. Real Microsoft sign-in and real emails arriving haven't been tried. Texted codes aren't on the free plan, emailed sign-in links stop at 5 a day, and Firebase has no Instagram login.

## Adding files from other services

Files can come from the device, Google Drive, or Dropbox. Picked files are copied to the device and saved like any other file. Google's own Docs, Sheets, and Slides are saved as PDFs. Drive access only reaches files the student picks. Each source appears once its key is added to `src/data/cloudSetup.ts`.

The buttons and saving are tested with a stand-in for each service. On 2026-11-04 the owner confirmed the real Google Drive window worked on the live site. The Dropbox button stays hidden until its key is added, and the real Dropbox window hasn't been tried. OneDrive isn't built yet.

## Works offline

After one visit, a service worker keeps a copy of the site on the device, so it opens with no internet. It holds only the site's own files. Students' work stays in the browser's storage as before.

- A notice says when the device is offline. Courses, files, notes, the planner, flashcards, practice, lessons, and recording keep working, and online saving catches up later.
- Signing in, saving online, and adding files from Google Drive need the internet, and say so.
- A new version waits until the student presses Refresh now, so nothing changes in the middle of their work.
- Settings shows whether the site is saved for offline use, with an Install button where the browser offers one and instructions where it doesn't.

Tested in a real browser with the network turned off: opening, reloading on an inner screen, saving work, viewing a PDF, the sign-in message, and a new version being offered. Not tried yet on a real phone, in Safari or Firefox, or as an installed app.

## Reading Office files in the app

Word (.docx), Excel (.xlsx), and PowerPoint (.pptx) files now open right in the viewer, with no link or download, and work offline. These are reading views, and each says so:

- Word shows the text, headings, lists, tables, and pictures. Anything risky in the file is removed before it's shown.
- Excel shows each sheet in a table with tabs. Formulas show their last saved result, and very long sheets stop at 2,000 rows with a message.
- PowerPoint shows each slide's title, text, pictures, and speaker notes in order, but not the slide design.
- Older .doc, .xls, and .ppt files can't be read in a browser, so they explain how to convert them. Anything that can't be read offers the download instead.

Tested in a real browser using small test files. Not tried yet with real, complicated Office files.

## Exam Hall and Cram Mode

Exam Hall gathers exam preparation in one place. It has one button: in the sidebar on computers, and in the sliding bottom bar on phones.

- Mock exams pull shuffled questions from practice sets, by course, with a question count and an optional time limit. The clock keeps running if the page closes, and time running out submits the exam.
- Answers and feedback stay hidden until the end. Unanswered questions count as wrong. Written answers that don't match an accepted answer wait for the student to check them, and no score shows until they're checked.
- Results feed Practice's mistakes and weak topics. Scores are saved, with first-to-latest improvement once there are two scored exams.
- There's no readiness percentage, as the blueprint warns against arbitrary ones. Exam Hall shows counts from saved work, and says it can't predict a grade.
- The final revision checklist updates from saved work.
- Cram Mode has Exam Tomorrow, Last Hour, Quick Review, and Weak Topics Only. Each builds an ordered plan from saved work that fits the time, with rough time estimates of 2 minutes a question and 30 seconds a card.

Tested in a real browser, including timing, reloads, and a clock that runs out. Not built yet: choosing exams by topic, or printing an exam.

## Formatted notes and search

**Notes** have a toolbar for bold, italics, headings, bullets, numbers, and checklists, plus Cmd or Ctrl with B or I, and a Preview. Notes stay plain text with simple marks, such as `**bold**`. That keeps every older note unchanged, keeps saving online and backups the same, and means a note can't run code on the site. It isn't a word-processor view, so formatting shows in Preview rather than as you type.

**Search** is the magnifying glass at the top. It looks through notes, files, flashcards, practice questions, the planner, lessons, and courses, and every word has to match, ignoring capitals and accents. It also reads the words inside PDFs, Word, Excel, PowerPoint, and text files, on the device only. A PDF result opens on the matching page.

Limits: scanned PDFs have no words to read, and Study Forge says so. Files over 300 MB are searched by name only. The words read from files aren't backed up or saved online, because each device can read them again. Search is built for a student's own files, and hasn't been tried with thousands of large PDFs.

## How the code is organized

- `src/data/` holds saved data, and nothing else talks to storage directly.
  - `db.ts` is the browser database, the one source of truth for courses, topics, and file records.
  - `blobs.ts` stores the original files.
  - `store.ts` holds the actions, such as "create course" and "delete file".
  - `recordings.ts` saves recordings in small pieces and turns them into finished files.
  - `notes.ts` saves notes and catches changes from another tab.
  - `backup.ts` and `zipReader.ts` create and restore backups.
  - `mastery.ts` holds the Guided Study rules, and `guided.ts` saves lessons and progress.
  - `flashcards.ts` saves decks, cards, and reviews, and `flashcardRules.ts` holds the schedule.
  - `dashboard.ts` writes the dashboard's summary and next steps.
  - `practice.ts` saves practice work, and `practiceRules.ts` holds its rules.
  - `cloudImport.ts` picks files from Google Drive and Dropbox.
  - `authMessages.ts` and `knownAccounts.ts` support signing in and recovery.
  - `offline.ts` tracks offline status and updates, and `sw-template.js` is the service worker.
  - `pptxReader.ts` reads PowerPoint files.
  - `exams.ts` saves mock exams, and `examRules.ts` holds their scoring and Cram Mode's plans.
  - `noteFormat.ts` handles note formatting, `searchRules.ts` handles matching, and `fileText.ts` reads words from files.
  - `planner.ts` saves planner items, and `plannerRules.ts` holds the date rules.
  - `account.ts` keeps each account's storage separate, and `sync.ts` holds the saving-online rules.
- `src/components/` holds pieces used on several screens, such as the saving panel and the recorder.
- `src/features/` holds one file per screen.
- `tests/` holds the browser tests.

This split answers the old prototype's problems: one 8,000-line file, four competing data stores, and uploads stuck at 99%. A file here counts as saved only after the whole original is stored, and AI has no part in it.

## Calendar and schedule

The Calendar section follows the owner's Notion calendar: **Today's Plan** (today's unfinished items, in order), **Plan Calendar** (the whole month), plus a **Deadline Calendar** (Planner due dates), so when work happens stays separate from when it's due.

- Each meeting of a class is its own saved item, so one can be marked completed or changed without touching the rest. Editing can also apply to later meetings.
- Add class schedule reads a pasted schedule (MWF, TR, TTh, MoWeFr, Mon/Wed, and whole day names), shows it for checking, and saves every meeting between the first and last day of classes. Lines it can't read are shown, never guessed. Saving again updates rather than copies.
- Connect Google Calendar is read-only. The student picks calendars and checks first guesses before anything is saved. Canvas comes through when it's added to Google Calendar, and its work goes in the Planner with the course tag tidied away. Get the latest updates what changed and keeps the student's course, type, notes, and status. Things they removed stay removed.
- Older deadlines from Google aren't added. A deadline that disappears from Google stays in the Planner. A class already saved from the schedule isn't added twice.
- Not automatic: updates happen when the student presses Get the latest, because Study Forge has no server.
- Tested with a stand-in for Google, not yet against the real one. Until Google verifies the app, students see a warning, and there's a limit of 100 new users.

After signing in with Google, a one-tap offer connects that same account's calendar, using first guesses that can be changed later. It reads the main calendar plus anything that looks like school or Canvas. Calendar has a Get the latest button. While Google's permission lasts, about an hour, opening Calendar also updates by itself. Asking inside the sign-in window itself would show every Google user the unverified warning, so that waits for Google's verification.

## Progress and streaks

Progress shows the current and longest streak, a 12-week activity grid, and each course's lessons, flashcards, practice, planner, and latest mock exam. A study day means a flashcard review, a practice answer, a finished mock exam, or lesson work. It doesn't track study time or predict grades. Each device keeps its own daily counts, so two devices never overwrite each other.

## Schedule pictures

Add class schedule also takes a picture: a file, a dragged picture, or a pasted screenshot. It's read in the browser with Tesseract, so nothing is uploaded and it's free. Table lines are erased and dark screenshots are flipped first. The text goes in the box to fix, and the classes go through the usual check. The reader is about 7 MB, downloads on first use, and then works offline. Weekly-grid pictures aren't understood yet, because the days come from column positions. Tested with generated pictures, not real school schedules or real phone photos.

## Look

Clean and light by default, with a dark mode. The moon or sun button at the top switches modes, and Settings also has Match my device. On small phones the switch is only in Settings. Colors are tokens at the top of `src/styles.css`, so both modes stay matched. The font is Figtree. Buttons stay rounded bubbles and blue is the one accent, as the owner chose earlier. The bookshelf stays as the signature.

## Action button order

Action buttons are ordered by when a student reaches for them, not arbitrarily. On Calendar before connecting: Connect Google Calendar, Add class schedule, Add to calendar (setup first). After connecting: Add to calendar, Get the latest, Google Calendar, Add class schedule (day-to-day first, re-import last). The primary blue button is the state's main action. Exam Hall's Review by type leads with Mistakes, then Definitions, Formulas. Flashcards and Practice already lead with the daily action (Review due, Pick up where you left off).

## Search inside images and scanned PDFs

File search now reads the words inside image files and scanned (image-only) PDFs with the same on-device reader the schedule uses, so they're found by their words, not just their file name. A PDF page with no text layer is drawn and read; a scanned book reads up to 50 pages so it can't run forever. Images up to 40 MB are read. It all happens on the device, nothing is uploaded, and the reader (shared with the schedule, in `src/data/ocr.ts`) downloads once then works offline. Files that still have no readable words (a blurry scan, a photo of a diagram) stay findable by name. Tested with a generated photo and a generated scanned PDF.

## Lecture transcripts

A recording (audio or video) can be turned into text from its viewer: Make a transcript runs a speech model (Whisper tiny, English) on the device and does not send audio to a speech service. The model downloads the first time and is cached, so later transcripts work offline. It reads in windows to show real progress and keep memory bounded on long recordings. The transcript is shown, can be copied or remade or deleted, and is wired into search like any other text. Backups include transcripts. Account sync can also copy saved transcript text across devices for signed-in users; recording files sync separately only when optional file sync is enabled. It's slower and rougher than paid services, especially on long or noisy audio.

NOTE: the speech model's host is blocked from the build environment, so the actual transcription couldn't be run here. The whole flow around it is tested with the model stubbed in the test build; the real speech recognition's quality and speed are unverified until the owner tries it on a device.

## Design elevation

A polish pass on the clean, light look the owner chose, keeping it simple. The accent moved from blue to indigo (the owner was open to a new accent). Neutrals were refined, and the larger surfaces (cards, tiles, the bookshelf, tables, the month grid) gained a soft shadow so they feel lifted rather than flat. Tiles and books lift gently on hover. Two broken dark-mode tokens (self-referential danger colors) were fixed. The bookshelf and rounded buttons stayed, as the owner asked. Colors are all tokens at the top of `src/styles.css`, so light and dark stay matched.

## Typography and section icons

The type scale was refined (still Figtree, the owner's choice): larger, tighter headings, bolder tile numbers, steadier spacing, for a clearer hierarchy. Each sidebar section now has a clean line icon, so the menu reads at a glance; on phones the bottom bar shows the icon above a small label like a normal app tab bar. Icons are decorative (aria-hidden); the labels still carry the meaning, so nothing changes for screen readers or the tests.

## Study time

Progress counted the days a student studied but never the minutes. Now a clock runs on the study screens (Guided Study, flashcard review, practice, and mock exams) and credits active time to the day. It only counts while the tab is in front and the student is interacting, it pauses after a minute and a half of nothing, and a single step is capped, so a laptop that goes to sleep or a tab left open overnight can't invent hours. It's an estimate, and the page says so.

Each device keeps its own daily record, keyed by date and device exactly like the study-day records, so two devices add up instead of overwriting one another. Progress shows today, the last seven days as a per-day bar, and a study-time column per course; Today shows a "Studied today" tile. The maths lives in `src/data/studyTimeRules.ts` with its own unit tests, and a browser test drives a real review session with a controllable clock and checks the minutes land in the database and on the page.

## Active, Archived, Trashed

Until now, deleting was immediate and permanent and there was no way to put a finished course away. Courses, topics and files now have a life: **Active** (in use), **Archived** (put away but kept whole), and **Trashed** (in the bin). Removing something for good is a separate, explicit step that only exists inside the bin, and it's the only action that asks for confirmation — archiving and binning are reversible, so they don't get in the way.

- A finished course can be archived. Nothing inside it is touched, and it stays searchable and reachable, which is what the Semester Archive was always meant to be.
- The bin (`/bin`) lists binned courses, topics and files, each with Restore and Remove for good. Each one says plainly what removing it for good would actually do.
- Removing a course or topic for good still keeps its files, notes, lessons, assignments and results — they just stop belonging to it, exactly as before.
- Courses and topics gained an `updatedAt` and now resolve sync conflicts by newest-wins. Without it, archiving on a phone would never have reached a laptop.
- Archived courses keep their names everywhere they're referenced (Library, Search, Planner, Progress and the rest), so nothing goes nameless; only the Courses page and the dashboard show just the working set.

Courses also gained a term, and courses and topics a position and a heading, so semesters, reordering and custom groupings (chapters, units, weeks) can be built on top without another migration. Their screens aren't built yet.

## Study Forge Calendar

The calendar page is now titled Study Forge Calendar rather than the generic "Calendar".

## Organizing courses however you need

Courses and topics used to be a flat list in the order they were created, with no way to rename them.

- **Semesters.** A course can have a term ("Fall 2026"), and the Courses page groups courses under it. Leaving it empty means an independent study, and those are kept in their own group at the end. A student who never sets a term never sees a heading for one.
- **Your own headings.** A topic can sit under any heading the student writes — Chapter 1, Week 3, Unit 2, Module A — and the course page groups topics under them, ungrouped ones first. Headings already used in the course are offered as suggestions.
- **Renaming.** A course's name, code and semester can be edited; a topic's name and heading can be edited.
- **Reordering.** Courses have an Arrange mode on the Courses page, and topics have Up and Down on the course page. Both use buttons rather than dragging, so they work with a keyboard and on a phone, and both move things only within their own group (a course within its semester, a topic within its heading). Order is saved per student and syncs.
- **Breadcrumbs.** The course page and the file viewer show the trail back up — Courses → the course → the file, or Library → the file.

The ordering and grouping rules are pure functions in `src/data/courseRules.ts` with their own unit tests, and `tests/organize.test.cjs` drives the whole thing in a real browser.

## Saved links: the universal URL library

Study Forge could only hold files you uploaded. Now a web address is a resource in its own right, sitting beside your files in the Library and in a course.

- **What can be saved.** Research articles, journals, Google Scholar, JSTOR, PubMed, library catalogues, news and government sources, school portals (Canvas, Blackboard, Moodle, Brightspace, Schoology, Google Classroom), Google Docs/Sheets/Slides, videos, Quizlet, textbooks, calculators — any ordinary web page.
- **What is refused.** Only `http://` and `https://` addresses are saved. A `javascript:`, `data:`, `file:` or `mailto:` address is turned away, because those can do things a saved link should never do.
- **Sorted automatically.** A link is categorised from its address — Research, School portal, Cloud document, Video, Reference or Other — and the student can override it.
- **Honest about what it is.** Opening a saved link says plainly that Study Forge kept the address and not a copy of the page: nothing behind it was downloaded or imported, a site needing a login will still ask for it, and removing the link here never changes or deletes the original. A Google Docs link is never dressed up as an imported document.
- **Everywhere a file is.** Links are searchable by name *and* address, can be filed to a course or topic, can have notes, and go through the same bin as anything else. They're kept in backups too, with no bytes in the zip since there are none.

The address rules are pure functions in `src/data/linkRules.ts` with unit tests, and `tests/links.test.cjs` drives the whole thing in a real browser.

## One resource, many places

A file or link used to live in exactly one course and one topic. Now it can belong to as many as it needs to, without a second copy being stored.

On a file or link, **Also in** lists the extra courses and topics it has been added to, with a control to add another and a Take it out button for each. The resource keeps the one place it is filed under (shown above it, and used for its folder in a backup); everything else is an extra association.

The rules that matter: nothing is copied — there is one record and one set of bytes however many places it appears; taking it out of one place never removes it from the others and never deletes the resource; and removing a resource for good takes its associations with it, since they would point at nothing. Associations are kept in backups, and are dropped on restore only if their course didn't come back.

`tests/resources.test.cjs` proves the whole journey in a real browser: a reading saved in one course, added to a second, visible in both, counted once in the Library, then taken out of one and still present in the other.

## Still on the device until the Firebase rules are published

Study time and resource associations are new kinds of data saved online. The published rules reject anything they don't list, and one rejected write stops the whole sync, so these two are deliberately left out of syncing until the updated `firestore.rules` in this repository is published. They work fully on the device meanwhile and nothing is lost; they start syncing the moment the rules go live and the two names are added back to `COLLECTIONS` in `src/data/sync.ts`.

## One way in: Log In / Sign Up

The top bar had two buttons, Sign in and Sign up, going to two separate pages. There is now a single **Log In / Sign Up** button leading to `/auth`, which has two tabs.

Each tab has its own address, so a direct link opens the right one: `/login` and `/signup`. The older `/sign-in` and `/sign-up` addresses still work and land on the matching tab, so saved links and bookmarks don't break. The sign-in and sign-up forms themselves, and the Google and Microsoft buttons, are unchanged — only the way in changed.

## Study Forge Calendar: events you can actually see

A day's events were white chips on a near-white cell, told apart only by a thin course-coloured stripe. As shapes they sat at about 1.1:1 against the cell — technically present, practically invisible — and carried no sense of whether work was late, done or untouched.

Work now carries five shared meanings, used the same way everywhere: **Overdue** (red), **Due soon** (amber), **In progress** (blue), **Not started** (grey) and **Completed** (green).

- Each chip has a solid 4px marker in its status colour, a tinted fill, and text chosen to stay readable on that fill.
- Colour is never the only signal. Each status has its own mark (`!`, `*`, `>`, `o`, `v`), the full words appear in the day's detail list as a labelled tag, and the chip's tooltip names the status.
- Finished work is never called overdue just because its date passed, and a deadline that has arrived outranks how far along the work is, so nothing urgent hides behind "in progress".
- Calendar entries (classes, exams, personal events) stay on course colour: a category is not a work status, and the two are kept apart.

**Measured, not assumed.** `tests/contrast.test.cjs` builds each chip and tag from the real stylesheet and computes WCAG ratios in both themes. Text is 7.7–8.7:1 in light and 10.5–11.4:1 in dark against a 4.5:1 requirement; status markers are 3.5–4.1:1 in light and 8.3–12.1:1 in dark against a 3:1 requirement. Grey "Not started" measures 3.52:1 on a light day cell, so it never disappears. The test fails the build if any pair drops below AA.

Still to come in this area: the seven assignment priority modes and the grade tracker.

## Ranking work seven ways

The Planner listed work grouped by when it was due, and that was the only order. Now there's an **Order by** choice with seven ways to rank it: earliest due date, highest raw points, greatest grade impact, quickest to finish, most important to you, balanced, and your own weighting.

This is deliberately **one engine** (`src/data/priorityRules.ts`), because Today's Plan has to rank work the same way later; two formulas would eventually disagree with each other in front of a student.

Two rules run through all of it:

- **Nothing is invented.** A factor the student hasn't filled in is reported as missing rather than guessed — "Not counted, because you haven't entered it: points, time estimate." Grade impact is the sharpest case: it needs each course's grading categories and weights, which Study Forge can't record yet, so that mode says so plainly and falls back to what's due soonest. It is never computed from raw points, because points and grade impact are not the same thing.
- **Nothing urgent is hidden.** Overdue and due-soon work appears in a "Needs attention now" section above the list in *every* mode, so no way of sorting can bury a deadline.

Every ranking shows its reasoning on the row — urgency, points, time needed and importance, each with what the student actually entered. Work can be pinned to the top to override the order, the custom weighting has sliders, and the chosen mode, weights and pins are remembered on the device.

Planner items gained a **points** field; a blank stays blank rather than becoming a zero.

Still missing from this area: the grade tracker itself (grading categories and weights), which is what would make grade impact real.

## Today's Plan uses the same order

The guide is firm that Today's Plan must rank work with the *same* engine as the Planner, not a second formula. It now does: the week's deadlines on Today are ordered by whichever mode the student picked in the Planner, with their weighting and pins, and a line under the list says which order is in use with a link to change it. Pick "Highest raw points" in the Planner and Today reorders to match.

One markup bug this caught: the Order by `<select>` sat inside its `<label>`, so the label's computed text swallowed every option ("Order by Earliest due date Highest raw points…"). Anything looking for a control labelled "Due date" matched the sort control instead. The select now carries its own label.

## The grade tracker, and grade impact becoming real

A course can now hold the grading categories from its syllabus — "Exams, 40%" — entered by the student, never guessed. From those and the marks they were given, the course page works out where they stand.

What it will not do matters as much as what it will:

- **An unmarked piece of work is never a zero.** A blank and a nought are different things. The grade counts only what has actually been marked, and says how much of the course that covers — "So far: 90%, based on the 60% of the course that has been graded" — rather than reading as a 54% because the final hasn't happened yet.
- **Weights that don't add to 100% are reported, not silently corrected.** The student is told to check their syllabus, and the graded part is still scaled properly.
- **Graded work in no category is counted and flagged**, because it would otherwise silently count towards nothing.
- **A projection is labelled a projection.** "If everything left scores 70%, you would finish around 80% — a projection, not a grade you have."
- **Removing a category never deletes the work in it.** That work just stops counting towards a category.

This also makes the **grade impact** priority mode real. Impact is a share of a category's weight, not of raw points: a 100-point midterm in a 60% exam category is worth 30% of the final grade, while a 400-point homework pile in a 10% category is worth 10%. Ranking by points puts the homework first; ranking by impact puts the midterm first — which is exactly why the guide insists the two are never conflated. Until a course has categories, the mode says so and ranks nothing rather than inventing an order.

Planner items gained **marks you got** and a **grading category**; both stay blank until entered.

## Device permissions, and who actually owns them

A permission belongs to the browser, not to Study Forge, and the site now says so plainly instead of sending students hunting through the wrong menu.

- **Settings has one place** showing what the browser has decided about the microphone, camera and notifications: Allowed, Blocked, Will ask when needed, or an honest "your browser won't say" for the browsers that refuse to tell a site. It follows changes while the page is open, and it states that Study Forge cannot grant or revoke anything from there.
- **It's honest about what is actually used.** The camera and notifications say "Nothing yet" rather than implying Study Forge wants them.
- **Screen sharing is explained**, not treated as a bug: browsers make you pick the window every time, on purpose, so it can't be remembered.
- **Study Forge never pre-prompts.** It asks the browser once, when you start something that needs it, and lives with the answer. There were never site-level "we're about to ask" screens, and none were added.

**A real bug this surfaced:** when a browser blocks the microphone it also hides device presence, so `getUserMedia` fails with "not found" rather than "not allowed" — a blocked student was being told their microphone was missing hardware. The recorder now checks the permission state first and says the microphone is blocked and how to unblock it, without firing a request that cannot succeed.

Account recovery also moved to its own address, `/account-recovery`, with `/forgot-email` still working. It still never lists who has an account.

## Signing in became its own page

Logging in was a tab of the dashboard: the account bar, the whole sections bar, and the floating controls all stayed on screen around the form. On a phone the bottom sections bar sat over the Sign in button. It read as another part of the app rather than the way into it.

The authentication routes now render outside the dashboard entirely, in a layout of their own — `/auth`, `/login`, `/signup`, the older `/sign-in` and `/sign-up`, `/forgot-password`, `/forgot-email` and `/account-recovery`. Every one of them was checked, not just the one in the screenshot.

- **Nothing of the dashboard follows a student there.** No main navigation, no account bar, no recording bar, no save panel. A test asserts this for all eight addresses and fails if any dashboard chrome reappears.
- **Study Forge branding, one card, and a way out.** The page carries the name and mark, the Log In / Sign Up tabs, Continue with Google, Continue with Microsoft, email sign-in and registration, password reset and account recovery, and a plain "Back to Study Forge" link — because an account is optional and nobody should be trapped at a sign-in screen.
- **Desktop and phone.** Centred card on a wide screen; on a phone the branding sits near the top, the options stack, every control is at least 48px tall, the main action spans the card, and there is no sideways scroll. The layout never clips the top of the card on a short screen.
- **Light and dark**, with contrast measured from the real stylesheet rather than asserted.
- **Yahoo stays out.** A test fails if a Yahoo button ever appears while it is deferred.

The dashboard keeps everything that was moved off the entrance; that is tested too.

## Smart Add, and Undo

**Smart Add** is one button in the top bar that starts anything: a file, a link, a note, flashcards, a question set, a recording, a topic, or a course. It suggests where the new thing belongs by reading the screen the student is on, falling back to the last place they filed something — and it shows that suggestion as a pair of pickers they can correct before anything is saved. A course that has been binned, archived or deleted is never suggested, and a topic is only carried over while it still belongs to the suggested course.

It reuses the existing importer and forms rather than growing a second set: files go through the same uploader as the Library, links through the same link saver, notes through the same editor. The kinds that are made on their own screen carry the course and topic there in the address instead of asking twice.

**Undo** reverses the last rename, move, reorder, association or recoverable delete. It works on snapshots, not on replayed opposites: each action records what a record looked like before and after it ran, so undoing is putting the earlier version back.

- **Later changes win.** If a record no longer matches the version the action left behind, undoing would quietly throw away whatever happened since. It is refused, with a sentence saying why, and **nothing is altered** — tested by removing a binned course for good and then pressing Undo on the binning.
- **The bar says what it would put back** ("Moved Biology to the bin"), can be dismissed, and confirms what it did.
- **Honest limit:** the undo history lasts for the visit. Reloading ends it, because an Undo offered hours later, over work the student has since forgotten about, is a trap rather than a safety net.

## Browser-based study workflows

Keep these inside the tools students already use rather than adding new destinations to the main navigation.

| Where | Available workflow |
| --- | --- |
| Planner and class Files | **Upload Syllabus** files the original under the selected class. Dates are shown for review before anything is added to Planner. |
| Courses and Calendar | Manual entry adapts to the student's school level. Class schedule import supports pictures, documents, spreadsheets and pasted text. |
| Notes | Review a draft, check a rubric, connect claims to sources, log revisions and examine word choices. Citation lists can be named for a class or assignment. Draft Review gives text-specific feedback; it does not guess who wrote something or rewrite it to evade detection. |
| Study and Exam Hall | Import a lesson or practice test, look up units and formulas, or use the existing review tools. |
| Flashcards | Make outline and fill-in-the-blank cards. **Match cards** uses the student's own deck for a short, untimed round. Practice here never changes review due dates or grades. |
| Today, Calendar and School Years | Use the focus timer, print a study plan, or check a credit-weighted GPA estimate. |

Ideas to evaluate next: split a limited study block across several upcoming exams without silently dropping a subject; turn teacher feedback into a concrete revision checklist; and offer a keyboard-first retrieval drill from a student's existing flashcards or practice set. Keep these within the existing records, avoid a new account or network dependency, and don't count practice as independent mastery.
