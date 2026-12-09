# Update the walkthrough and Academy with the site

Treat onboarding and help as part of the definition of done for each user-facing release. Check both before shipping; do not wait for someone to ask again.

1. Compare the actual UI labels, locations, and steps with the walkthrough and Academy, including phone-only paths. Edit affected walkthrough content in `src/features/walkthrough/steps.ts` and keep its saved step IDs and order stable. Skip a tour text change only when nothing it teaches changed.
2. Update the Academy lesson or add a short hands-on lesson in `src/features/academy/lessons.ts`. Practice copies must not touch a real account, file, or course. Preserve existing lesson IDs and saved completion history.
3. Show where to reach the feature, what to do, what gets saved, and the important limitations. Don't teach unavailable buttons, unverified format support, or provider/account options that don't exist.
4. Test on a narrow phone and desktop, including resuming the tour and completing lessons. When making a purely internal change with no user-facing effect, no new tutorial text is needed; still check whether existing help remains accurate.

## Optional integrations
Make the permanent setup and management path easy to find even if a student ignored an offer. A contextual prompt should be dismissible, shown only to eligible users, and never start authorization or import on its own. Teach both entry paths, the difference between independent connections, and any account restrictions in the same release.
