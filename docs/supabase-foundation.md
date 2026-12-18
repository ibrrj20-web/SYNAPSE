# Phase 8.1 · Supabase foundation and proposed schema

## Implemented boundary

The local canvas remains authoritative. No remote schema, migrations, sign-in, sync, query, telemetry or upload was created. The release app does not import [the optional module](../src/supabase.ts). Keeping it outside the entry graph also keeps the SDK and project configuration out of production shell caching. The local production server retains its same-origin content security policy. A future network phase needs explicit approval and a narrow review of allowed destinations.

Install with `npm ci`. For a new checkout, copy [.env.example](../.env.example) to `.env.local`, fill in the hosted project HTTPS origin and publishable key, then restart Vite. The local app works without these settings. Treat all VITE_ values as public. Keep privileged credentials and database passwords out of frontend configuration. See [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys).

`getSupabaseClient()` constructs one optional typed client on demand. It returns null for absent or unsupported configuration or a construction failure. It accepts hosted *.supabase.co project origins and modern publishable keys. A constructed client says nothing about remote availability, credential validity or authorization. No health probe runs. Client-side session persistence, refresh and URL processing are disabled for this dormant client. Remote Auth settings remain untouched. See [client options](https://supabase.com/docs/reference/javascript/initializing). The database type has no queryable relations. Replace it with generated types after approval and schema deployment.

## Verification and limits

The pre-change checkpoint is `062d712`. The original v1.0.0 tag still references `fcec5a7`. The npm lockfile pins @supabase/supabase-js 2.120.1. The ignored .env.local holds only the supplied URL and publishable key. Git tracks the placeholder template. No edits to App.tsx, startup, storage, notebooks, manifest, worker or server are needed for this boundary.

Run `npm test` for the build and the full suite, or `npx playwright test tests/supabase.spec.ts` after building for the three [foundation checks](../tests/supabase.spec.ts). They cover rejected configuration, Vite construction with synthetic settings, singleton identity, no initial session or local credential storage, absence of project settings in production JS, external request detection, and an offline IndexedDB edit across reloads. No remote test account or project is required.

The local Vite configuration also constructed the SDK with fetch disabled. A separate in-memory Vite build with environment files disabled produced byte-identical application assets. This verifies the local boundary only. Remote key acceptance, project availability, authentication, server policies and replication remain untested.

The first HTTP-based privacy test saw a Kaspersky script request. On this machine both development and production loopback responses as received by Edge contained a script absent from the compiled HTML. The test serves the exact compiled HTML to navigation and cache installation, blocks all external destinations and checks for attempted requests. This isolates application behavior. It cannot guarantee the behavior of other software modifying browser traffic.

## Existing local contract

- [IndexedDB](../src/database.ts) database SYNAPSE v1 stores the validated JSON snapshot at memory/current with a random revision, savedAt, daily marker and restore-point sequence. Writes compare revision and original raw data transactionally. The sequence orders restore points and cannot serve as a sync cursor.
- memory/status controls migration activation, memory/migration holds verified originals and normalized data, and memory/export records a verified export. The points store retains up to seven full local snapshots. Legacy LocalStorage records, the activation marker and [session recovery journal](../src/session.ts) have distinct recovery roles.
- [The snapshot](../src/storage.ts) holds neurons, optional viewport, optional Synapses and optional entries. IDs are nonempty strings including legacy values. Parent IDs encode the hierarchy. Learning state and purpose are optional neuron fields. Synapse pairs are unique ignoring direction. Free cycles are valid.
- [Notebook entries](../src/entries.ts) use structured ProseMirror documents. Draft status must agree with an empty trimmed document. Entry order is the array order. Current saves, exports and restores validate the whole graph. Preserve those checks at every future import boundary.

## Proposal for review only

Use one private memory per consenting account initially. Keep a memory ID in every key so that a separately restored memory can be staged without mixing two graphs. Never silently associate an existing local canvas with a signed-in account.

| Relation | Proposed columns and constraints |
|---|---|
| memories | owner_id uuid references auth.users, memory_id uuid, schema_version integer, revision bigint, created_at timestamptz. Primary key (owner_id, memory_id). Serialize writes under this row lock. |
| neurons | id text, parent_id text nullable, kind text, name text, author text nullable, x and y double precision, collapsed boolean, learning_state text nullable, purpose text nullable, order_index bigint. Require finite positions. Index parent_id within a memory. |
| synapses | id text, source_id text, target_id text, explanation text nullable, order_index bigint. Two neuron references. Reject self-links. Unique live unordered endpoint pair using least and greatest with deterministic C collation. Index both endpoint lookups. |
| notebook_entries | id text, node_id text, section text, title text, source text, pages text, body jsonb, draft boolean, created_at and updated_at timestamptz, order_index bigint. Index by memory, node, section and order. Preserve document array order and original ISO timestamp strings if exact lexical round trips are required. |
| change_batches | revision bigint, operation_id uuid, device_id uuid, committed_at timestamptz, request_digest text, changes jsonb. Primary key within memory by revision, unique operation_id within memory. Record affected IDs, entity kinds, versions and deletion flags. Avoid recording notebook text in logs. |
| device_cursors | device_id uuid, acknowledged_revision bigint, last_seen_at timestamptz, retired_at timestamptz nullable. Track safe tombstone retention and forced rebootstrap for retired clients. |

All child tables carry (owner_id, memory_id) and reference memories on both fields. Content primary keys are (owner_id, memory_id, id). Each content row also carries server-controlled row_version bigint, changed_at timestamptz and deleted_at timestamptz nullable. Every parent, node and endpoint reference uses the full scoped key. Use restrict semantics for physical deletion. Require nonempty IDs. Preserve names, Unicode, optional fields and stable identities. For an unsupported legacy value, fail the import with a record-specific error and leave the source intact.

- Only root has a null parent. Other kinds are book, level, subdiscipline and free. Books require an author field. Under the memory lock check the final live graph for missing or deleted parents and cycles using a recursive ancestry query. Reject a batch on any violation.
- Allowed learning states are unspecified, learning, planned, completed and deferred. Preserve null separately from explicit unspecified. Store the purpose alongside the neuron. Keep viewport per device. Sync positions and collapse state only after consent.
- Allowed notebook sections are quotations, explanations, summaries and ideas. Validate the closed document grammar, allowed marks and draft invariant on both sides. Store raw structured JSON without HTML conversion. Keep a global order per entity array and reconstruct deterministically by order_index then ID. Treat concurrent reorders as conflicts.
- All content validation is server-enforced within a transaction. A valid client is never the only protection.

## Ownership and Row Level Security

Enable and force RLS on all relations. Revoke anonymous access and default public grants. For authenticated reads use an owner predicate such as `(select auth.uid()) = owner_id`. Apply the same predicate to old rows through USING and new rows through WITH CHECK on authorized writes. Derive owner on the server, reject missing identity and forbid changes of owner or memory. See [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

Expose writes only through reviewed atomic operations. Revoke direct content writes and public function execution. If elevated functions are needed, grant execution only to authenticated users, use a dedicated non-owner role without BYPASSRLS, explicitly scoped RLS policies for that role, a fixed empty search path and fully qualified names. Check the caller inside every operation. Restrict change history and cursors to the same owner. Test signed-out access, owner spoofing, cross-owner references, two unrelated accounts, stale operations and access after account changes before enabling any transfer.

## Proposed offline protocol

1. Require opt-in, a verified independent export and a local restore point before first pairing. Show source and destination counts. If both contain data, pause for review. Never replace or upload on sign-in.
2. In a future versioned IndexedDB upgrade create separate outbox, sync state and conflict stores. Keep the existing local snapshot format and backups portable. Atomically commit each local edit and its outbox operation with expected row versions, base values, owner, memory, device and unique operation ID. Keep local-only work independent of network failure.
3. Submit ordered batches when online and authorized. Lock the memory, validate identity, schema, expected versions and graph, then increment its revision and commit rows, tombstones and change batch together. A replay with the same operation ID and digest returns the prior result. Reject mismatched replays. Keep deduplication receipts beyond change-log compaction. Retry transient failures with bounded backoff. Pause on identity or authorization errors.
4. Pull a consistent snapshot of changed rows and tombstones through a fixed high-water revision. Never advance beyond changes actually applied. Validate the resulting graph locally and commit it with the cursor and acknowledged outbox changes under the existing stale-tab guard. Keep pending edits if storage fails. Account changes must isolate queues and cached data.
5. Compare base, local and remote versions. Merge only demonstrably disjoint edits, then revalidate. Preserve both variants for overlapping text, reordered entries, reparenting or edit-versus-delete conflicts. Require explicit resolution and retry against the latest version. Device wall clocks never decide winners.
6. A subtree deletion checks for newly added or edited descendants and marks descendants, entries and incident Synapses deleted atomically. Deleting a Synapse affects only that row. Propagate tombstones until active devices acknowledge them and the retention window expires. Force a verified full rescan for expired cursors, retaining unsubmitted work. Prevent stale devices from resurrecting deleted IDs.
7. Keep restore points, migration copies, device credentials and temporary interaction state local. Pause sync on a backup replacement. Require explicit review before rebinding or publishing restored content. Maintain distinct indicators for local durability and future remote acknowledgement.

## Approval gates

Review account binding, encryption requirements, retention and deletion policy, conflict UI and data residency before deploying any schema. RLS controls access and does not provide end-to-end encryption. Validate a future implementation in an isolated project with synthetic data before offering opt-in sync.
