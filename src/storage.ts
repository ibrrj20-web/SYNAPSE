import { validateEntries, type Entry } from './entries'
import { validateRhythm, type Rhythm } from './rhythm'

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
export type Snapshot = { neurons: NeuronRecord[]; viewport?: Point & { zoom: number }; synapses?: Synapse[]; entries?: Entry[]; rhythm?: Rhythm }
const legacyKey = 'synapse.canvas.v1'
const key = 'synapse.canvas.v2'

function validPoint(p: Point) {
  return p && Object.keys(p).every(k => ['x','y','zoom'].includes(k)) && Number.isFinite(p.x) && Number.isFinite(p.y)
}

// A single parent ID encodes the edge. Every chain must terminate at a root.
function validate(nodes: NeuronRecord[], synapses: Synapse[] = [], entries?: Entry[], rhythm?: Rhythm) {
  const byId = new Map(nodes.map(n => [n.id, n]))
  validateRhythm(rhythm,byId)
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
        !validPoint(node.position) || Object.hasOwn(node.position, "zoom") || typeof node.collapsed !== 'boolean' ||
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


export type Originals = { v1: string | null; v2: string | null }

function parse(raw: string): Snapshot {
  const value = JSON.parse(raw)
  if (!Array.isArray(value?.neurons) || Object.keys(value).some(k => !['neurons','viewport','synapses','entries','rhythm'].includes(k))) {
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

export function decode(raw: string): Snapshot {
  const data = parse(raw)
  validate(data.neurons, data.synapses, data.entries, data.rhythm)
  return data
}

export function originals(): Originals {
  return { v2: localStorage.getItem(key), v1: localStorage.getItem(legacyKey) }
}

// Phase 1 and the interrupted Phase 2 upgrade can both contain untyped roots.
export function migrate({ v1, v2 }: Originals): Snapshot {
  const raw = v2 ?? v1
  if (raw === null) return { neurons: [] }
  const snapshot = parse(raw)
  if (v2 === null || snapshot.neurons.some(legacyShape)) {
    if (v1 === null) throw Error('Cannot confirm the parent of an untyped neuron')
    const legacy = parse(v1).neurons
    const ids = new Set(legacy.map(n => n.id))
    if (!legacy.every(legacyShape) || ids.size !== legacy.length) throw Error('Invalid Phase 1 canvas')
    snapshot.neurons = snapshot.neurons.map(n => {
      if (!legacyShape(n)) return n
      if (!ids.has(n.id)) throw Error('Unrecognized untyped neuron')
      return { ...n, type: 'root', parentId: null, collapsed: false }
    })
  }
  validate(snapshot.neurons, snapshot.synapses, snapshot.entries, snapshot.rhythm)
  return snapshot
}

export function describe(error: unknown) {
  if (error instanceof SyntaxError) return 'Invalid JSON'
  if (error instanceof DOMException) return error.name + (error.message ? ': ' + error.message : '')
  return error instanceof Error ? error.message : 'Storage unavailable'
}

export function previewLegacy(raw: string): Snapshot | undefined {
  try {
    const snapshot = parse(raw)
    if (snapshot.rhythm !== undefined || snapshot.entries !== undefined || snapshot.synapses !== undefined || !snapshot.neurons.every(legacyShape)) return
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
