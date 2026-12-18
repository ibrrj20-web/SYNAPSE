// Called only with a newly initialized disposable local instance.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

export async function runSuite(db) {
  const sql = path => readFileSync(new URL(path, import.meta.url), 'utf8')
  const migration = sql('../migrations/20261218000100_synapse_foundation.sql')

  async function rejected(script, code) {
    try {
      await assert.rejects(db.exec(script), {code})
    } finally {
      await db.exec('rollback')
    }
  }
  console.log((await db.query('select version()')).rows[0])
  // Mock only the Auth surface used by this migration in a fresh local database.
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.jwt() returns jsonb language sql stable security invoker set search_path=''
      as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
    create function auth.uid() returns uuid language sql stable security invoker set search_path=''
      as $$ select (auth.jwt()->>'sub')::uuid $$;
    grant usage on schema auth to authenticated,anon;
    insert into auth.users values
      ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
  `)
  const preflight = async () => (await db.query(sql('../preflight.sql'))).rows[0]
  assert.equal((await preflight()).namespace_collision, null)
  await db.exec('create role test_group; grant pg_write_all_data to test_group; grant test_group to authenticated')
  assert.equal((await preflight()).unsafe_api_role, true)
  await rejected(migration, 'P0001')
  await db.exec('revoke test_group from authenticated')
  assert.equal((await preflight()).unsafe_api_role, false)
  console.log('Unsafe inherited privileges refused')
  assert.match(migration,/commit;\s*$/)
  await rejected(migration.replace(/commit;\s*$/, 'select 1/0; commit;'), '22012')
  assert.equal((await preflight()).namespace_collision, null)
  console.log('Forced failure just before commit rolled back entire schema')
  await db.exec(migration)
  assert.equal((await preflight()).namespace_collision, 'synapse')
  await rejected(migration, '42P06')
  console.log('Reapplying rejected on schema collision')
  const checks = (await db.query(sql('../verify.sql'))).rows
  assert.equal(checks.length, 6)
  for (const {name, review_using, ...flags} of checks) {
    assert.ok(review_using.includes('auth.uid()') && review_using.includes('is_anonymous'))
    for (const [flag, value] of Object.entries(flags)) assert.equal(value, true, name+' '+flag)
    console.log(name, 'verified')
  }
  const result = await db.exec(sql('security.sql'))
  assert.ok(result.some(r => r.rows.some(row => row.result?.startsWith('PASS:'))))
  for (const {name} of checks) {
    assert.match(name,/^[a-z_]+$/)
    assert.equal((await db.query('select count(*)::int as n from synapse.'+name)).rows[0].n,0)
  }
  console.log('Security assertions passed. All six tables empty after rollback.')
}
