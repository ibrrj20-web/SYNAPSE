// Disposable, single-session WASM PostgreSQL only. No connection strings or network access.
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { runSuite } from './suite.mjs'

const dir = process.env.SYNAPSE_TEST_PG
if (!dir) throw Error('Set SYNAPSE_TEST_PG to the temporary npm prefix in the runbook.')
const { PGlite } = createRequire(join(dir, 'runner.cjs'))('@electric-sql/pglite')
const db = new PGlite()
try {
  await runSuite(db)
} catch (e) {
  console.error(e.message, e.code, e.where, e.detail)
  process.exitCode = 1
} finally {
  await db.close()
}
