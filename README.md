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
4. Choose **Unsend my messages for everyone**, review the confirmation, and start. Use **Stop** or press **Esc** in the Messenger tab to stop; a request already submitted may finish.

The extension periodically reloads and resumes from a saved position. **Resume and history** contains tools to find the saved position or navigate by date. A date jump is a navigation aid, not a strict cutoff.

## Observed speed

In my tests, the extension processed approximately **1,470 messages per hour in non-encrypted conversations** and **3,500 per hour in end-to-end encrypted conversations**. Actual speed varies with the conversation, Messenger, and your computer and connection. Facebook messenger was built by toddlers so reliability varies between conversations.

## Statistics and export

For the best results, import your exported Messenger messages.

To export them, open Facebook **Settings → Accounts Center → Your information and permissions → Export your information**. Create an export for your Facebook profile, choose **Messages**, select **All time** and **JSON**, and export to your device. When it is ready, download and extract all ZIP parts, then add the extracted folders under **Statistics → Import Messenger history**.

Open **Statistics** to see verified removals and estimates. You can enter an overall sent-message total manually, or import an extracted Facebook Messages export (JSON or English HTML) to get per-chat estimates and date lookup. Importing is optional and files are read locally. Estimates depend on what the export contains and may be incomplete.

Statistics can also be exported and merged into another browser installation. Keep exports and statistics files private; they can contain chat identifiers and other personal data.

## Privacy and permissions

The extension needs access to Messenger pages to read visible messages and operate their menus. It stores settings, statistics and saved resume information locally in the browser. The debugger permission is used to submit conversation searches; search terms go to Messenger. Optional media-blocking permissions can reduce media downloads during a run. No analytics or external import service is used.

## Development and credits

Run the scripts in `tests/` with Node.js. They use synthetic data and mocked browser APIs.

A modified fork of [theahura/shoot-the-messenger](https://github.com/theahura/shoot-the-messenger), with UI fixes informed by [issue 144](https://github.com/theahura/shoot-the-messenger/issues/144) and [harrystuart/facepurge](https://github.com/harrystuart/facepurge). Licensed under [GPL-3.0](LICENSE).
