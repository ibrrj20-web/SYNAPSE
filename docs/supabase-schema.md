# SYNAPSE 8.2 · Database design and manual runbook

**Preparation only. No remote execution is authorized.** The dashboard incident is a stop condition. Wait for explicit approval and confirmation that service has recovered for the relevant project and region before running **any** remote query, including the read-only checks. Do not run a linked CLI push, deployment job or automatic migration. This package changes no app code.

## Package

| File | Purpose |
|---|---|
| [Preflight](../supabase/preflight.sql) | Single read-only catalog query. Does not inspect personal records. |
| [20261218000100](../supabase/migrations/20261218000100_synapse_foundation.sql) | One transaction creating a new schema, six tables, indexes, checks, triggers, grants and RLS. |
| [Verification](../supabase/verify.sql) | Single read-only query reporting the expected six tables, policies and effective permissions. |
| [Security tests](../supabase/tests/security.sql) | Transaction with two synthetic identities and a final rollback. Disposable test environments only. |
| [Local runner](../supabase/tests/local.mjs) | Starts a fresh in-memory PostgreSQL WASM instance and mocks the minimum Auth catalog and JWT helpers. |

The version is recorded in the filename and schema comment. Keep this migration immutable after acceptance. The SQL Editor does not run the CLI migration workflow. Record the project, version, operator, time and verification outcome separately. Reconcile migration history before using CLI workflows in a future phase. Never write directly into Supabase migration history to silence a mismatch.

## Local contract and mapping

Reviewed [Phase 8.1](supabase-foundation.md), [IndexedDB](../src/database.ts), [serialization](../src/session.ts), [record validation](../src/storage.ts), [ProseMirror grammar](../src/entries.ts) and [portable backup](../src/backup.ts). IndexedDB SYNAPSE v1 remains authoritative. The current snapshot, raw revision comparison, session journal, legacy migration originals, verified export receipt and seven restore points remain local. The local restore-point sequence cannot be used as a server revision. The viewport remains device-local. The SQL defines no data transfer and assigns no account to the existing canvas.

| Relation | Storage and invariants |
|---|---|
| synapse.memories | Composite key (owner_id, memory_id). Owner references auth.users with restricted deletion. Includes schema version, protocol revision, graph write counter, creation and soft deletion timestamps. Multiple independent memories are possible. Future pairing must require consent. |
| synapse.neurons | ID, parent, kind, name, author, finite double precision coordinates, collapse flag, optional learning state and purpose. Root iff parent is null. Books require an author field. States preserve null separately from unspecified, learning, planned, completed and deferred. |
| synapse.synapses | Stable ID, two scoped neuron IDs and optional explanation. Live unordered pairs are unique in C collation. Self-links are rejected. Synapse cycles are valid and do not affect hierarchy. |
| synapse.notebook_entries | Stable ID, scoped neuron ID, title, source, pages, timestamps, draft, body and section. Quotations, explanations, summaries and ideas retain their local codes. JSONB preserves nested structured content and ordering of arrays. The validator permits heading, paragraph, bullet, numbered, item and text nodes with strong and italic marks, and checks blank text against the draft flag. |
| synapse.device_cursors | Scoped device UUID, monotonic acknowledged revision bounded by the memory revision, seen and retirement times. Retired device rows cannot advance. |
| synapse.change_batches | Per-memory revision key, unique operation UUID per memory, registered device, SHA-256 digest format, commit timestamp and a nonempty list of scoped entity IDs, versions and tombstone flags. Each item must match a row in that memory at insertion. No note bodies in this metadata. |

Entity IDs are nonempty text with deterministic collation, including historical non-UUID values. Every content table uses (owner_id, memory_id, id). Parent, endpoint, notebook and device references include both owner and memory. The same ID can occur in two memories without creating a link between them. Indexes cover children, both edge endpoints, notebook lookup by neuron and section, live order, device acknowledgements, operation deduplication and batch history.

To reconstruct a snapshot in a later approved phase, map type to kind, position.x/y to x/y, camelCase fields to their SQL equivalents and each original array index to order_index. Read live rows in that order. Preserve original source and target orientation. Omit optional SQL nulls when encoding local records. A live order index is unique within each content array. A future reorder must use temporary free indexes in a transaction to avoid immediate uniqueness collisions.

Timestamp columns preserve instants, while ISO formatting and offset spelling can normalize. JSONB may change object key order. Rebuild and validate the local snapshot and calculate a new export checksum. Preserve the original export separately. PostgreSQL text, index size limits and recursive document validation may reject pathological legacy values. A future importer must fail safely with specific diagnostics and preserve originals.

## Integrity and security decisions

