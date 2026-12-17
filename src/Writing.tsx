import { useLayoutEffect, useRef, useState } from 'react'
import { DOMSerializer, Fragment, Slice } from 'prosemirror-model'
import { EditorState, type Command } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { baseKeymap, setBlockType, toggleMark } from 'prosemirror-commands'
import { history, redo, undo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import { liftListItem, splitListItem, wrapInList } from 'prosemirror-schema-list'
import 'prosemirror-view/style/prosemirror.css'
import { schema, type Body } from './entries'

const { item, bullet, numbered, heading, paragraph } = schema.nodes
const { strong, italic } = schema.marks
const formats = ['Bold','Italic','Heading','Bullet list','Numbered list'] as const
const icons = [
  'M7 4h6a4 4 0 0 1 0 8H7zm0 8h7a4 4 0 0 1 0 8H7z',
  'M11 4h8M5 20h8M15 4 9 20',
  'M5 5v14M5 12h14M19 5v14',
  'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  'M9 7h12M9 17h12M3 5l1-1v5m-2 6c1-2 4-1 3 1l-3 3h4'
]
function active(state: EditorState) {
  const { $from, from, to, empty } = state.selection
  const list = $from.depth > 2 ? $from.node(-2).type : null
  return [strong, italic].map(mark => empty ?
    !!mark.isInSet(state.storedMarks ?? $from.marks()) : state.doc.rangeHasMark(from,to,mark))
    .concat($from.parent.type === heading, list === bullet, list === numbered)
}

function command(state: EditorState, index: number): Command {
  const flags = active(state)
  if (index < 2) return toggleMark(index === 0 ? strong : italic)
  if (index === 2) return setBlockType(flags[2] ? paragraph : heading)
  if (flags[index]) return liftListItem(item)
  const list = index === 3 ? bullet : numbered
  if (flags[3] || flags[4]) return (s, dispatch) => {
    dispatch?.(s.tr.setNodeMarkup(s.selection.$from.before(-2), list))
    return true
  }
  return wrapInList(list)
}

export function Writing({ body, change }: { body: Body; change: (value: Body) => void }) {
  const mount = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  const notify = useRef(change)
  notify.current = change
  const [pressed, setPressed] = useState<boolean[]>([])
  // Each entry mounts a separate editor and undo history.
  useLayoutEffect(() => {
    const view = new EditorView(mount.current!, {
      state: EditorState.create({ doc: schema.nodeFromJSON(body), plugins: [
        history(),
        keymap({ 'Mod-b': toggleMark(strong), 'Mod-i': toggleMark(italic),
          'Mod-z': undo, 'Mod-y': redo, 'Shift-Mod-z': redo, Enter: splitListItem(item) }),
        keymap(baseKeymap)
      ] }),
      attributes: { role:'textbox', 'aria-label':'Entry text', 'aria-multiline':'true' },
      dispatchTransaction(transaction) {
        const state = view.state.apply(transaction)
        view.updateState(state)
        setPressed(active(state))
        if (transaction.docChanged) notify.current(state.doc.toJSON())
      },
      handleDOMEvents: {
        drop: (_, e) => { e.preventDefault(); return true },
        paste: (v, e) => {
          e.preventDefault()
          const text = e.clipboardData?.getData('text/plain')
          if (text) {
            const lines = text.split(/\r\n?|\n/).map(line =>
              paragraph.create(null, line ? schema.text(line) : undefined))
            v.dispatch(v.state.tr.replaceSelection(Slice.maxOpen(Fragment.fromArray(lines))).scrollIntoView())
          }
          return true
        }
      }
    })
    editor.current = view
    setPressed(active(view.state))
    view.focus()
    return () => { view.destroy(); editor.current = null }
  }, [])

  return <>
    <div className="formats" role="group" aria-label="Text formatting">
      {formats.map((label,i) => <button key={label} title={label} aria-label={label}
        aria-pressed={!!pressed[i]} onMouseDown={e => e.preventDefault()} onClick={() => {
          const view = editor.current!
          command(view.state, i)(view.state,view.dispatch,view)
          view.focus()
        }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[i]}/></svg>
      </button>)}
    </div>
    <div className="prose writing" ref={mount}/>
  </>
}

export function Reading({ body }: { body: Body }) {
  const mount = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    mount.current!.replaceChildren(DOMSerializer.fromSchema(schema).serializeFragment(schema.nodeFromJSON(body).content))
  }, [body])
  return <div className="prose" ref={mount}/>
}
