import type { Edge } from '@xyflow/react'
import type { NeuronNode } from './Neuron'
import type { Details, Point } from './storage'

export function indexBranches(nodes: NeuronNode[], revealed?: Set<string>) {
  const children = new Map<string, string[]>()
  const edges: Edge[] = []
  for (const { id, data: { parentId } } of nodes) {
    if (!parentId) continue
    if (!children.has(parentId)) children.set(parentId, [])
    children.get(parentId)!.push(id)
    edges.push({ id: 'branch-' + id, source: parentId, target: id, type: 'branch', selectable: false, focusable: false })
  }

  function descendants(ids: string[]) {
    const result = new Set<string>()
    const pending = [...ids]
    while (pending.length) {
      for (const child of children.get(pending.pop()!) ?? []) {
        if (result.has(child)) continue
        result.add(child)
        pending.push(child)
      }
    }
    return result
  }

  const hidden = descendants(nodes.filter(n => n.data.collapsed).map(n => n.id))
  revealed?.forEach(id => hidden.delete(id))
  return {
    hidden,
    descendants,
    edges: edges.filter(edge => !hidden.has(edge.target)),
    display: nodes.map(n => ({
      ...n, hidden: hidden.has(n.id), data: { ...n.data, hasChildren: children.has(n.id) }
    }))
  }
}

// Measure wrapped labels even for collapsed descendants that have never rendered.
function bounds(details: Details, measuredHeight?: number) {
  const root = details.type === 'root'
  if (!measuredHeight) {
    const el = document.createElement('div')
    el.className = root ? 'body' : 'body child'
    el.style.cssText = 'position:fixed;visibility:hidden'
    for (const [tag, value] of [['span', details.name], ['small', details.author]]) {
      if (!tag || !value) continue
      const label = document.createElement(tag)
      label.dir = 'auto'
      label.textContent = value
      el.append(label)
    }
    document.body.append(el)
    measuredHeight = el.offsetHeight
    el.remove()
  }
  return { x: root ? 157 : 111, y: measuredHeight * (root ? .79 : .66) }
}

// React Flow measures the label container, but the SVG tips extend outside it.
export function fittedView(nodes: NeuronNode[], width: number, height: number) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const n of nodes) {
    if (n.hidden) continue
    const size = bounds(n.data, n.measured?.height)
    left = Math.min(left, n.position.x - size.x)
    right = Math.max(right, n.position.x + size.x)
    top = Math.min(top, n.position.y - size.y)
    bottom = Math.max(bottom, n.position.y + size.y)
  }
  const zoom = Math.max(.05, Math.min(1.2, width * .86 / (right-left), (height-205) / (bottom-top)))
  return {
    x: (width - (left + right) * zoom) / 2,
    y: (height - 34 - (top + bottom) * zoom) / 2,
    zoom
  }
}

export function place(origin: Point, nodes: NeuronNode[], details: Details) {
  const next = bounds(details)
  const occupied = nodes.map(n => ({ center: n.position, size: bounds(n.data, n.measured?.height) }))
  for (let radius = 0; ; radius++) {
    const count = Math.max(1, radius * 8)
    for (let i = 0; i < count; i++) {
      const angle = (radius === 1 ? (i * 3) % 8 : i) * 2 * Math.PI / count
      const x = origin.x + Math.cos(angle) * radius * 330
      const y = origin.y + Math.sin(angle) * radius * 270
      if (occupied.every(({ center, size }) => Math.abs(center.x - x) >= next.x + size.x + 10 ||
        Math.abs(center.y - y) >= next.y + size.y + 10)) return { x, y }
    }
  }
}
