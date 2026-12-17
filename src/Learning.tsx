import { useLayoutEffect, useRef } from 'react'
import { learningStates, type Learning, type NeuronRecord } from './storage'

type State = keyof typeof learningStates
const symbols = {
  unspecified: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Z',
  learning: 'M3 5q4-1 7 2 3-3 7-2v10q-4-1-7 2-3-3-7-2ZM10 7v10',
  planned: 'M5 17V4h10l-2.5 3.5L15 11H5',
  completed: 'M3.5 10.5 8 15l9-10',
  deferred: 'M7 5v10m6-10v10'
}

export function StateMark({state}: {state: State}) {
  return <i className="state-mark" data-state={state} title={learningStates[state].join(' · ')}>
    <svg viewBox="0 0 20 20" aria-hidden="true"><path d={symbols[state]}/></svg>
  </i>
}

export function LearningDetails({ phase, data, change, close, error }: {
  phase:string; data: Omit<NeuronRecord, 'id'|'position'>; change: (value: Learning) => void
  close: () => void; error?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.querySelector<HTMLInputElement>('input:checked')?.focus()
    return () => el.close()
  }, [])
  return <dialog ref={dialog} className="learning-dialog" aria-label="Learning details" onCancel={close}>
    <h2 dir="auto">{data.name}</h2>
    <fieldset>
      <legend>Learning state</legend>
      {(Object.keys(learningStates) as State[]).map(state => <label key={state}>
        <input type="radio" name="learning" value={state} checked={(data.learningState ?? 'unspecified') === state}
          onChange={() => change({learningState:state})}/>
        <StateMark state={state}/>
        <span>{learningStates[state][0]}</span>
        <span dir="rtl" lang="ar">{learningStates[state][1]}</span>
      </label>)}
    </fieldset>
    <label className="purpose">Why am I learning this? <span dir="rtl" lang="ar">لماذا أتعلم هذا؟</span>
      <textarea dir="auto" rows={3} value={data.purpose ?? ''} onChange={e => change({purpose:e.target.value})}/>
    </label>
    <footer>
      {error ? <span className="save-error">{error}. Unsaved.</span> : <span>{phase}</span>}
      <button className="primary" onClick={close}>Done</button>
    </footer>
  </dialog>
}
