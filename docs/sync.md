# عصب · Phase 8.4

## Data and trust boundary

One account has one current cloud memory. A single JSONB revision keeps hierarchy, positions, books, learning states and purposes, synapses and explanations, formatted notebooks and drafts, and ordered weekly activities with local times and neuron links together. Removing an item removes it from the next accepted revision. Viewport, schedule widget visibility, recovery history and exports stay on each device. Sync sends the entire memory over HTTPS. The database can read its contents. There is no end-to-end encryption or cloud version history.

The six Phase 8.2 tables stay intact and unused by this MVP. The migration refuses to proceed if synapse.memories contains data. It reuses the existing notebook validator. Do not run a parallel normalized writer. Large memories must fit one hosted request and response.

Only an authenticated session can call public.asb_sync. The private non-login writer checks the expected owner against the verified PostgREST subject, role and anonymous flag. Forced row security repeats the ownership condition. Keep asb_private off the exposed schema list. No application role gets direct table permissions. Do not add an RPC that can set arbitrary request claims or execute SQL.

## Sync behavior

- Sync now reads first. A null proposed payload only reads. The first upload requires a missing row. Later writes must match the reviewed revision. Stale requests fail with SQLSTATE 40001.
- An explicit confirmation pairs this browser memory to the project and account. Pairing is reserved before sending the first write and can persist after an interrupted upload. Retry from the same account. A matching response can establish the baseline without another upload.
- A local digest and the last accepted cloud revision distinguish offline changes from remote changes. If both changed, select one full copy. Before replacing local data, the previous memory is verified as a restore point in the same IndexedDB transaction. Choosing the local version in a conflict first preserves the cloud copy locally. Failures stop the replacement. After an uncertain network result, run Sync now again.
- Local restores retain the pairing and discard the comparison baseline. Portable exports omit account identifiers. Anyone using this browser profile still has local access after sign-out. Use separate profiles for separate accounts.

## Installing on a separate Supabase project

These steps assume the [Phase 8.2 foundation](../supabase/migrations/20261218000100_synapse_foundation.sql) is installed. Both migrations are already installed on the production project. Do not repeat them there.

1. In the intended project's Supabase SQL Editor as postgres, run the complete [migration](../supabase/migrations/20261219000100_memory_sync.sql) once. It creates a private schema, writer role, snapshot table and RPC atomically. No fixtures, existing memory uploads or Auth settings changes are included.
2. Run [verification](../supabase/verify_sync.sql) separately. Expect one row with six true values. Stop if any check fails. If migration failed, roll back any open transaction and investigate the first error before retrying. If commit status is uncertain, check verification first. Never drop the schema or clear local data to retry.
3. Confirm the hosted RPC through two isolated profiles using a test account and synthetic memory. Upload on one and download on the other. Confirm a linked activity and notebook survive. Edit independently and check that sync asks which copy to keep. Verify the paired profile refuses sync with another account. Keep real user data out of this check.
4. Only after hosted verification proceed with deployment. To pause access after installation, an administrator can revoke EXECUTE on both public.asb_sync(uuid,uuid,jsonb) and asb_private.exchange(uuid,uuid,jsonb) from authenticated while preserving stored rows.

## Local checks

Run `npm test` to build and run the Playwright suite. The two-profile test in [account.spec.ts](../tests/account.spec.ts) mocks authentication and the sync API. Hosted test accounts, fixtures and project-specific setup scripts stay outside this release.
