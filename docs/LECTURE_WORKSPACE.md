# Lecture workspace and audio lesson

This website plan compares Study Forge with [Genio Notes](https://genio.co/notes), its [complete Help feature index](https://help.genio.co/article/156-using-genio), and its [plan comparison](https://genio.co/resources/product-and-feature-guides/which-genio-notes-features-do-i-have-access-to). It uses the ideas as workflow references, not claims that the products are identical.

| Workflow | Study Forge |
|---|---|
| Capture the lecture | Already records from an allowed microphone or supported desktop screen/tab; pause, resume and recover interrupted recordings. Some phones pause the microphone when the web app backgrounds. |
| Capture without stopping | Existing typed general notes, timestamped moment notes, and transcript quotes. New quick Headings, Key points, Questions, Review later and Examples pin the time immediately, so you can fill in the words later. Focus on notes hides the transcript panel, not recording or transcription. See [Genio labels and headings](https://help.genio.co/article/180-adding-labels) and [Focus Mode](https://help.genio.co/article/440-focus-mode). |
| Navigate and review | New heading outline jumps to the saved audio. Search matches spoken passages and can play a match. Correct machine text without changing timestamps or existing quotes. Rewind ten seconds or change playback speed from the review panel. A separate question/review filter shows what still needs attention. Manual review does not award mastery. For a question, draft a follow-up task in the existing Planner with a link to the original moment; no task or date saves by itself. See [Genio transcript options](https://help.genio.co/article/420-transcription-options-menu) and [tasks](https://help.genio.co/article/276-tasks). |
| Link slides and sound | Choose a saved PDF or PowerPoint deck, go to the page or slide, and explicitly mark it while recording. Playback follows the latest mark. The optional inline PDF preview shows the actual page; PowerPoint preview shows extracted slide text and speaker notes, not layout. Either can open the original at the marked page or slide. Slide synchronization follows saved marks, not a guess about what was presented. See [Genio slide alignment](https://help.genio.co/article/173-aligning-your-audio-with-your-slides-as-you-record). |
| Review and study from the source | Existing on-device English transcripts, reading view, targeted notes, source-linked flashcards, practice sets and notes. The separate **In-depth audio lesson** keeps chapters in source order, with listening/recall questions and examples actually present in the material. You can read its script, listen to chapters, or make chapter WAVs for offline listening. It does not replace the short recap or generate new factual explanations. See [Genio Study Notes](https://help.genio.co/article/427-study-notes) and [Quiz Me](https://help.genio.co/article/324-quiz-me). |
| Keep your work | Existing transcript and note exports and browser backup; expanded backup preserves moment times, tags, and restored source links when the corresponding files are present. The original lecture and slide files are not edited by notes or lessons. |

## Not yet equivalent

- Ink, diagram markup and undo directly on a deck; capturing or posting a screenshot/image as a live timeline card. Existing file uploads, OCR and PDF page notes are distinct. [Genio slide annotation](https://help.genio.co/article/348-annotating-slides)
- Speaker labels, non-English transcription, and fine playback loops or reviewing by speaker. Separate from search and timed jumping; recording permissions and model limitations still apply.
- Dedicated definition/flash cards posted while recording, configurable shortcuts, richer grouped cards, and personalised display presets beyond the existing browser and app options. [Genio quick actions](https://help.genio.co/article/23-quick-actions)
- Cornell review notes with writable cue and summary sections, and cross-lecture practice filters beyond current source-linked study materials.
- Native-device and institution-level features (sharing collections, screen capture compatibility, permissions, policy and retention). Do not treat a web build as a native app or copy account features that require institutional approval.

## Using it

1. In **Record a lecture**, choose the course and record with permission. Use **Heading** when the topic changes; use **Question**, **Key point** or **Review later** when you want to mark something without stopping the lecture.
2. Choose a saved deck and mark pages as needed. Selecting a file and moving through it does not create marks.
3. Open the saved recording. Use its outline, transcript search, slide timeline and **Needs attention** view to revisit parts of class. Add notes, draft follow-ups or mark a question reviewed.
4. From the saved transcript, an existing note or a readable class file, open **In-depth audio lesson** for a chaptered walkthrough. Compare explanations and examples with the instructor’s material. A long input may be capped, and the lesson indicates the missing coverage. Offline WAV generation may need a one-time local model download. No paid generation service is required.

### When the lecture moves on before you finish a note

On the earlier note, choose **New live note** to open a separate note at the recorder's current time. Your unfinished note keeps its original timestamp, text, and cursor position. From the new note, use **Back to note at …** to pick up where you left off. Neither action pauses recording or changes where you were reading in the live transcript.

### Review one section after class

In a saved recording, **Review lecture section** narrows the notes and transcript to the selected heading. The next distinct heading ends the section; the last section runs to the end of the recording. Transcript passages can overlap either edge. **Play section** stops near the next heading, and **Repeat section** loops the range until stopped. Choose **Whole lecture** to restore the full notes and transcript.

**Study this section** can draft flashcards, study notes, practice quizzes, and timed practice tests from the section's saved transcript, or from its written notes if no timed text is available. The drafts are editable by selection before saving and link to the original recording. The in-depth audio lesson can also cover just this section. Choose **Two-voice study podcast** to alternate source excerpts with guided questions and download each chapter as WAV. The second voice uses the pinned [Kokoro Adam voice asset](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/blob/1939ad2a8e416c0acfeecc08a694d14ef25f2231/voices/am_adam.bin). Both voices run on the device after the initial model downloads; the podcast is source-guided, not an open-ended AI explanation.

### Interrupt a two-voice podcast to ask about the source

In a chapter, choose **Two-voice study podcast**, open **Make two-voice podcast audio for offline listening**, and make the audio file. During playback, select **Pause and ask about the source**. Type a question using specific words from the source. Study Forge searches the passages covered by this lesson locally, shows up to three verbatim excerpts with chapter labels, and links back to the saved source. It does not generate answers or fill in missing facts. A question phrased differently from the source might not match. Choose **Resume podcast** to continue from the paused timestamp, or **Close and stay paused**. **Download podcast audio (.wav)** saves that same chapter as a standard mono PCM WAV; questions and answers aren’t added to the file, and the question panel only works inside Study Forge.

### Make lecture notes after class

You don't need to type while the lecture is running. Open the recording and choose **Transcribe and draft notes** if it doesn't have a transcript yet, or **Draft notes from transcript** if it does. The transcript is made on the device. The first run may download a speech model; the transcript, not the audio itself, is used to draft the note.

- **Full lecture notes** drafts a new note even if you didn't write anything live. Detailed mode selects up to 72 verbatim excerpts across the first 120,000 characters of the transcript; use individual sections for more coverage on very long recordings.
- **Build on my notes** compares the transcript with selected written notes, keeps likely new material, and previews it as a separate addendum. Transcript wording and coverage can be incomplete. The tool doesn't certify what you've already learned or rewrite the original notes.
- Both options require a preview and a separate save. The result stays with the recording's class/topic and links back to the source.
- From **Notes → Make notes from class material**, you can also start with a saved reading, slide file, existing class note, or pasted passage. Choose a quick outline or detailed notes, and optionally prioritize a topic mentioned in the source.
