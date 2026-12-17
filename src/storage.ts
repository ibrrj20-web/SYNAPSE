import { validateEntries, type Entry } from './entries'

export type Point = { x: number; y: number }
export const types = { free: 'Free item', book: 'Book', level: 'Level', subdiscipline: 'Subdiscipline' }
export type Details = { name: string; type: 'root' | keyof typeof types; author?: string }
export const learningStates = {
  unspecified: ['Unspecified', 'غير محدد'],
  learning: ['Currently Learning', 'أدرس حاليًا'],
  planned: ['Planned', 'أخطط لدراسته'],
  completed: ['Completed', 'أتممت دراسته'],
  deferred: ['Deferred', 'مؤجل']
} as const
export type Learning = { learningState?: keyof typeof learningStates; purpose?: string }
export type NeuronRecord = Details & {
  id: string; position: Point; parentId: string | null; collapsed: boolean
} & Learning
export type Synapse = { id: string; source: string; target: string; explanation?: string }
type Snapshot = { neurons: NeuronRecord[]; viewport?: Point & { zoom: number }; synapses?: Synapse[]; entries?: Entry[] }
const legacyKey = 'synapse.canvas.v1'
const key = 'synapse.canvas.v2'

function validPoint(p: Point) {
  return p && Number.isFinite(p.x) && Number.isFinite(p.y)
}

// A single parent ID encodes the edge. Every chain must terminate at a root.
function validate(nodes: NeuronRecord[], synapses: Synapse[] = [], entries?: Entry[]) {
  const byId = new Map(nodes.map(n => [n.id, n]))
  if (byId.size !== nodes.length) throw Error('Duplicate neuron')
  validateEntries(entries, byId)
  const checked = new Set<string>()
  for (const node of nodes) {
    if (!node || typeof node.type !== 'string' ||
        Object.keys(node).some(k => !['id','name','position','type','parentId','collapsed','author','learningState','purpose'].includes(k)) ||
        (node.learningState !== undefined && (typeof node.learningState !== 'string' || !Object.hasOwn(learningStates,node.learningState))) ||
        (node.purpose !== undefined && typeof node.purpose !== 'string') ||
        (node.author !== undefined && typeof node.author !== 'string') ||
        !node.id || typeof node.id !== 'string' || typeof node.name !== 'string' ||
        !validPoint(node.position) || typeof node.collapsed !== 'boolean' ||
        (node.type === 'book' && typeof node.author !== 'string') ||
        (node.type === 'root' ? node.parentId !== null :
          !Object.hasOwn(types, node.type) || typeof node.parentId !== 'string')) {
      throw Error('Invalid or incompatible neuron fields')
    }
    const path = new Set<string>()
    let current = node
    while (!checked.has(current.id) && current.parentId !== null) {
      if (path.has(current.id)) throw Error('Circular branch')
      path.add(current.id)
      const parent = byId.get(current.parentId)
      if (!parent) throw Error('Missing parent')
      current = parent
    }
    path.forEach(id => checked.add(id))
  }
  if (!Array.isArray(synapses)) throw Error('Invalid synapse list')
  const ids = new Set<string>()
  const pairs = new Set<string>()
  for (const link of synapses) {
    if (!link || typeof link.id !== 'string' || !link.id || ids.has(link.id) ||
        !byId.has(link.source) || !byId.has(link.target) || link.source === link.target ||
        (link.explanation !== undefined && typeof link.explanation !== 'string') ||
        Object.keys(link).some(k => !['id','source','target','explanation'].includes(k))) {
      throw Error('Invalid synapse or missing endpoint')
    }
    const pair = JSON.stringify([link.source, link.target].sort())
    if (pairs.has(pair)) throw Error('Duplicate synapse')
    ids.add(link.id)
    pairs.add(pair)
  }
}


type Originals = { v1: string | null; v2: string | null }
type Loaded = Snapshot & { originals?: Originals; failed?: string }

function parse(raw: string): Snapshot {
  const value = JSON.parse(raw)
  if (!Array.isArray(value?.neurons) || Object.keys(value).some(k => !['neurons','viewport','synapses','entries'].includes(k))) {
    throw Error('Unsupported canvas format')
  }
  const view = value.viewport
  if (view !== undefined && (!validPoint(view) || !Number.isFinite(view.zoom) || view.zoom <= 0)) {
    throw Error('Invalid viewport')
  }
  return value
}

