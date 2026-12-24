'use client'

import { useCallback, useEffect, useState } from 'react'
import { kalai } from '@/lib/supabase'
import { addDays, dayKey, EVENT_COLUMNS, fromKey, hhmm, KIND_LABELS, monday, shortDay, type TeamEvent } from '@/lib/team'

interface Block {
  id: string
  kind: 'periodo' | 'bloque'
  title: string
  starts_on: string
  ends_on: string
  goal: string
}

interface Drill {
  id: string
  title: string
  detail: string
  minutes: number | null
}

/** La temporada de vela arranca en marzo. */
const seasonStart = (d: Date) => new Date(d.getFullYear() - (d.getMonth() < 2 ? 1 : 0), 2, 1)

export default function Plan({ schoolId }: { schoolId: string }) {
  const [start, setStart] = useState(() => seasonStart(new Date()))
  const [week, setWeek] = useState(() => monday(new Date()))
  const [blocks, setBlocks] = useState<Block[]>([])
  const [keys, setKeys] = useState<TeamEvent[]>([])
  const [events, setEvents] = useState<TeamEvent[]>([])
  const [steps, setSteps] = useState<Map<string, string[]>>(new Map())
  const [goal, setGoal] = useState('')
  const [drills, setDrills] = useState<Drill[]>([])
  const [editing, setEditing] = useState<Block | 'new' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [copying, setCopying] = useState(false)

  const end = new Date(start.getFullYear() + 1, start.getMonth(), 0)

  const load = useCallback(async () => {
    const seasonEnd = new Date(start.getFullYear() + 1, start.getMonth(), 1)
    const [b, k, w, g, d] = await Promise.all([
      kalai.from('season_blocks').select('id, kind, title, starts_on, ends_on, goal').eq('school_id', schoolId)
        .lte('starts_on', dayKey(addDays(seasonEnd, -1))).gte('ends_on', dayKey(start)).order('starts_on'),
      kalai.from('school_events').select(EVENT_COLUMNS).eq('school_id', schoolId).eq('is_key', true)
        .gte('starts_at', start.toISOString()).lt('starts_at', seasonEnd.toISOString()).order('starts_at'),
      kalai.from('school_events').select(EVENT_COLUMNS).eq('school_id', schoolId)
        .gte('starts_at', week.toISOString()).lt('starts_at', addDays(week, 7).toISOString()).order('starts_at'),
      kalai.from('week_goals').select('goal').eq('school_id', schoolId).eq('week_start', dayKey(week)).maybeSingle(),
      kalai.from('drills').select('id, title, detail, minutes').eq('school_id', schoolId).order('title'),
    ])
    if (b.error || k.error || w.error || g.error || d.error) return setError('No se pudo cargar el plan.')
    const ids = w.data.map((e) => e.id)
    const plan = ids.length
      ? await kalai.from('event_plan_items').select('event_id, title, position').in('event_id', ids).order('position')
      : { data: [], error: null }
    const byEvent = new Map<string, string[]>()
    for (const i of plan.data ?? []) byEvent.set(i.event_id, [...(byEvent.get(i.event_id) ?? []), i.title])
    setError(null)
    setBlocks(b.data as Block[])
    setKeys(k.data as TeamEvent[])
    setEvents(w.data as TeamEvent[])
    setSteps(byEvent)
    setGoal(g.data?.goal ?? '')
    setDrills(d.data)
  }, [schoolId, start, week])

  useEffect(() => {
    Promise.resolve().then(load)
  }, [load])

  async function saveGoal() {
    const { error: saveError } = await kalai.from('week_goals').upsert({ school_id: schoolId, week_start: dayKey(week), goal: goal.trim() })
    setMessage(saveError ? null : 'Objetivo guardado.')
    if (saveError) setError('No se pudo guardar el objetivo.')
  }

  /** Repite las actividades de la semana (y sus planes) siete días después. */
  async function copyWeek() {
    if (!window.confirm(`¿Copiar las ${events.length} actividades de esta semana a la semana siguiente?`)) return
    setCopying(true)
    const later = (iso: string) => {
      const d = new Date(iso)
      d.setDate(d.getDate() + 7)
      return d.toISOString()
    }
    const { data: created, error: copyError } = await kalai
      .from('school_events')
      .insert(events.map((e) => ({
        school_id: schoolId, kind: e.kind, title: e.title, location: e.location, notes: e.notes,
        is_key: false, starts_at: later(e.starts_at), ends_at: later(e.ends_at),
      })))
      .select('id')
    let failed = !!copyError
    if (created) {
      const { data: items } = await kalai.from('event_plan_items').select('event_id, position, minutes, title, detail').in('event_id', events.map((e) => e.id))
      // PostgREST devuelve las filas en el orden en que se mandaron.
      const newId = new Map(events.map((e, i) => [e.id, created[i].id]))
      if (items?.length) {
        failed = !!(await kalai.from('event_plan_items').insert(items.map((i) => ({ ...i, event_id: newId.get(i.event_id) })))).error
      }
    }
    setCopying(false)
    if (failed) return setError('No se pudo copiar toda la semana. Revisá el calendario.')
    setMessage(null)
    setWeek(addDays(week, 7))
  }

  async function removeDrill(d: Drill) {
    if (!window.confirm(`¿Borrar «${d.title}» de la biblioteca?`)) return
    const { error: removeError } = await kalai.from('drills').delete().eq('id', d.id)
    if (removeError) return setError('No se pudo borrar.')
    void load()
  }

  // Posición en la temporada, de 0 a 100.
  const span = end.getTime() - start.getTime()
  const pos = (d: Date) => Math.min(100, Math.max(0, ((d.getTime() - start.getTime()) / span) * 100))
  const months = Array.from({ length: 12 }, (_, i) => new Date(start.getFullYear(), start.getMonth() + i, 1))
  const lane = (label: string, list: Block[]) => (
    <div className="teamLane">
      <span className="teamSub">{label}</span>
      <div className="teamTrack">
        {list.map((b) => (
          <button
            key={b.id}
            className={`teamBar ${b.kind}`}
            style={{ left: `${pos(fromKey(b.starts_on))}%`, width: `${Math.max(2, pos(addDays(fromKey(b.ends_on), 1)) - pos(fromKey(b.starts_on)))}%` }}
            title={`${b.title} · ${shortDay(fromKey(b.starts_on))} a ${shortDay(fromKey(b.ends_on))}`}
            onClick={() => setEditing(b)}
          >
            {b.title}
          </button>
        ))}
      </div>
    </div>
  )
  const current = blocks.filter((b) => b.starts_on <= dayKey(addDays(week, 6)) && b.ends_on >= dayKey(week))

  return (
    <div className="panelStack">
      {error && <div className="error">{error}</div>}

      <section>
        <div className="rowBetween teamActions">
          <div className="teamActions">
            <button className="button buttonSecondary" aria-label="Temporada anterior" onClick={() => setStart(new Date(start.getFullYear() - 1, 2, 1))}>‹</button>
            <div className="sectionTitle">Temporada {start.getFullYear()}–{String(end.getFullYear()).slice(2)}</div>
            <button className="button buttonSecondary" aria-label="Temporada siguiente" onClick={() => setStart(new Date(start.getFullYear() + 1, 2, 1))}>›</button>
          </div>
          <button className="button" onClick={() => setEditing('new')}>Agregar período o bloque</button>
        </div>
        {editing && (
          <BlockForm
            key={editing === 'new' ? 'new' : editing.id}
            schoolId={schoolId}
            block={editing === 'new' ? null : editing}
            onDone={() => { setEditing(null); void load() }}
            onCancel={() => setEditing(null)}
          />
        )}
        <div className="teamSeason">
          <div className="teamLane">
            <span />
            <div className="teamMonths">
              {months.map((m) => (
                <span key={m.getTime()}>{m.toLocaleDateString('es-AR', { month: 'short' })}</span>
              ))}
            </div>
          </div>
          {lane('Períodos', blocks.filter((b) => b.kind === 'periodo'))}
          {lane('Bloques', blocks.filter((b) => b.kind === 'bloque'))}
          <div className="teamLane">
            <span className="teamSub">Clave</span>
            <div className="teamTrack">
              {keys.map((k) => (
                <span key={k.id} className="teamDot" style={{ left: `${pos(new Date(k.starts_at))}%` }} title={`${k.title} · ${shortDay(new Date(k.starts_at))}`} />
              ))}
            </div>
          </div>
        </div>
        {keys.length > 0 && (
          <div className="teamSub">Claves: {keys.map((k) => `${k.title} (${shortDay(new Date(k.starts_at))})`).join(' · ')}</div>
        )}
      </section>

      <section>
        <div className="rowBetween teamActions">
          <div className="teamActions">
            <button className="button buttonSecondary" aria-label="Semana anterior" onClick={() => { setWeek(addDays(week, -7)); setMessage(null) }}>‹</button>
            <div className="sectionTitle">Semana {shortDay(week)} – {shortDay(addDays(week, 6))}</div>
            <button className="button buttonSecondary" aria-label="Semana siguiente" onClick={() => { setWeek(addDays(week, 7)); setMessage(null) }}>›</button>
          </div>
          <button className="button buttonSecondary" onClick={copyWeek} disabled={!events.length || copying}>
            {copying ? 'Copiando…' : 'Copiar a la semana siguiente'}
          </button>
        </div>
        {current.length > 0 && (
          <div className="teamSub">{current.map((b) => (b.goal ? `${b.title}: ${b.goal}` : b.title)).join(' · ')}</div>
        )}
        <div className="teamAdd">
          <input className="input" placeholder="Objetivo de la semana" value={goal} maxLength={1000} onChange={(e) => { setGoal(e.target.value); setMessage(null) }} />
          <button className="button buttonSecondary" onClick={saveGoal}>Guardar objetivo</button>
        </div>
        {message && <div className="success">{message}</div>}
        {events.length === 0 && <div className="subtitle">No hay actividades esta semana. Se cargan en Calendario.</div>}
        <div className="teamList">
          {events.map((e) => (
            <div key={e.id} className="teamAttend">
              <div>
                <div className="teamName">
                  {new Date(e.starts_at).toLocaleDateString('es-AR', { weekday: 'long' })} {hhmm(e.starts_at)} · {e.title}
                </div>
                <div className="teamSub">{steps.get(e.id)?.join(' → ') ?? 'Sin plan del día: tocá la actividad en Calendario'}</div>
              </div>
              <span className="badge">{KIND_LABELS[e.kind]}</span>
            </div>
          ))}
        </div>
      </section>

      <section>
        <div className="sectionTitle">Biblioteca de ejercicios</div>
        {drills.length === 0 && (
          <div className="subtitle">Al armar un plan del día, marcá «Guardarlo en la biblioteca» para volver a usar un ejercicio.</div>
        )}
        <div className="teamList">
          {drills.map((d) => (
            <div key={d.id} className="teamAttend">
              <div>
                <div className="teamName">{d.title}</div>
                <div className="teamSub">{[d.minutes && `${d.minutes} min`, d.detail].filter(Boolean).join(' · ')}</div>
              </div>
              <button className="link" onClick={() => removeDrill(d)}>Borrar</button>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

function BlockForm({ schoolId, block, onDone, onCancel }: { schoolId: string; block: Block | null; onDone: () => void; onCancel: () => void }) {
  const [kind, setKind] = useState(block?.kind ?? 'bloque')
  const [title, setTitle] = useState(block?.title ?? '')
  const [from, setFrom] = useState(block?.starts_on ?? '')
  const [to, setTo] = useState(block?.ends_on ?? '')
  const [goal, setGoal] = useState(block?.goal ?? '')
  const [error, setError] = useState<string | null>(null)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (to < from) return setError('La fecha de fin es anterior a la de inicio.')
    const row = { school_id: schoolId, kind, title: title.trim(), starts_on: from, ends_on: to, goal: goal.trim() }
    const q = kalai.from('season_blocks')
    const { error: saveError } = await (block ? q.update(row).eq('id', block.id) : q.insert(row))
    if (saveError) return setError('No se pudo guardar.')
    onDone()
  }

  async function remove() {
    if (!block || !window.confirm(`¿Borrar «${block.title}»?`)) return
    const { error: removeError } = await kalai.from('season_blocks').delete().eq('id', block.id)
    if (removeError) return setError('No se pudo borrar.')
    onDone()
  }

  return (
    <form onSubmit={save} className="card teamForm">
      <label>
        <span className="label">Tipo</span>
        <select className="select" value={kind} onChange={(e) => setKind(e.target.value as Block['kind'])}>
          <option value="periodo">Período (macrociclo)</option>
          <option value="bloque">Bloque (mesociclo)</option>
        </select>
      </label>
      <label>
        <span className="label">Nombre</span>
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder={kind === 'periodo' ? 'Preparación específica' : 'Salidas'} required />
      </label>
      <label>
        <span className="label">Desde</span>
        <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} required />
      </label>
      <label>
        <span className="label">Hasta</span>
        <input className="input" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} required />
      </label>
      <label className="teamWide">
        <span className="label">Objetivo</span>
        <input className="input" value={goal} onChange={(e) => setGoal(e.target.value)} maxLength={1000} />
      </label>
      {error && <div className="error teamWide">{error}</div>}
      <div className="teamActions teamWide">
        <button className="button" type="submit">Guardar</button>
        <button className="button buttonSecondary" type="button" onClick={onCancel}>Cancelar</button>
        {block && <button className="link" type="button" onClick={remove}>Borrar</button>}
      </div>
    </form>
  )
}
