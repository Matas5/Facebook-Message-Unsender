# Shoot the Messenger

A Chrome extension for counting and unsending your own messages in a Messenger conversation. It tracks verified removals and can use a Facebook data export to estimate remaining messages.

**Unsending messages for everyone is permanent.** Check the conversation and settings before starting. The extension relies on Messenger's English interface and may stop if Messenger changes its layout.

## Install

1. Download and extract this repository to a permanent folder.
2. Open `chrome://extensions` in desktop Chrome and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder containing `manifest.json`.
4. Pin the extension, set Messenger to English, and reload your Messenger tab.

To update, replace the files in the same folder, click **Reload** on the extension card, and refresh Messenger. Don't update during a run.

## Use

1. Open a conversation in [Facebook Messages](https://www.facebook.com/messages/) or [Messenger](https://www.messenger.com/).
2. Open the extension and enter your name as it appears in conversation search results. Add any previous names or nicknames on separate lines.
3. Use **Preview menu** or **Count in chat** to check the conversation without unsending messages.
4. To remove just one message, choose **Run settings → Unsend one message…**. Check the latest loaded outgoing message shown in the confirmation. Cancel if it isn't the one you want. Confirming permanently unsends it for everyone. This mode stays in the foreground and submits at most once.
5. To start a batch, choose **Unsend my messages for everyone** and review the confirmation. Use **Stop** or press **Esc** in the Messenger tab to stop. A request already submitted may finish.

By default, the extension periodically reloads and resumes from a saved position. When Messenger omits the saved message but shows its time boundary, automatic resume includes outgoing messages in the saved minute and older history. **Resume and history** contains tools to find the saved position or navigate by date. A manual date jump can include nearby newer messages.

If a run pauses in the background, select the Messenger tab and read the progress panel. When Messenger redraws menus or takes time to confirm a removal, the extension waits and retries within limits. It skips dialogs that offer only removal for you. If the panel reports an unverified removal or an unexpected dialog, check the chat before restarting. **Resume and history** shows the last deletion run's status.

## Observed speed

In my tests, the extension processed approximately **1,470 messages per hour in non-encrypted conversations** and **3,500 per hour in end-to-end encrypted conversations**. Actual speed varies with the conversation, Messenger, and your computer and connection.

## Statistics and export

For the best results, import your exported Messenger messages.

To export them, open Facebook **Settings → Accounts Center → Your information and permissions → Export your information**. Create an export for your Facebook profile, choose **Messages**, select **All time** and **JSON**, and export to your device. When it is ready, download and extract all ZIP parts, then add the extracted folders under **Statistics → Import Messenger history**.

Open **Statistics** to see verified removals and estimates. You can enter an overall sent-message total manually, or import an extracted Facebook Messages export (JSON or English HTML) to get per-chat estimates and date lookup. Importing is optional and files are read locally. Estimates depend on what the export contains and may be incomplete.

Statistics can also be exported and merged into another browser installation. Keep exports and statistics files private; they can contain chat identifiers and other personal data.

## Privacy and permissions

The extension needs access to Messenger pages to read visible messages and operate their menus. It stores settings, statistics and saved resume information locally in the browser. The debugger permission is used to submit conversation searches; search terms go to Messenger. Optional media-blocking permissions can reduce media downloads during a run. No analytics or external import service is used.

## Development and credits

Run `node --test "tests/*.cjs"` from the repository folder with Node.js. The tests use synthetic data and mocked browser APIs. The unsend scenarios use a temporary, isolated headless Chrome profile and a local test page. Set `CHROME_BIN` to a Chromium executable if it isn't detected automatically. The browser scenarios are skipped when no executable is available.

A modified fork of [theahura/shoot-the-messenger](https://github.com/theahura/shoot-the-messenger), with UI fixes informed by [issue 144](https://github.com/theahura/shoot-the-messenger/issues/144) and [harrystuart/facepurge](https://github.com/harrystuart/facepurge). Licensed under [GPL-3.0](LICENSE).