function legacyShape(n: NeuronRecord) {
  return n && typeof n.id === 'string' && !!n.id && typeof n.name === 'string' &&
    validPoint(n.position) && Object.keys(n).every(k => ['id','name','position'].includes(k))
}

// Keep the exact strings. A failed or interrupted write must leave both inputs untouched.
function backup(originals: Originals) {
  const value = JSON.stringify(originals)
  const prefix = 'synapse.backup.pre-repair.'
  for (let i = 0; i < localStorage.length; i++) {
    const name = localStorage.key(i)
    if (name?.startsWith(prefix) && localStorage.getItem(name) === value) return
  }
  const name = prefix + crypto.randomUUID()
  localStorage.setItem(name, value)
  if (localStorage.getItem(name) !== value) throw Error('Backup verification failed')
}

function describe(error: unknown) {
  if (error instanceof SyntaxError) return 'Invalid saved JSON'
  if (error instanceof DOMException) return 'Browser storage error (' + error.name + ')'
  return error instanceof Error ? error.message : 'Storage unavailable'
}

export function loadCanvas(): Loaded {
  let originals: Originals | undefined
  try {
    const v2 = localStorage.getItem(key)
    const v1 = localStorage.getItem(legacyKey)
    originals = { v1, v2 }
    const raw = v2 ?? v1
    if (raw === null) return { neurons: [], originals }
    const snapshot = parse(raw)
    const { neurons } = snapshot
    // During a live upgrade the old in-memory nodes can be saved under the new key.
    // Match legacy records by ID against v1 before assigning root semantics.
    if (v2 === null || neurons.some(legacyShape)) {
      backup(originals)
      if (v1 === null) throw Error('Cannot confirm the parent of an untyped neuron')
      const legacy = parse(v1).neurons
      const ids = new Set(legacy.map(n => n.id))
      if (!legacy.every(legacyShape) || ids.size !== legacy.length) throw Error('Invalid Phase 1 canvas')
      snapshot.neurons = neurons.map(n => {
        if (!legacyShape(n)) return n
        if (!ids.has(n.id)) throw Error('Unrecognized untyped neuron')
        return { ...n, type: 'root', parentId: null, collapsed: false }
      })
    }
    validate(snapshot.neurons, snapshot.synapses, snapshot.entries)
    return { ...snapshot, originals }
  } catch (error) {
    return { neurons: [], originals, failed: describe(error) }
  }
}

export function saveCanvas(snapshot: Snapshot, expected: Originals): string | undefined {
  try {
    const next = JSON.stringify(snapshot)
    const parsed = parse(next)
    validate(parsed.neurons, parsed.synapses, parsed.entries)
    const current = localStorage.getItem(key)
    if (current !== expected.v2 || (current === null && localStorage.getItem(legacyKey) !== expected.v1)) {
      throw Error('Saved canvas changed in another tab')
    }
    if (next === current) return
    // Extend v2 lazily, verifying a byte-for-byte backup for each new collection.
    if (current !== null) {
      const previous = parse(current)
      // Absence means Unspecified. Back up before the first explicit learning detail.
      const hasLearning = (n: NeuronRecord) => n.learningState !== undefined || n.purpose !== undefined
      if (!previous.neurons.some(hasLearning) && parsed.neurons.some(hasLearning)) backup(expected)
      for (const field of ['synapses','entries'] as const) {
        if (previous[field] === undefined && parsed[field] !== undefined) backup(expected)
        if (previous[field] !== undefined && parsed[field] === undefined) {
          throw Error('Refusing to discard saved ' + field)
        }
      }
    }
    if (localStorage.getItem(key) !== current) throw Error('Saved canvas changed in another tab')
    localStorage.setItem(key, next)
    if (localStorage.getItem(key) !== next) throw Error('Could not verify the saved canvas')
    expected.v2 = next
  } catch (error) {
    return describe(error)
  }
}

export function previewLegacy(raw: string): Snapshot | undefined {
  try {
    const snapshot = parse(raw)
    if (snapshot.entries !== undefined || snapshot.synapses !== undefined || !snapshot.neurons.every(legacyShape)) return
    snapshot.neurons = snapshot.neurons.map(n => ({ ...n, type: 'root', collapsed: false, parentId: null }))
    validate(snapshot.neurons)
    return snapshot
  } catch {
    return
  }
}

export function downloadOriginals(originals: Originals) {
  downloadJSON(originals, 'synapse-originals.json')
}

export function downloadJSON(value: unknown, filename: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
