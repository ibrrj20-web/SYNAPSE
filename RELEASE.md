# SYNAPSE v1.0.0 verification

Pre-release checkpoint `b45234f`. The repository already declared package version 1.0.0 before Phase 7. The Git release tag records acceptance. Local installation and migration instructions are in [README](README.md) and [دليل الاستخدام](GUIDE-AR.md).

## Release checks

Final `npm test` passed 56 of 56 tests in 1.1 minutes across four workers, including the original 48, a full cross-profile offline journey, six responsive cases and a controlled update. The first combined run passed 55. An ambiguous status selector matched both the save and connection indicators. Scoping the assertion to the connection hint fixed the test while retaining both accessible announcements.

- Verified empty startup, creation, branches, dragging, collapse and deletion, free connections and explanations, touch controls, keyboard editing, Arabic and English formatting across notebook sections, draft protection, purposes, state symbols and colors, search, Compass and hidden results.
- Verified legacy migration, interrupted and failed imports, invalid data, blocked storage, quota failure, concurrent tabs, server restart, export integrity, restoration to a fresh profile, stable IDs, rollback and retention of restore points. Live profile access was unavailable. Tests used isolated profiles and synthetic data only.
- The responsive suite used widths 375, 390, 768, 1024, 1440 and 1920. Browser touch emulation and a reduced viewport approximated a software keyboard. No physical mobile devices, screen readers, Safari or Firefox were tested. Screen-reader semantics and focus were reviewed through markup and browser automation.
- A real standalone Edge window in a temporary desktop profile passed installation, two standalone launches, offline notebook writing and offline reopening with the saved text. The first headless launch attempt timed out. The final check used headed Edge with standalone mode selected and networking disabled through the browser. The separate offline journey covered branch expansion, JSON download, verification, replacement, stable data and reopening. OS reboot and long-term cache eviction were outside the tests.
- A replacement service worker with a distinct shell version waited during notebook editing and declined activation while another window was open. User-triggered activation after closing the second window preserved the saved snapshot. The new shell reopened offline. The test changed the worker version while keeping the database and application schema unchanged.
- TypeScript and the Vite production build passed. Main JS 345.88 kB, renderer 217.47 kB, lazy notebook 177.43 kB and lazy memory panel 5.58 kB. The previous large-chunk warning is resolved. Rolldown warns that the React compiler runtime's "use no memo" directive may lose semantics. No related regression was observed. The test runner also warned about conflicting NO_COLOR and FORCE_COLOR flags.

## Performance

Windows, AMD Ryzen 7 3750H with Radeon Vega Mobile Gfx, 13.94 GiB OS-visible RAM, Edge 159.0.4402.55 headless, reduced motion, 1440 × 900, local production files. One fresh context per case, one observation per cell, no throttling configured. Each N-node tree has N−1 parent relationships, N Synapses and N mixed-language notebook entries. Expanded mounts all nodes at zoom 1, including offscreen nodes. Collapsed leaves the root visible. The benchmark ran after graph optimization and before removal of a temporary button in the update dialog.

All times are milliseconds. Heap is sampled JavaScript heap in MiB, excluding native and GPU memory.

| N | Tree | Load | Render | Pan | Zoom | Drag | Search | Compass | Notebook | Save | Export | Heap |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 50 | Collapsed | 189 | 187 | 444 | 123 | 175 | 47 | 246 | 408 | 172 | 305 | 5 |
| 50 | Expanded | 162 | 145 | 156 | 45 | 160 | 43 | 113 | 407 | 100 | 201 | 7 |
| 200 | Collapsed | 188 | 75 | 158 | 45 | 129 | 40 | 89 | 413 | 93 | 203 | 7 |
| 200 | Expanded | 220 | 270 | 171 | 52 | 223 | 55 | 243 | 428 | 188 | 270 | 16 |
| 500 | Collapsed | 236 | 87 | 172 | 48 | 147 | 45 | 119 | 379 | 121 | 323 | 11 |
| 500 | Expanded | 234 | 500 | 297 | 45 | 350 | 56 | 505 | 495 | 319 | 267 | 22 |
| 1000 | Collapsed | 292 | 99 | 196 | 39 | 181 | 39 | 201 | 405 | 163 | 279 | 19 |
| 1000 | Expanded | 356 | 1007 | 577 | 53 | 666 | 102 | 1255 | 615 | 486 | 396 | 41 |

Load measures seeded legacy memory through initial canvas mount. Render measures mount to expected node and branch counts plus two animation frames. Pan and drag include six mouse moves, zoom ends after a wheel action and scale check. Search measures a unique query after opening the panel. Save covers renaming through the saved state. Export ends at a completed download. Timings include automation overhead and frame waits. They are not frame rates or statistical averages. Expanded 1,000-node graphs can noticeably lag. Reuse of unchanged graph elements reduced the observed expanded drag from 1,100 to 666 ms between two runs. Other timings varied, including Compass activation.

The separate parallel storage test used 1,000 neurons, 1,500 Synapses, 3,000 entries and 150 drafts with the root collapsed. Migration to visible root took 1,245 ms, rename and save 428 ms and export with readback 582 ms for 1,773,191 bytes. [Raw rendering measurements](benchmark.json) · [Benchmark script](scripts/benchmark.mjs)

## Screenshots

![Application icon](public/icon-192.png)

[branches](screenshots/branches.png) · [collapsed](screenshots/collapsed.png) · [compass](screenshots/compass.png) · [desktop canvas](screenshots/desktop-canvas.png) · [desktop memory](screenshots/desktop-memory.png) · [desktop notebook](screenshots/desktop-notebook.png) · [global search](screenshots/global-search.png) · [knowledge memory](screenshots/knowledge-memory.png) · [learning details](screenshots/learning-details.png) · [learning states](screenshots/learning-states.png) · [mobile canvas](screenshots/mobile-canvas.png) · [mobile memory](screenshots/mobile-memory.png) · [mobile notebook](screenshots/mobile-notebook.png) · [nested](screenshots/nested.png) · [notebook empty](screenshots/notebook-empty.png) · [notebook explanations](screenshots/notebook-explanations.png) · [notebook personal](screenshots/notebook-personal.png) · [notebook quotations](screenshots/notebook-quotations.png) · [notebook summaries](screenshots/notebook-summaries.png) · [restoration preview](screenshots/restoration-preview.png) · [restore points](screenshots/restore-points.png) · [root](screenshots/root.png) · [synapse editor](screenshots/synapse-editor.png) · [synapses](screenshots/synapses.png)

The images use temporary fixtures. They contain no user knowledge.
