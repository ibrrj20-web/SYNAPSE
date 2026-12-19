import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Activity, Rhythm } from './rhythm'
import './rhythm.css'

const arabic = navigator.language.startsWith('ar')
const t = (en:string, ar:string) => arabic ? ar : en
const days = Array.from({length:7},(_,day)=>{
  const date = new Date(2024,0,7+day)
  const name = (weekday:'short'|'long'|'narrow') => date.toLocaleDateString(arabic?'ar':'en',{weekday})
  return {full:name('long'),short:name(arabic?'narrow':'short')}
})
const empty:Rhythm = {version:1,collapsed:false,activities:[]}

function useToday() {
  const [today,setToday] = useState(()=>new Date().getDay())
  useEffect(()=>{
    let timer:number
    function update() {
      clearTimeout(timer)
      const now = new Date()
      setToday(now.getDay())
      const midnight = new Date(now.getFullYear(),now.getMonth(),now.getDate()+1)
      timer = window.setTimeout(update,Math.min(60000,midnight.getTime()-now.getTime()))
    }
    update()
    document.addEventListener('visibilitychange',update)
    window.addEventListener('focus',update)
    return ()=>{
      clearTimeout(timer)
      document.removeEventListener('visibilitychange',update)
      window.removeEventListener('focus',update)
    }
  },[])
  return today
}

const paths = {
  edit:'M4 20l4-1L20 7l-3-3L5 16zM14 7l3 3',
  up:'M6 15l6-6 6 6',
  down:'M6 9l6 6 6-6',
  link:'M6 18L18 6M7 6h11v11',
  close:'M6 6l12 12M18 6L6 18',
  remove:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15'
}
function Icon({name}:{name:keyof typeof paths}) {
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>
}

function Summary({item}:{item:Activity}) {
  return <span className="activity-copy">
    {(item.start || item.end) && <small>{!item.start && t('Until ','حتى ')}
      <bdi dir="ltr">{[item.start,item.end].filter(Boolean).join(' – ')}</bdi></small>}
    <span dir="auto">{item.title}</span>
    {item.description && <small dir="auto">{item.description}</small>}
  </span>
}

type Props = {
  error?:string
  value?: Rhythm
  names: Map<string,string>
  change:(next:Rhythm)=>void
  jump:(id:string)=>void
  editing:boolean
  edit:(open:boolean)=>void
}

export function LearningRhythm({value=empty,names,change,jump,editing,edit,error}:Props) {
  const today = useToday()
  const items = value.activities.filter(a=>a.day===today)
  const title = t('Learning rhythm','إيقاع التعلّم')
  const toggle = value.collapsed ? t('Expand schedule','عرض الجدول') : t('Collapse schedule','طي الجدول')
  const pencil = t('Edit weekly schedule','تعديل الجدول الأسبوعي')
  return <aside className="rhythm" aria-label={title} dir={arabic?'rtl':'ltr'}>
    <header>
      <button className="rhythm-toggle" aria-label={toggle} title={toggle} aria-expanded={!value.collapsed}
        onClick={()=>change({...value,collapsed:!value.collapsed})}>
        <Icon name={value.collapsed?'down':'up'}/>{days[today].full}
      </button>
      <button aria-label={pencil} title={pencil} onClick={()=>edit(true)}><Icon name="edit"/></button>
    </header>
    {!value.collapsed && <div className="today-list">
      {!items.length && <button className="empty-day" onClick={()=>edit(true)}>{title}</button>}
      {items.map(a=>a.nodeId ?
        <button key={a.id} className="today-item" title={names.get(a.nodeId)}
          onClick={()=>jump(a.nodeId!)}>
          <Summary item={a}/><Icon name="link"/>
        </button> : <div key={a.id} className="today-item"><Summary item={a}/></div>)}
    </div>}
    {editing && <Week today={today} names={names} value={value} close={()=>edit(false)} change={change} error={error}/>}
  </aside>
}

