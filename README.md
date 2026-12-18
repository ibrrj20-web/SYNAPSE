# SYNAPSE

A private, local-first knowledge canvas. Build your own hierarchy, connect ideas, write structured notebooks and locate what you are currently learning. New profiles and notebooks start empty.

[الدليل العربي](GUIDE-AR.md) · [Verification and screenshots](RELEASE.md)

## Protect your memory first

Before switching origins or deploying a build, open your original app in the same browser profile. Wait for **Saved locally**, then open the gear → **Export Memory**. Use **Verify exported file** to select the downloaded JSON. Keep a second verified copy on independent storage. Files contain readable personal data. SHA-256 detects accidental corruption. Anyone with access can read or alter the file and recalculate the checksum.

## Build and launch

Use a current Node.js installation with npm (tested on Windows with Node 26.15.0), and a modern browser with IndexedDB, Web Crypto and service workers. Installation of npm dependencies may require internet access. From the repository root run

```sh
npm ci
npm run build
npm start
```

Open [the local production app](http://127.0.0.1:4180/) in a regular browser profile. This loopback server serves a single compiled build from memory. It never receives notebook or canvas data. No development server is required. After the first build use `npm start` alone. Stop with Ctrl+C. For remote hosting serve only the contents of dist at the root of a dedicated HTTPS origin, with the correct MIME types and revalidation of sw.js. Opening index.html as a file will not work.

## Install and update

In Edge or Chrome, use the address bar install action or the browser's Apps menu. Launch SYNAPSE from the installed apps list. Wait for the initial shell to cache, then verify reopening while offline before relying on it. Installation may be unavailable under browser policy. The installed app can reopen without the local server while the shell remains cached. Restart the server at the same address for first load, recovery of missing assets or updates.

To update, verify a backup, stop the local server, rebuild and restart. Reopen online at the same address. Finish editing, close other SYNAPSE windows and choose **Update & reopen** on the canvas. Pending saves flush first. Closing all windows can also let a waiting version activate. The production worker caches only packaged files, including lazy notebook and backup code. Cache versioning uses the build hash independently of database schema version 1.

## Moving between origins

Development at [127.0.0.1 port 5173](http://127.0.0.1:5173/) and production at [port 4180](http://127.0.0.1:4180/) have separate databases. Protocol, hostname and port must all match. localhost is different from 127.0.0.1. The installed app uses its installation origin and browser-managed storage. Profiles, devices, browsers and some installation environments can have separate storage.

1. Export and verify at the source as described above. Keep the original profile intact.
2. At the destination open **Knowledge Memory → Restore Memory**. Select the source file and compare its date, size and counts.
3. Export the destination memory, even if empty. Select that newly exported file to verify it. Keep source and destination files distinct.
4. Confirm replacement. Content is replaced in one transaction with a local safety point. There is no merge.
5. Reopen and check IDs through a new export, counts, notebooks and branches. Keep the source backup.

On first load at an existing origin, validated legacy LocalStorage records migrate automatically, with a verified migration copy before activation. Legacy originals remain. A newer active database takes precedence. Do not keep an older build open for editing during migration.

## Controls

- Use **+** for a root. Select a neuron for child branches, collapse, rename, learning details, notebook and confirmed deletion. Drag to move. Pan empty space, pinch or wheel to zoom, and use Fit view to frame the graph.
- Connect neurons by dragging or choosing two endpoints. Select the copper thread to edit or delete its optional explanation. Escape cancels a connection.
- Tab through controls. On a focused node use Enter for the notebook, L for learning details, F2 for rename and Delete for confirmation. Escape backs out of dialogs and notebook search or editing.
- Double-click a node or use its book icon. Choose Quotations, Explanations, Summaries or Personal Ideas. **+ New entry** opens the editor. Format text, add source details if relevant, choose Done and wait for saving. Search within the notebook. Use entry controls to edit, copy, reorder or delete.
- **Learning details** stores a personal purpose and an optional state. Neutral means unspecified, green book means currently learning, yellow flag means planned, silver check means completed, and red pause means deferred.
- **Where am I?** frames active subjects and ancestors. Search by name, book title or author. Selecting a hidden match reveals it temporarily. Close the panel to return to the saved view.

## Privacy and recovery

No accounts, remote storage, synchronization or analytics. Clearing site data, losing a browser profile, private browsing cleanup or storage eviction can remove the database, local snapshots and offline assets together. Never clear site data to troubleshoot. Keep independent exports.

- **Restore Points** lists up to seven snapshots. Preview or export one before restoring. Daily points follow meaningful changes. Sensitive deletions and replacements create additional points.
- If saving fails, keep the tab open, download the unsaved copy, address storage or permission problems and retry. A pending session copy is best effort. Sudden termination before commit can lose edits.
- If another tab has newer data, preserve both versions. Export pending changes before reopening the saved version. Review differences manually.
- If startup is blocked, preserve recovery copies and originals. Raw diagnostic downloads differ from portable exports. Restore a verified portable export in a fresh profile and retain the original for investigation.
- An empty production view after switching addresses may indicate a different origin. Return to the exact original address and profile before editing.

## Verification

`npm test` builds and runs browser tests using Microsoft Edge. With `npm start` running, `node scripts/benchmark.mjs` measures isolated networks. `node scripts/install-check.mjs` opens a temporary Edge profile, installs the test app, checks standalone offline reopening and removes its test installation. Use an isolated test environment for installation checks.
