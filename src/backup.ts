import { decode, downloadJSON, type Snapshot } from './storage'

export const schemaVersion = 1
export function counts(data: Snapshot) {
  return { neurons: data.neurons.length, synapses: data.synapses?.length ?? 0, entries: data.entries?.length ?? 0 }
}
export function size(data: Snapshot) {
  const bytes = new TextEncoder().encode(JSON.stringify(data)).length
  return bytes < 1024 ? bytes + ' B' : bytes < 1048576 ? (bytes/1024).toFixed(1) + ' KB' : (bytes/1048576).toFixed(2) + ' MB'
}

// The checksum covers every field except itself, in the JSON order written by SYNAPSE.
export async function hash(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  const digest = await crypto.subtle.digest('SHA-256',bytes)
  return 'sha256:' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('')
}

export async function parseBackup(raw: string) {
  const value = JSON.parse(raw)
  if (value?.application !== 'SYNAPSE') throw Error('This is not a valid backup for عصب.')
  const { checksum, ...payload } = value
  if (payload.formatVersion !== 1 || payload.schemaVersion !== schemaVersion) throw Error('Unsupported backup or database version.')
  if (Object.keys(payload).length !== 6 || typeof payload.exportedAt !== 'string' ||
      !Number.isFinite(Date.parse(payload.exportedAt)) || JSON.stringify(payload.preferences) !== '{}') {
    throw Error('Unsupported backup metadata.')
  }
  if (await hash(payload) !== checksum) throw Error('Checksum mismatch. This file may be damaged.')
  const data = decode(JSON.stringify(payload.data))
  return { data, checksum: checksum as string, date: payload.exportedAt as string }
}

export async function exportFile(snapshot: Snapshot, prefix = 'SYNAPSE') {
  const now = new Date()
  // The viewport lives in data. There are no other persistent UI preferences yet.
  const payload = { application:'SYNAPSE', formatVersion:1, schemaVersion,
    exportedAt:now.toISOString(), preferences:{}, data:snapshot }
  const file = { ...payload, checksum:await hash(payload) }
  const verified = await parseBackup(JSON.stringify(file))
  const pad = (v:number) => String(v).padStart(2,'0')
  const date = [now.getFullYear(),pad(now.getMonth()+1),pad(now.getDate())].join('-')
  const clock = [now.getHours(),now.getMinutes(),now.getSeconds()].map(pad).join('')
  downloadJSON(file, prefix + '-' + date + '-' + clock + '.json')
  return verified
}
