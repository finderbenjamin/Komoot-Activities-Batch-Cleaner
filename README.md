# Komoot Filtered Activity Cleaner

A compact userscript that previews and deletes only the activities currently
filtered in the Komoot web interface.

It uses the Komoot session already open in your browser. It does not ask for
your password and does not use a private login API.

## Repository structure

```text
.
├── .github/workflows/validate.yml
├── .gitignore
├── LICENSE
├── README.md
├── komoot-cleanup.user.js
└── package.json
```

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

### Tampermonkey

1. Install Tampermonkey in Chrome, Edge, or Firefox.
2. Open the Tampermonkey dashboard.
3. Create a new userscript.
4. Replace the default content with `komoot-cleanup.user.js`.
5. Save the script.
6. Open your completed activities page in Komoot.
7. Apply the filters you want.
8. Click **Komoot Cleanup** in the bottom-right corner.

### Browser console

You can also paste the complete contents of `komoot-cleanup.user.js` into the
developer console on the Komoot activities page. The metadata block at the top
contains only comments.

## Recommended workflow

1. Apply your filters in Komoot.
2. Click **Load all results** if Komoot uses lazy loading.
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

## Development

No runtime dependencies are required.

```bash
npm run check
```

## License

MIT
