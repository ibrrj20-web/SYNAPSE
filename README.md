# عصب

**[Open عصب on Vercel](https://asab-canvas-rho.vercel.app/)** · [الدليل العربي](GUIDE-AR.md) · [Sync and security](docs/sync.md)

عصب (formerly SYNAPSE) is a personal, local-first learning canvas in Arabic and English. Start with an empty canvas, build branches, connect ideas with synapses and keep a formatted notebook for each neuron. Learning Rhythm links your weekly activities to the canvas. The compass and search help you return to subjects you are studying.

Version **1.1.0** adds optional email accounts, manual cross-device sync, weekly schedules and one-step backup restoration. The app remains usable offline without an account. Existing SYNAPSE database identifiers and portable backups remain compatible.

## Use your memory on another device

1. On the device with your knowledge, wait for **Saved locally**. Open **Account → Sync now**. Check the account and counts. Choose **Upload this memory** if the cloud has no copy.
2. On a new device, open [عصب](https://asab-canvas-rho.vercel.app/), sign in with the same account and select **Sync now**. If the device is empty and the cloud counts match, choose **Replace device with cloud**.
3. Sync manually after editing or reconnecting. Signing in alone never uploads data. If both copies changed, review them before choosing the complete version to keep. The other copy is saved in local Restore Points. There is no automatic merge.

Sync includes positions, branches, synapses, book information, purposes, learning states, notebooks, drafts and ordered weekly activities. The viewport, schedule widget visibility, backups and restore points stay on each device. The cloud holds one current snapshot per account. It is readable by the database and is not end-to-end encrypted.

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

In Edge or Chrome, use the address bar install action or the browser's Apps menu. Launch عصب from the installed apps list. Wait for the initial shell to cache, then verify reopening while offline before relying on it. Installation may be unavailable under browser policy. The installed app can reopen without the local server while the shell remains cached. Restart the server at the same address for first load, recovery of missing assets or updates.

To update, verify a backup, stop the local server, rebuild and restart. Reopen online at the same address. Finish editing, close other عصب windows and choose **Update & reopen** on the canvas. Pending saves flush first. Closing all windows can also let a waiting version activate. The production worker caches only packaged files, including lazy notebook and backup code. Cache versioning uses the build hash independently of database schema version 1.

## Moving between origins by backup

The [development server](http://127.0.0.1:5173/), [local build](http://127.0.0.1:4180/) and [Vercel deployment](https://asab-canvas-rho.vercel.app/) each have separate IndexedDB storage. A new address or browser profile can open with an empty canvas. Keep the original profile intact. To move without sync, use a verified backup.

1. Export and verify at the source as described above. Keep the original profile intact.
2. At the destination open **Knowledge Memory → Restore Memory**. Select the source file and compare its date, size and counts.
3. Optionally export the destination memory for a separate backup. Keep the original file.
4. Choose **Replace memory** once. عصب saves and verifies a local restore point before replacing the memory in the same transaction. If verification fails, the transaction rolls back. There is no merge.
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

Clearing site data, losing a browser profile, private browsing cleanup or storage eviction can remove the database, local snapshots and offline assets together. Never clear site data to troubleshoot. Keep independent exports.

## Learning rhythm

The upper-right widget follows the device's local weekday. Use the pencil to choose a day and add activities. Only a title is required. Times use the local clock within one day. The arrows reorder activities independently of their times. Click a linked activity to expand its branch and center the neuron. Removing a neuron unlinks its activities without removing them.

The schedule is part of the same local memory, verified JSON exports and restore points. Replacing memory also replaces the schedule. Earlier backups with no schedule open with an empty week. The arrow beside today's name collapses the widget.

## Optional account

The person icon opens email sign-in, registration and password recovery. The canvas works offline without signing in. Each browser profile keeps one local memory per origin. Signing in, switching accounts or signing out leaves that memory and its backups in place and visible to anyone using that profile. Use separate browser profiles on shared devices.

Pairing locks sync on this browser memory to its Supabase project and account. Use a different browser profile for another account.

## Hosting and configuration

The [production release](https://asab-canvas-rho.vercel.app/) was deployed to Vercel from the compiled static files. A Git push alone does not update this deployment. For another deployment, build with the intended public settings and serve only the contents of `dist/` at the HTTPS site root. Keep credentials, exports and test artifacts outside the deployment. The [sync guide](docs/sync.md) covers the database prerequisites for a separate installation.

To enable accounts, set the hosted project URL and publishable key from `.env.example` in `.env.local` before building. Only publishable keys belong in the browser. Allow your exact app URL including its trailing slash in Supabase Auth redirect URLs (for example `http://127.0.0.1:4180/` for the local build). Open confirmation and reset emails in the browser profile that requested them. Sessions persist in this browser. Sign out while connected to end the current session.

## Recovery

- **Restore Points** lets you preview or export a snapshot before restoring. Routine snapshots retain the newest seven points. Pairing and sync replacements can temporarily retain additional points. Keep independent exports for long-term recovery.
- If saving fails, keep the tab open, download the unsaved copy, address storage or permission problems and retry. A pending session copy is best effort. Sudden termination before commit can lose edits.
- If another tab has newer data, preserve both versions. Export pending changes before reopening the saved version. Review differences manually.
- If startup is blocked, preserve recovery copies and originals. Raw diagnostic downloads differ from portable exports. Restore a verified portable export in a fresh profile and retain the original for investigation.
- An empty production view after switching addresses may indicate a different origin. Return to the exact original address and profile before editing.

## Verification

`npm test` builds and runs browser tests using Microsoft Edge. With `npm start` running, `node scripts/benchmark.mjs` measures isolated networks. `node scripts/install-check.mjs` opens a temporary Edge profile, installs the test app, checks standalone offline reopening and removes its test installation. Use an isolated test environment for installation checks.
