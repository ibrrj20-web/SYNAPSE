export type Point = { x: number; y: number }
export type NeuronRecord = { id: string; name: string; position: Point }
type Snapshot = { neurons: NeuronRecord[]; viewport?: Point & { zoom: number } }
const key = 'synapse.canvas.v1'

function validPoint(p: Point) {
  return p && Number.isFinite(p.x) && Number.isFinite(p.y)
}

export function loadCanvas(): Snapshot & { failed?: boolean } {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return { neurons: [] }
    const { neurons, viewport }: Snapshot = JSON.parse(raw)
    if (!Array.isArray(neurons) || !neurons.every(n =>
      typeof n.id === 'string' && typeof n.name === 'string' && validPoint(n.position)
    )) throw Error('Invalid canvas')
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