function Week({today,value,names,change,close,error}:Pick<Props,'names'|'change'|'error'> & {today:number;value:Rhythm;close:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [day,setDay] = useState(today)
  const [draft,setDraft] = useState<Activity>()
  const [removing,setRemoving] = useState<string>()
  const items = value.activities.filter(a=>a.day===day)
  const save = (list:Activity[])=>{
    change({...value,activities:[...value.activities.filter(a=>a.day!==day),...list]})
    setDraft(undefined)
    setRemoving(undefined)
  }
  function move(index:number,delta:number) {
    const list = items.slice()
    const [item] = list.splice(index,1)
    list.splice(index+delta,0,item)
    save(list)
  }
  function cancel() {
    if (draft) setDraft(undefined)
    else if (removing) setRemoving(undefined)
    else close()
  }
  useLayoutEffect(()=>{
    const el=ref.current!
    el.showModal()
    return ()=>el.close()
  },[])
  const badTime = draft?.start && draft.end && draft.start>=draft.end
  const editing = items.some(a=>a.id===draft?.id)
  return <dialog className="week" ref={ref} aria-labelledby="week-title"
    onCancel={e=>{e.preventDefault(); cancel()}} onKeyDown={e=>e.stopPropagation()}>
    <header>
      <h2 id="week-title">{t('Learning rhythm','إيقاع التعلّم')}</h2>
      <button type="button" aria-label={t('Close schedule','إغلاق الجدول')} onClick={cancel}><Icon name="close"/></button>
    </header>
    <div role="tablist" aria-label={t('Weekday','يوم الأسبوع')}>
      {days.map(({full,short},i)=><button key={i} role="tab" aria-label={full} title={full}
        aria-selected={i===day} aria-current={i===today?'date':undefined} disabled={!!draft}
        tabIndex={i===day?0:-1} onClick={()=>{setDay(i);setRemoving(undefined)}}
        onKeyDown={e=>{
          const forward = arabic?'ArrowLeft':'ArrowRight'
          if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return
          e.preventDefault()
          const next = e.key==='Home'?0:e.key==='End'?6:(i+(e.key===forward?1:6))%7
          const tab = ref.current!.querySelectorAll<HTMLButtonElement>('[role=tab]')[next]
          tab.click()
          tab.focus()
        }}>{short}</button>)}
    </div>
    <section role="tabpanel" aria-label={days[day].full}>
      {error && <p role="alert">{t('Changes are unsaved.','لم يتم حفظ التغييرات.')} {error}</p>}
      <h3>{days[day].full}</h3>
      {draft ? <form onSubmit={e=>{
        e.preventDefault()
        if (badTime || !draft.title.trim()) return
        const item = {...draft,title:draft.title.trim(),description:draft.description?.trim() || undefined}
        save(editing ? items.map(a=>a.id===item.id?item:a) : [...items,item])
      }}>
        <label>{t('Title','العنوان')}<input required autoFocus dir="auto" value={draft.title}
          onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
        <label>{t('Description','الوصف')}<textarea rows={2} dir="auto" value={draft.description ?? ''}
          onChange={e=>setDraft({...draft,description:e.target.value})}/></label>
        <div className="time-pair">
          <label>{t('Start','البداية')}<input type="time" value={draft.start ?? ''}
            onChange={e=>setDraft({...draft,start:e.target.value || undefined})}/></label>
          <label>{t('End','النهاية')}<input type="time" value={draft.end ?? ''}
            onChange={e=>setDraft({...draft,end:e.target.value || undefined})}/></label>
        </div>
        {badTime && <p role="alert">{t('End must be later than start.','يجب أن تكون النهاية بعد البداية.')}</p>}
        <label>{t('Link to neuron','ربط بخلية')}<select value={draft.nodeId ?? ''}
          onChange={e=>setDraft({...draft,nodeId:e.target.value || undefined})}>
          <option value="">{t('No link','بدون رابط')}</option>
          {Array.from(names,([id,name])=><option key={id} value={id} dir="auto">{name}</option>)}
        </select></label>
        <footer><button type="button" onClick={cancel}>{t('Cancel','إلغاء')}</button>
          <button className="primary" disabled={!draft.title.trim() || !!badTime}>{t('Save activity','حفظ النشاط')}</button></footer>
      </form> : <>
        {items.map((a,i)=><div className="week-row" key={a.id}>
          <button className="row-title" onClick={()=>{setRemoving(undefined);setDraft(a)}}><Summary item={a}/></button>
          {removing===a.id ? <>
            <button onClick={cancel}>{t('Cancel','إلغاء')}</button>
            <button className="remove" onClick={()=>save(items.filter(b=>b!==a))}>{t('Delete','حذف')}</button>
          </> : <>
            <button disabled={!i} aria-label={t('Move up','تحريك لأعلى')} onClick={()=>move(i,-1)}><Icon name="up"/></button>
            <button disabled={i===items.length-1} aria-label={t('Move down','تحريك لأسفل')} onClick={()=>move(i,1)}><Icon name="down"/></button>
            <button aria-label={t('Edit activity','تعديل النشاط')} onClick={()=>setDraft(a)}><Icon name="edit"/></button>
            <button aria-label={t('Delete activity','حذف النشاط')} onClick={()=>setRemoving(a.id)}><Icon name="remove"/></button>
          </>}
        </div>)}
        <button className="add-activity" onClick={()=>{setRemoving(undefined);setDraft({id:crypto.randomUUID(),day,title:''})}}>
          + {t('Add activity','إضافة نشاط')}
        </button>
      </>}
    </section>
  </dialog>
}