- The new schema is named synapse. Leave it outside the Data API exposed schema list. No changes to public tables, Auth settings, application credentials, publication membership or global grants. The schema references auth.users without creating or editing users.
- Enable and force RLS on each table. The authenticated role has schema usage and table SELECT only. Each policy requires matching auth.uid() and a boolean is_anonymous claim equal to false. Missing claims, Auth guest sessions and missing user IDs fail closed. Related rows require a visible live memory. Content tombstones are excluded from client reads. Device and batch metadata remain owner-readable for live memories.
- Explicitly revoke schema, table and function privileges from PUBLIC, anon, authenticated and service_role before granting limited reads. No client insert, update, delete, truncate or write RPC exists. No client can initiate deletion, batch publication or cursor advancement. All five functions are security invoker with fixed empty search paths and qualified application objects. All client EXECUTE grants are revoked. The migration aborts on unexpected object grants.
- Trusted SQL administrators and roles with sufficient privileges and BYPASSRLS remain privileged. FORCE RLS does not constrain superusers. RLS does not encrypt data. Never place privileged credentials or direct database access in the browser. Policies rely on the Supabase gateway to establish trustworthy JWT claims. The role simulation in the tests is administrative test code only.
- Every content insert or update touches the memory row first through a trigger. This serializes competing graph writes or forces a transaction retry under stronger isolation. Metadata changes update that same row. The graph_epoch value is an internal counter. Server-maintained row_version starts at one and increments on updates. An AFTER trigger walks parent IDs with a recursive UNION, including multi-row changes, and rejects loops. Foreign keys and live-endpoint checks reject missing and deleted dependencies.
- Deletion is designed as a trusted future transaction. Verify owner and expected versions, lock the memory, mark affected edges and entries first, then dependent neurons from leaves upward, then the root. A memory can be marked deleted only after no live neurons remain. Content tombstones cannot be edited or silently revived. Deleting only an edge has no effect on its endpoints. No physical purge, automatic cascade, user deletion workflow or tombstone expiry is scheduled.
- No sync implementation exists. A future authorized operation must bind ownership to the authenticated identity, lock the memory, validate stale revisions and operation digests, atomically apply changes, advance revision and write batch metadata. Administrative fixture writes alone do not produce a change log. A future phase must address replay receipts, conflict review, device retirement, offline recovery, and retention before any write privileges are considered. Do not give the browser direct DML rights.

