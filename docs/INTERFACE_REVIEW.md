# Study Forge interface review

## Direction

Make the next action clear before adding more functionality. Use a quiet navy, slate, and teal interface in both light and dark themes. Color is a supporting cue, not the only way to show which view is active, what needs attention, or whether a task is done. Preserve the existing school-level setting, saved data, public routes, recording controls, and tools.

## This pass

- **Shell:** Keep the familiar four phone shortcuts. Group More as Plan, Learn and capture, Review, and Manage; highlight the current destination and make the panel scroll on short screens. Escape returns focus to More. Trash has one navigation shortcut per layout.
- **Today and study:** Separate the next useful action from statistics and recent activity. Put the next guided lesson and review needs before secondary tools. Keep every existing destination.
- **Courses, Library, and Notes:** Give each page a short explanation, keep search relevant and near the top, and make the common action obvious. Keep video notes inside Notes, without treating them as a transcript or recording.
- **Planner and Calendar:** Reduce the space used by filters. Keep Plan Calendar, Deadline Calendar, and Today’s Plan separate. Make **Add to calendar** available as the primary action whether Google is connected or not.
- **Recording and Settings:** Put the focus toggle above the live transcript so a student does not have to scroll past it to hide it. Keep school level and appearance in Settings and explain transcription and sync accurately.

## What to refine next, before more features

1. **New student:** On a blank account, check whether someone can add a class or make a first study resource without an explanation. Consider a short, dismissible first-run checklist only if students stall.
2. **Busy student:** In a populated semester, check whether someone can find what is due next and the next study session from Today in under two taps. If they cannot, reduce duplicate summaries rather than adding another dashboard.
3. **Low-energy mobile use:** Check text enlargement, keyboard access, 320px and landscape screens, and whether controls stay reachable once the system keyboard opens. Prioritize clearer wording and fewer full-width control rows over major layout novelty.
4. **Long pages:** Audit forms and scrolling in the assignment editor, lecture review, and file viewer with real-sized sample data. Unify the placement of primary versus destructive actions, but keep powerful controls available.
5. **Release gate:** Keep the extension, marketing, and publication on hold until explicitly resumed. Recheck website-only changes, new and populated profiles, and deployment tests before calling the overhaul complete.

## Mobile workflow pass

- **First visit:** One start action, optional sign-in in the header, and a short description of what gets synced. The Terms and Privacy flow still requires opening and agreeing to both. Closing a document focuses its checkbox. The first-course form asks for a name up front and keeps code, term, and templates under **Optional details**. **Write a note first** works without creating a course.
- **Assignment editor:** Basics come before instructions, links, tracking, and grades. Keep saved files, rubrics, checklists, and work links reachable. Small phones get a visible Save action, a readable error, and a warning before course/scheduling links would discard a draft.
- **File viewer:** Read or play first. Keep Notes, fullscreen, and original download nearby; move secondary file management below. PDF page controls stay by the document. Returning from a PDF page note shows the requested page in the File pane without closing the editor.
- **Lecture review:** Start with listening and the section choice. Add shortcuts for transcript/search and pinned notes. An ordinary note pinned while filtering still appears. Export remains available without competing with the listening controls.
- **Backup audit:** A retry after canceling a 350 MB browser download used to fail even on the live-source build. Where the browser supports file-system writing but does not offer a save picker, ZIP downloads now stage the generated archive on disk rather than buffering it in memory. Originals are not moved. Cancellation removes the temporary archive; successful downloads remove it after the download URL has had time to open.

The walkthrough also uses a compact card on short landscape screens so the highlighted control and Back/Next stay visible. Phone portrait and landscape were checked separately.

## Connected tools and navigation pass

- **Navigation:** Add opens the existing editors from four groups: capture, plan, learn and review, and organize. The current course and topic carry into Add where possible. Search is one destination with category filters and source details. Its keyboard shortcut does not interrupt forms or dialogs.
- **Courses and Library:** Course pages offer jumps to their actual files, assignments, notes, topics, study tools, and grades. Library can show items that still need filing. Filing uses the existing move action and leaves the original attachment intact.
- **Planning:** Planner filters and Calendar dates survive a reload. Calendar retains the current course when adding an item and supports arrow-key navigation in the month grid. Today can suggest tasks that fit a chosen time budget without changing the calendar or guessing how long tasks take.
- **Review:** Course scope controls what actually enters the flashcard or practice queue. Exam Hall distinguishes topics with no practice from topics with missed answers and shows which evidence it used, not a predicted grade. Study resources made from a lecture section link to its exact playback time; backup restore preserves those links even when existing records need to keep their IDs.
- **Audit coverage:** Check the main workspace routes in compact and desktop widths across both color modes, then exercise the real create, filter, filing, keyboard, recording-source, and restore flows. Browser phone widths are not a substitute for a physical iPhone check. This pass does not change the extension or publish the website.
- **Smallest phones:** Month navigation now fits all three buttons with larger text enabled. Settings categories wrap instead of hiding off-screen.
- **Startup:** Infrequent routes such as Exam setup, GPA-adjacent course setup, Academy, and calendar connections are loaded when opened. The app still caches those route files for offline use; startup bundle size and offline navigation are checked separately.
- **File saves:** The phone save panel shows a shorter, scrollable list and can be collapsed without interrupting an upload or losing access to retry. The main page reserves space for the panel's actual height.

## Learning tools update

- **Simple Mode** is an optional workspace view, not a school-level restriction. Keep the main next action clear, give students a no-timer way to practice, and leave a way back to Full view without changing their work.
- **Retry what you missed** uses existing Practice questions. Exam review starts with the checked items from that exam; unchecked written answers are left alone. Show the actual saved source or explanation when there is one, rather than suggesting the app generated a worked solution.
- **Offline study packs** group locally available material for a unit. The app and selected resources must both be available on the current device. External links are not offline downloads, and a WAV saved to Downloads must be brought into Study Forge before it can be included. A pack is not a backup.
