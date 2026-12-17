import { Schema } from 'prosemirror-model'

export const sections = {
  quotations: ['Quotations', 'الاقتباسات'],
  explanations: ['Explanations', 'الشروح'],
  summaries: ['Summaries', 'الملخصات'],
  ideas: ['Personal Ideas', 'أفكاري']
} as const
export type Section = keyof typeof sections
export type Body = { type: 'doc'; content: unknown[] }
export type Entry = {
  id: string; nodeId: string; section: Section; body: Body
  title: string; pages: string; source: string
  createdAt: string; updatedAt: string; draft: boolean
}

// A closed document schema keeps links, scripts, styles and embedded media out of storage.
export const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'text*', parseDOM: [{tag:'p'}], toDOM: () => ['p',{dir:'auto'},0] },
    heading: { group: 'block', content: 'text*', parseDOM: [{tag:'h3'}], toDOM: () => ['h3',{dir:'auto'},0] },
    bullet: { group: 'block', content: 'item+', parseDOM: [{tag:'ul'}], toDOM: () => ['ul',0] },
    numbered: { group: 'block', content: 'item+', parseDOM: [{tag:'ol'}], toDOM: () => ['ol',0] },
    item: { content: 'paragraph block*', parseDOM: [{tag:'li'}], toDOM: () => ['li',{dir:'auto'},0] },
    text: { group: 'inline' }
  },
  marks: {
    strong: { parseDOM: [{tag:'strong'},{tag:'b'}], toDOM: () => ['strong',0] },
    italic: { parseDOM: [{tag:'em'},{tag:'i'}], toDOM: () => ['em',0] }
  }
})

export function plain(body: Body) {
  const doc = schema.nodeFromJSON(body)
  return doc.textBetween(0,doc.content.size,'\n')
}

export function newEntry(nodeId: string, section: Section): Entry {
  const now = new Date().toISOString()
  return { id: crypto.randomUUID(), nodeId, section, title: '', pages: '', source: '',
    createdAt: now, updatedAt: now, draft: true, body: schema.topNodeType.createAndFill()!.toJSON() }
}

const fields = ['id','nodeId','section','body','title','pages','source','createdAt','updatedAt','draft']
export function validateEntries(entries: Entry[] | undefined, nodes: Map<string, unknown>) {
  if (entries === undefined) return
  if (!Array.isArray(entries)) throw Error('Invalid notebooks')
  const ids = new Set<string>()
  for (const e of entries) {
    if (!e || !e.id || ids.has(e.id) || !nodes.has(e.nodeId) ||
        Object.keys(e).some(k => !fields.includes(k)) ||
        ![e.id,e.title,e.pages,e.source,e.section,e.createdAt,e.updatedAt].every(v => typeof v === 'string') ||
        !Object.hasOwn(sections,e.section) || !Number.isFinite(Date.parse(e.createdAt)) ||
        !Number.isFinite(Date.parse(e.updatedAt)) || e.body?.type !== 'doc') {
      throw Error('Invalid notebook entry')
    }
    try {
      const doc = schema.nodeFromJSON(e.body)
      doc.check()
      if (e.draft !== !doc.textContent.trim()) throw Error()
      // Reject unknown attributes instead of silently dropping them on the next edit.
      const check = (value: unknown): boolean => {
        if (!value || typeof value !== 'object') return false
        return Object.entries(value).every(([key,v]) =>
          (key === 'content' || key === 'marks') ? Array.isArray(v) && v.every(check) :
          (key === 'type' || key === 'text') && typeof v === 'string')
      }
      if (!check(e.body)) throw Error()
    } catch {
      throw Error('Invalid notebook document')
    }
    ids.add(e.id)
  }
}