See [Supabase RLS and anonymous users](https://supabase.com/docs/guides/database/postgres/row-level-security), [function security](https://supabase.com/docs/guides/database/functions) and [PostgreSQL privileged-role exceptions](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).

## Manual SQL Editor execution after approval and incident clearance

1. Check [Supabase status](https://status.supabase.com/) and the project dashboard. Confirm the incident has cleared and the project is healthy. Record explicit approval for the intended target. Keep a verified, independent SYNAPSE JSON export locally. Confirm a recovery path for the target database. Never paste a personal export or credentials into SQL Editor.
2. Rehearse on a separate disposable Supabase project first. Use two existing synthetic permanent test accounts. If unavailable, keep the tests local until an isolated environment is authorized. Never substitute real account IDs or create test records in the personal project.
3. In the Dashboard select the approved project, confirm its reference and open **SQL Editor → New query**. Use the primary database and postgres role. Paste the entire preflight file in a fresh query, clear any partial selection and click **Run**. Repeat the preflight separately on each intended destination. See [Supabase database tools](https://supabase.com/docs/guides/database/overview).
4. Require postgres, PostgreSQL 15+ with UTF8, primary, session read-only off, admin bypass, schema creation and user ID references permitted. Require a null namespace_collision, populated Auth table and function names, required roles present, both functions executable and Auth schema usage. Unsafe API role and both inheritance flags must be false. Review any public name overlaps, customized default ACLs and existing automation. Stop on ambiguity, unsupported configuration or an existing synapse schema.
5. In a new query paste the entire versioned migration from BEGIN through COMMIT. Run once as one selection. Do not split statements or repeat on a timeout. No personal data or placeholders are required in this file.
6. In another query run the entire verification file. Require all six names and true in every boolean column. Inspect review_using for owner matching, explicit non-anonymous status, live memory checks and appropriate soft-delete filtering. Stop on null, false or unexpected expressions.
7. **Disposable test project only.** Confirm the six tables are empty, then open a new query containing the security test. Substitute only the two UUID settings at the top with the two different synthetic Auth IDs. Run the entire file including ROLLBACK as postgres. Require no error and a completed assertion result. Confirm zero test rows afterward using the Table Editor in the test project. Never run individual fragments or replace ROLLBACK with COMMIT.
8. After successful rehearsal and separate approval for the intended project, repeat steps 3–6 there. Do not run the fixture script on that project. Record verification and stop. Do not expose the schema, change Auth settings, connect the app or enable sync.

## Recovery

- On an error before COMMIT, the transaction cannot commit successfully. Issue `ROLLBACK;` in the same session if still active or close that session. Inspect the original error and rerun only the read-only preflight after service stability is confirmed.
- On timeout or connection loss the outcome may be unknown. Check for a remaining active migration with the project administrator. If the schema exists, inspect the version and verification output before considering any retry. A collision intentionally aborts rather than reusing objects.
- If the namespace is absent after confirmed rollback, resolve the precondition and repeat a full approved rehearsal. Do not weaken grants or bypass role checks. If the namespace exists with a different version, unexpected access or incomplete checks, leave it untouched, suspend rollout and prepare a reviewed corrective migration. Avoid destructive down scripts. Escalate any suspected corruption to the database administrator using a verified backup in an isolated recovery environment.
- A security-test failure also aborts its transaction. Roll back in the same session or discard the disposable environment. No recovery step requires clearing browser storage, removing a local canvas or importing user knowledge.

## Repeatable local tests

The tests use disposable runtimes outside the application workspace. Run these PowerShell commands from the repository root with Node and npm. Only the runtime install requires package registry access. It uses a separate temporary prefix and does not modify the application dependencies.

```powershell
$env:SYNAPSE_TEST_PG = Join-Path ([IO.Path]::GetTempPath()) ("synapse-pg-" + [guid]::NewGuid())
npm install --prefix $env:SYNAPSE_TEST_PG --no-save --no-audit --no-fund --ignore-scripts @electric-sql/pglite@0.6.3
node supabase/tests/local.mjs
```

Verified locally on PostgreSQL 19.0 via PGlite 0.6.3 with mock roles, two UUIDs and mock auth.uid()/auth.jwt(). The runner checked preflight before and after creation, injected a failure immediately before commit, confirmed full rollback, applied the unmodified migration, confirmed replay rejection, checked all six tables and ran the fixture script. All six tables were empty after rollback.

## Final local security review

The migration is still a draft, so the fixes are in the original unapplied file. No remote schema version has been applied. Changes following the original review include the following.

- Preflight, the migration and verification check indirect membership in privileged roles. A synthetic group with [PostgreSQL write-all privileges](https://www.postgresql.org/docs/17/predefined-roles.html) proved that the migration aborts before installation. The migration checks access to Auth helpers and effective client privileges. Verification now checks helper names and owners, exact search paths, table owners, expected indexes and scoped restrictive foreign keys. Always read the returned RLS expressions too. Catalog counts alone cannot prove semantic equivalence.
- Reject duplicate entity and ID pairs in one change batch. Check attempts to move existing records between owners and memories. Both readers now check legacy text IDs, a nested book, purpose, position, learning state, collapse, directed Synapse endpoints, explanation, all four notebook sections, draft flag, marks, mixed text, timestamps and entry ordering. The fixtures are synthetic. Existing user records have never been read or imported.
- A cursor update already locks the cursor before its trigger. The earlier batch path could take the opposite order by requesting a conflicting cursor lock after the memory lock. Metadata now writes the shared memory counter and reads the active device without an extra locking query. The device FK remains in force. Retiring a device and inserting a batch serialize on the same memory as graph edits.
- For future writers, lock the scoped memory first, then child rows in deterministic key order. Use one transaction per logical change. Concurrent administrative writes can still deadlock or encounter serialization failures. On SQLSTATE 40001 or 40P01 retry the full transaction from a fresh snapshot with bounded backoff and renewed ownership and version checks. Never blindly retry a constraint violation. See [PostgreSQL transaction isolation](https://www.postgresql.org/docs/17/transaction-iso.html).
- The application regression run passed all 59 tests with TypeScript and Vite. No changes to frontend code, service worker, local storage, app dependencies or Supabase configuration were required.

### Native PostgreSQL checks

The [native runner](../supabase/tests/native.mjs) runs the same [shared suite](../supabase/tests/suite.mjs) plus overlapping transactions. Use an isolated Windows x64 machine with port 55482 free. The runner creates a new temporary cluster, generates a disposable password, removes its temporary password file after initialization, verifies the data directory and binds PostgreSQL to 127.0.0.1. It stops the server after testing. The temporary cluster contains synthetic fixtures only and can be discarded after shutdown. Run each version sequentially.

```powershell
foreach ($version in @('15.20.0-beta.19', '17.12.0-beta.19')) {
  $env:SYNAPSE_NATIVE_PG = Join-Path ([IO.Path]::GetTempPath()) ("synapse-native-" + [guid]::NewGuid())
  npm install --prefix $env:SYNAPSE_NATIVE_PG --ignore-scripts --no-fund --no-audit --no-save "@embedded-postgres/windows-x64@$version" pg@8
  if ($LASTEXITCODE) { throw 'Test dependency installation failed' }
  node supabase/tests/native.mjs
  if ($LASTEXITCODE) { throw 'PostgreSQL tests failed' }
}
```

The native tests on PostgreSQL 15.20 and 17.12 use two writers and an observer. The observer verifies a blocking lock before the first transaction commits. The six cases per version produced these outcomes for the second transaction.

| Overlap | Read committed | Repeatable read |
|---|---|---|
| Inverse reparenting would create a cycle | 23514 | 40001 |
| New link references a concurrently deleted target | 23503 | 40001 |
| Batch references a concurrently retired device | 23514 | 40001 |

These controlled interleavings do not cover every order, crash or failover. Hosted role inheritance, schema grants, actual JWT claims including is_anonymous, Auth helper behavior, PostgREST exposure, connection pooling, provider-specific defaults and recovery during the incident remain unverified. Before remote testing, confirm service recovery and obtain approval. Repeat the isolated rehearsal with real test accounts and verify the gateway denies direct mutations. No remote SQL, Auth changes or data transfer occurred.
