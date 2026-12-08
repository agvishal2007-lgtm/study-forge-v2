# Study Forge Writing Companion

Desktop Chrome extension that opens a side panel beside the **real Google Docs editor**. Rubric review is the first writing tool in this version. It works with an ordinary Chrome installation in developer mode; no Chrome Web Store listing or paid service is needed for this test build.

## Try it

1. Unzip the Chrome extension package on a computer. In desktop Chrome visit `chrome://extensions`, turn on **Developer mode**, select **Load unpacked**, and choose the unpacked **Study Forge Writing Companion** folder.
2. Open a test Google Doc, click the Study Forge toolbar icon, and choose **Connect this Doc**. If Chrome doesn't prefill the current Doc, paste its **link**, not its text.
3. Sign in to the right Google account in the connector window and select that same Doc. Leave the connector window open. Put the instructor’s rubric in the side panel, one criterion per line. If it has points, use a format such as `10 | Citation accuracy`.
4. Continue editing the real Google Doc. After your edits save, click **Refresh from Google Docs**. Optional **Review my rubric when I refresh the Doc** runs the local review from that same button. Without that option, choose **Review draft** after refresh.

The panel checks explicit word limits and exact phrases. Qualitative criteria ask for manual evidence; your own entered points can give you a self-assessment range. It does not predict an instructor’s grade or detect AI writing. It checks saved body text across document tabs and tables, not unsaved typing, pictures, or all footnotes and page furniture. **Disconnect** clears the fetched draft from the side panel. The rubric and draft are not written to disk by the extension.

## Hosting and Google setup

`npm run build` packages the standalone Google Picker page at `/docs-connect/` on the **existing Study Forge GitHub Pages origin**. It uses Study Forge’s existing public browser OAuth client and Picker configuration. Do not put a client secret, personal token, or test Doc ID in the repository. The extension only allows messages from that exact hosted path and the specific connector window it opened. The user chooses one matching Doc, then the connector issues one Docs API GET per explicit refresh. The per-file Google scope is able to do more for selected files, but this code does not write, list the user's Drive, refresh in the background, or send draft text to a Study Forge server. A Google Workspace administrator may restrict it; do not work around that.

Before inviting use with your actual school work, verify the hosted connector is deployed, the existing credential is permitted at that origin, and Google Docs API is enabled in the same authorized Google Cloud project. Then test as a consenting user on a disposable Doc: verify the original editor stays open, a new saved edit appears on Refresh, reselecting another file is refused, and Disconnect clears the snapshot. The **Try a sample** button can be used even before the hosted connector is deployed. Chrome mobile/iPhone does not run this desktop extension.

## Developer checks

After `npm run build`, run `npm run test:docs-extension` with Playwright installed. The hosted browser fixture uses simulated Chrome and Google consent; it is not a real Google account connection. For an actual unpacked-extension install smoke, use `TEST_CHROME=/path/to/chrome node extensions/google-docs/tests/chrome.cjs` on a supported developer machine.
