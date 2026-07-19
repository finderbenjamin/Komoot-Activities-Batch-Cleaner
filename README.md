# Komoot Filtered Activity Cleaner

A compact userscript that previews and deletes only the activities currently
filtered in the Komoot web interface. Created out of a need, as I accidently activated
activity-imports from my apple watch and everything, from walking to simply 10-20s activities overshadowed my tours.

It uses the Komoot session already open in your browser. It does not ask for
your password and does not use a private login API.

## Features

- captures the currently filtered activities as a fixed selection;
- highlights the captured activity cards before deletion;
- test mode that deletes exactly one activity;
- bulk deletion of only the captured selection;
- waits until Komoot's confirmation button becomes enabled;
- retries each failed activity up to three times;
- continues after isolated interface failures;
- allows cancellation after the current activity;
- exports a CSV result log;
- requires no Komoot credentials.

The script recognizes both English and German Komoot control labels because
Komoot localizes its interface. The script's own interface and documentation
are entirely in English.

## Installation

Paste the complete contents of `komoot-cleanup.user.js` into the 
developer console (On most browsers, you can get there by pressing **'Ctrl+Shift+I'**
on windows, and **'Command + Option + I'** on mac) on the Komoot activities page in your browser.
Please ignore the error-messages you will see if you open the console, those are from komoot.

## Recommended workflow

1. Apply your filters in Komoot, so you can only see the activities you want to delete.
2. Press the **'Komoot Cleanup'** button that should have appeared by now in the bottom right corner of the page.
2. Click **Load all results**.
3. Click **Capture selection**.
4. Confirm that only the intended cards are highlighted.
5. Click **Test one**.
6. Reload Komoot and verify that exactly one correct activity was deleted.
7. Capture the selection again.
8. Click **Delete all**.

A running deletion never adds newly loaded activities to its fixed selection.

## Safety

Deleted Komoot activities cannot be restored.

Komoot may change its web interface without notice. Always run **Test one**
before a larger deletion, especially after a Komoot update.

This is an unofficial project and is not affiliated with Komoot.

If you encounter any problems, feel free to create a new issue in the **GitHub 'issues'-tab**.

## Development

No runtime dependencies are required.

```bash
npm run check
```

## License

MIT
