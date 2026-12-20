# Shoot the Messenger

A Chrome extension for reviewing, counting and unsending **your own messages** in a Messenger conversation. It tracks verified removals by day. An optional Facebook export adds per-chat estimates and date lookup.

**Unsending for everyone is permanent.** Check the chat name and scope before confirming. The extension cannot recover a deleted chat, undo an unsend or erase copies someone already saved. It depends on Messenger’s English web interface and may stop if the layout or available actions change.

## Install

1. Download this repository using **Code → Download ZIP** and extract it to a permanent folder. No build or package installation is needed.
2. Open `chrome://extensions` in desktop Chrome and enable **Developer mode**.
3. Choose **Load unpacked** and select the folder containing `manifest.json`. Disable other copies of this extension first.
4. Pin **Shoot the Messenger** in the Extensions menu. Set Messenger to English and reload any Messenger tabs that were already open.
5. Open a conversation on [Facebook Messages](https://www.facebook.com/messages/) or [Messenger](https://www.messenger.com/). Use a full conversation page with a numeric thread ID.

To update, replace the files in the same folder, click **Reload** on the extension card and refresh Messenger. Avoid updating during a run. A different unpacked folder may use separate local storage.

## First run

- **Preview menu** checks one message menu without unsending anything. **Count in chat** scrolls through available history and reports how far it got. Counting can take time and may be incomplete.
- Enter **Your names in this chat** exactly as they appear in Messenger’s conversation search results. Include previous nicknames, one per line. These names help find your saved position after a refresh.
- Leave **Start from here** unchecked to begin at the newest end of the loaded history. Check it to work from the loaded section toward older messages. Nearby newer messages can be included. A date jump is a navigation aid, never a strict cutoff.
- Select **Unsend my messages for everyone**. Read the confirmation and check the conversation before proceeding. Only this chat starts. There is no need to keep the popup open.
- Use **Stop** in the chat, press **Esc** in the Messenger tab, or stop a run under **Statistics**. A request already submitted may finish.

**Run settings** includes adaptive pacing, batch pauses, optional media blocking and background operation. Default mode attempts a cache-bypassing reload at a searchable checkpoint after roughly 50 verified removals. **Stop after 100** and **Keep going** are alternative modes. Background tabs can pause when Chrome or Messenger suspends rendering. Bring a waiting tab into view and keep the computer awake.

## Estimates without an export

Open **Statistics**, enter **Overall sent messages** and choose **Save total**. Use the original outgoing count across the chats you want to process, including removals already tracked in this installation. If you have 8,000 messages left and 2,000 verified here, enter 10,000. Clear the field and save to disable the overall estimate. This number never controls deletion.

After five timed removals, the extension divides verified removals by elapsed running time across timed sessions. The time includes history loading, retries and automatic reloads. Remaining time is the remaining count divided by this measured pace. Simultaneous runs contribute their individual running times, so the estimate represents processing hours. It is not a completion deadline.

## Import Messenger history locally

An import is optional. **Keep the export outside this repository.** Never commit message files or post screenshots of your chat list in a public issue.

1. Obtain a Facebook information export that includes Messages. Choose **JSON** for consistent timestamps or **English HTML**. Extract every ZIP part from the same export into separate folders, keeping the original conversation folders. Include only one format and snapshot.
2. Go to **Statistics → Import Messenger history**. Enter your exact sender name from the export. List additional names on separate lines only if they belong to you. Anyone sharing a name will also be counted.
3. Drag all extracted folders together onto the drop area, or click **Add folder** once for each part. A parent folder containing multiple parts also works. Adding a folder with the same name replaces that selection. Media-only folders show zero message files and can be omitted. Click **Review export**. Chrome may describe folder access as “Upload”. Files are read locally. The extension checks `message_1.json`, `message_2.json` and similar numbered HTML or JSON files. No raw ZIP or encrypted storage backup is required or supported.
4. Review the sent count, chat count, indexed words and skipped files. If you only need a number, discard the preview and enter that number manually. Otherwise click **Save local index and total**. Saving replaces any previous index and manual links. It never starts deletion.
5. Estimates subtract verified removals and earlier adjustments from the export count. If the export already excludes some removals, the remaining count may be too low.

**Imported chats** shows every recognized thread, its outgoing count, verified progress, remaining count, estimated hours and number of indexed words. All chats use the same measured pace. Counts can include attachments, calls, reactions or removal notices. An export may omit encrypted history or messages outside its date range. A zero estimate does not prove a chat is empty.

### Link a chat and jump by date

The extension uses a unique numeric folder ID when it matches the live thread. The table marks this as **by ID**. Encrypted chats can have different IDs. If a chat estimate is missing or incorrect, open the live chat, open **Resume and history**, choose the matching **Linked export conversation** and click **Save link**. Check the name, sent count and ID before linking. Choose **No linked chat** to disconnect it. The extension never guesses from a display name alone.

Choose a date and select **Jump using export**. The extension searches Messenger for words sampled near that day and checks the live message time and direction. It may show a nearby date. If there are no indexed words, use **Find by scrolling**. HTML timestamps are interpreted in local time. Export and browser time zones should agree.

Automatic resume tries an indexed lookup when available, then a saved phrase and alternative searches. A nearby result alone cannot restart deletion. The original outgoing message and timestamp must match. If it stops, review **Resume and history → Find saved message** or **Reveal last phrase**. Search and date tools do not delete anything. Check the position before starting again. **Save latest loaded outgoing text** replaces the checkpoint for this chat.

## Privacy and permissions

- **Messenger and Facebook Messages access** lets the content script read visible messages and operate menus. **activeTab** gives temporary access to the selected tab.
- **Storage** keeps preferences, chat IDs, sender aliases, counts, timing, last stop reasons and saved resume text in this browser profile. An import also stores chat titles, IDs, sampled words, their times, sender direction and frequency. The importer does not retain full export files. Saved resume points can separately contain full message labels.
- **Debugger** is a powerful permission. The extension briefly attaches to the Messenger tab to enter a query and press Enter in a checked conversation search field. Chrome may show a debugger banner. Search terms are sent to Messenger during lookup. No analytics or external import service is used.
- **Network rules** and optional access to `*.fbcdn.net` let **Skip media downloads** block new images and media for a running tab. Refresh afterward to restore missing images.
- **Statistics → Remove import** clears imported data, links and the overall target. Existing verified statistics and checkpoints remain. Use **Forget saved phrase** under **Reveal last phrase** to clear a checkpoint. Use separate browser profiles for different accounts.

## Development

Run `node tests/import.cjs` and `node tests/cycle.cjs` from the repository root with a recent Node.js release. The tests use synthetic data and mocked browser APIs. They do not contact Facebook.

## Credits and license

Modified fork of [theahura/shoot-the-messenger](https://github.com/theahura/shoot-the-messenger), incorporating the July 2026 UI fixes informed by [issue 144](https://github.com/theahura/shoot-the-messenger/issues/144) and [harrystuart/facepurge](https://github.com/harrystuart/facepurge). December 2026 changes include verified progress, automatic resume, local export indexing, a simplified popup and overall and per-chat estimates. Distributed under [GPL-3.0](LICENSE).

## Transfer statistics between browsers

In **Statistics → Transfer statistics**, choose **Export this browser’s statistics**. Open the same section in the destination browser, select the JSON file, review the increase and click **Merge statistics**. Use only your own snapshots from the same Messenger account. The file contains chat IDs, dates, counts and timing, so keep it private.

A snapshot includes only the source installation’s records. Each source contributes once. Repeating an import is safe, and newer snapshots update that source. Transfers are manual. If you have three browsers, import each original browser’s file directly into the destination. A reinstall or cleared storage may create a new source ID. The extension cannot detect duplicate records copied between independent installations. Undated removals stay in lifetime totals.

When a transfer and a local adjustment cover the same chat, the larger earlier count is used until you explicitly set an override. Under **Statistics → Previously deleted messages**, select the chat or enter its numeric thread ID. Enter the full amount missing from verified tracking across browsers. Saving replaces the earlier adjustment for that chat, including any inherited amount. Corrections change estimates only. Daily totals and measured pace include verified activity only.

Version 8.6.1 adds statistics transfer and earlier deletion adjustments. Run `node tests/transfer.cjs` to test these features.

Verified removals record the oldest known message date for each chat. The date appears in Statistics and is prefilled for linked chats. Statistics exports include dates saved by this version. Older records cannot reconstruct missing dates. Date search can land nearby and depends on available searchable messages.
