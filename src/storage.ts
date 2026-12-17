export type Point = { x: number; y: number }
export const types = { free: 'Free item', book: 'Book', level: 'Level', subdiscipline: 'Subdiscipline' }
export type Details = { name: string; type: 'root' | keyof typeof types; author?: string }
export type NeuronRecord = Details & {
  id: string; position: Point; parentId: string | null; collapsed: boolean
}
type Snapshot = { neurons: NeuronRecord[]; viewport?: Point & { zoom: number } }
const key = 'synapse.canvas.v2'

function validPoint(p: Point) {
  return p && Number.isFinite(p.x) && Number.isFinite(p.y)
}

// A single parent ID encodes the edge. Every chain must terminate at a root.
function validate(nodes: NeuronRecord[]) {
  const byId = new Map(nodes.map(n => [n.id, n]))
  if (byId.size !== nodes.length) throw Error('Duplicate neuron')
  const checked = new Set<string>()
  for (const node of nodes) {
    if (!node.id || typeof node.id !== 'string' || typeof node.name !== 'string' ||
        !validPoint(node.position) || typeof node.collapsed !== 'boolean' ||
        (node.type === 'book' && typeof node.author !== 'string') ||
        (node.type === 'root' ? node.parentId !== null :
          !Object.hasOwn(types, node.type) || typeof node.parentId !== 'string')) {
      throw Error('Invalid neuron')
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
}

export function loadCanvas(): Snapshot & { failed?: boolean } {
  try {
    const saved = localStorage.getItem(key)
    const raw = saved ?? localStorage.getItem('synapse.canvas.v1')
    if (raw === null) return { neurons: [] }
    const { neurons, viewport }: Snapshot = JSON.parse(raw)
    if (saved === null) {
      for (const n of neurons) Object.assign(n, { type: 'root', parentId: null, collapsed: false })
    }
    validate(neurons)
    return { neurons, viewport: viewport && validPoint(viewport) && viewport.zoom > 0 ? viewport : undefined }
  } catch {
    return { neurons: [], failed: true }
  }
}

export function saveCanvas(snapshot: Snapshot) {
  try {
    localStorage.setItem(key, JSON.stringify(snapshot))
    return true
  } catch {
    return false
  }
}
