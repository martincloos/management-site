'use client'

import { useCallback, useEffect, useState } from 'react'
import { kalai } from '@/lib/supabase'

interface Item {
  id: string
  position: number
  minutes: number | null
  title: string
  detail: string
}

interface Drill {
  id: string
  title: string
  detail: string
  minutes: number | null
}

/** El plan del día: los pasos de una actividad, a mano o de la biblioteca de ejercicios. */
export default function EventPlan({ schoolId, eventId }: { schoolId: string; eventId: string }) {
  const [items, setItems] = useState<Item[]>([])
  const [drills, setDrills] = useState<Drill[]>([])
  const [title, setTitle] = useState('')
  const [detail, setDetail] = useState('')
  const [minutes, setMinutes] = useState('')
  const [keep, setKeep] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [plan, library] = await Promise.all([
      kalai.from('event_plan_items').select('id, position, minutes, title, detail').eq('event_id', eventId).order('position'),
      kalai.from('drills').select('id, title, detail, minutes').eq('school_id', schoolId).order('title'),
    ])
    if (plan.error || library.error) return setError('No se pudo cargar el plan.')
    setItems(plan.data)
    setDrills(library.data)
  }, [schoolId, eventId])

  useEffect(() => {
    Promise.resolve().then(load)
  }, [load])

  const nextPosition = items.reduce((max, i) => Math.max(max, i.position), 0) + 1

  async function insert(step: { title: string; detail: string; minutes: number | null }) {
    const { error: insertError } = await kalai.from('event_plan_items').insert({ event_id: eventId, position: nextPosition, ...step })
    if (insertError) return setError('No se pudo guardar.')
    setError(null)
    await load()
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const step = { title: title.trim(), detail: detail.trim(), minutes: Number(minutes) || null }
    await insert(step)
    if (keep) {
      await kalai.from('drills').insert({ school_id: schoolId, ...step })
      await load()
    }
    setTitle('')
    setDetail('')
    setMinutes('')
    setKeep(false)
  }

  async function remove(id: string) {
    const { error: removeError } = await kalai.from('event_plan_items').delete().eq('id', id)
    if (removeError) return setError('No se pudo borrar.')
    void load()
  }

  async function move(index: number, by: -1 | 1) {
    const a = items[index]
    const b = items[index + by]
    if (!a || !b) return
    await Promise.all([
      kalai.from('event_plan_items').update({ position: b.position }).eq('id', a.id),
      kalai.from('event_plan_items').update({ position: a.position }).eq('id', b.id),
    ])
    void load()
  }

  return (
    <div className="teamBlock">
      <strong>Plan del día{items.some((i) => i.minutes) && ` · ${items.reduce((n, i) => n + (i.minutes ?? 0), 0)} min`}</strong>
      {items.length > 0 && (
        <ol className="teamPlan">
          {items.map((i, n) => (
            <li key={i.id}>
              <div>
                <strong>{i.title}</strong>
                {i.minutes ? <span className="teamSub"> · {i.minutes} min</span> : null}
                {i.detail && <div className="teamSub">{i.detail}</div>}
              </div>
              <span className="teamActions">
                <button className="link" aria-label={`Subir ${i.title}`} disabled={n === 0} onClick={() => move(n, -1)}>↑</button>
                <button className="link" aria-label={`Bajar ${i.title}`} disabled={n === items.length - 1} onClick={() => move(n, 1)}>↓</button>
                <button className="link" onClick={() => remove(i.id)}>Quitar</button>
              </span>
            </li>
          ))}
        </ol>
      )}
      {drills.length > 0 && (
        <select
          className="select"
          aria-label="Agregar un ejercicio guardado"
          value=""
          onChange={(e) => {
            const d = drills.find((x) => x.id === e.target.value)
            if (d) void insert({ title: d.title, detail: d.detail, minutes: d.minutes })
          }}
        >
          <option value="">Agregar un ejercicio guardado…</option>
          {drills.map((d) => (
            <option key={d.id} value={d.id}>{d.title}</option>
          ))}
        </select>
      )}
      <form onSubmit={add} className="teamAdd">
        <input className="input" placeholder="Paso o ejercicio" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} required />
        <input className="input" placeholder="Detalle" value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={1000} />
        <input className="input teamNarrow" type="number" min={1} max={600} placeholder="Min" aria-label="Minutos" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        <button className="button buttonSecondary" type="submit">Sumar al plan</button>
        <label className="teamCheck">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          Guardarlo en la biblioteca
        </label>
      </form>
      {error && <div className="error">{error}</div>}
    </div>
  )
}
