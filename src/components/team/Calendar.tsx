'use client'

import { useCallback, useEffect, useState } from 'react'
import { kalai } from '@/lib/supabase'
import EventPlan from '@/components/team/EventPlan'
import TripPeople from '@/components/team/TripPeople'
import {
  addDays,
  dayKey,
  EVENT_COLUMNS as COLUMNS,
  monday,
  shortDay as short,
  hhmm,
  KIND_LABELS,
  listStudents,
  longDay,
  STATUS_LABELS,
  type AttendanceStatus,
  type EventKind,
  type Student,
  type TeamEvent,
} from '@/lib/team'

export default function Calendar({ schoolId }: { schoolId: string }) {
  const [week, setWeek] = useState(() => monday(new Date()))
  const [events, setEvents] = useState<TeamEvent[]>([])
  const [ahead, setAhead] = useState<TeamEvent[]>([])
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<TeamEvent | null>(null)
  const [editing, setEditing] = useState<TeamEvent | 'new' | null>(null)

  const load = useCallback(async () => {
    const [inWeek, next] = await Promise.all([
      kalai
        .from('school_events')
        .select(COLUMNS)
        .eq('school_id', schoolId)
        .gte('starts_at', week.toISOString())
        .lt('starts_at', addDays(week, 7).toISOString())
        .order('starts_at'),
      kalai
        .from('school_events')
        .select(COLUMNS)
        .eq('school_id', schoolId)
        .in('kind', ['regata', 'viaje'])
        .gte('ends_at', new Date().toISOString())
        .order('starts_at')
        .limit(8),
    ])
    if (inWeek.error || next.error) return setError('No se pudo cargar el calendario.')
    setError(null)
    setEvents(inWeek.data as TeamEvent[])
    setAhead(next.data as TeamEvent[])
  }, [schoolId, week])

  useEffect(() => {
    Promise.resolve().then(load)
  }, [load])

  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))
  const today = dayKey(new Date())

  function done(at?: Date) {
    setEditing(null)
    setSelected(null)
    if (at && dayKey(monday(at)) !== dayKey(week)) setWeek(monday(at))
    else void load()
  }

  return (
    <div className="panelStack">
      <div className="rowBetween teamActions">
        <div className="teamActions">
          <button className="button buttonSecondary" aria-label="Semana anterior" onClick={() => { setWeek(addDays(week, -7)); setSelected(null) }}>‹</button>
          <button className="button buttonSecondary" onClick={() => { setWeek(monday(new Date())); setSelected(null) }}>Hoy</button>
          <button className="button buttonSecondary" aria-label="Semana siguiente" onClick={() => { setWeek(addDays(week, 7)); setSelected(null) }}>›</button>
          <div className="sectionTitle">{short(week)} – {short(addDays(week, 6))}</div>
        </div>
        <button className="button" onClick={() => { setEditing('new'); setSelected(null) }}>Agregar actividad</button>
      </div>
      {error && <div className="error">{error}</div>}

      {editing && (
        <EventForm
          key={editing === 'new' ? 'new' : editing.id}
          schoolId={schoolId}
          event={editing === 'new' ? null : editing}
          onDone={done}
          onCancel={() => setEditing(null)}
        />
      )}

      <div className="teamWeek">
        {days.map((d) => {
          const list = events.filter((ev) => dayKey(new Date(ev.starts_at)) === dayKey(d))
          return (
            <div key={dayKey(d)} className={`teamDay${dayKey(d) === today ? ' teamToday' : ''}${list.length ? '' : ' teamDayEmpty'}`}>
              <div className="teamDayName">{d.toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric' })}</div>
              {list.map((ev) => (
                <button
                  key={ev.id}
                  className={`teamEvent kind-${ev.kind}${selected?.id === ev.id ? ' teamEventOn' : ''}`}
                  onClick={() => { setSelected(selected?.id === ev.id ? null : ev); setEditing(null) }}
                >
                  <strong>{hhmm(ev.starts_at)}</strong>
                  <span>{ev.title}</span>
                  <small>{KIND_LABELS[ev.kind]}</small>
                </button>
              ))}
            </div>
          )
        })}
      </div>

      {selected && (
        <EventDetail key={selected.id} schoolId={schoolId} event={selected} onEdit={() => setEditing(selected)} onDeleted={() => done()} />
      )}

      <section>
        <div className="sectionTitle">Próximas regatas y viajes</div>
        {ahead.length === 0 && <div className="subtitle">No hay ninguno cargado.</div>}
        <div className="teamList">
          {ahead.map((ev) => (
            <button key={ev.id} className="teamRow" onClick={() => { setWeek(monday(new Date(ev.starts_at))); setSelected(ev) }}>
              <span className="teamName">{ev.title}</span>
              <span className="teamSub">{[KIND_LABELS[ev.kind], ev.location].filter(Boolean).join(' · ')}</span>
              <span className="teamSub">{longDay(new Date(ev.starts_at))}</span>
              <span />
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}

function EventForm({
  schoolId,
  event,
  onDone,
  onCancel,
}: {
  schoolId: string
  event: TeamEvent | null
  onDone: (at: Date) => void
  onCancel: () => void
}) {
  const [kind, setKind] = useState<EventKind>(event?.kind ?? 'entrenamiento')
  const [title, setTitle] = useState(event?.title ?? '')
  const [date, setDate] = useState(() => dayKey(event ? new Date(event.starts_at) : new Date()))
  const [lastDate, setLastDate] = useState(() => (event ? dayKey(new Date(event.ends_at)) : ''))
  const [from, setFrom] = useState(event ? hhmm(event.starts_at) : '10:00')
  const [to, setTo] = useState(event ? hhmm(event.ends_at) : '17:00')
  const [location, setLocation] = useState(event?.location ?? '')
  const [notes, setNotes] = useState(event?.notes ?? '')
  const [repeatUntil, setRepeatUntil] = useState('')
  const [isKey, setIsKey] = useState(event?.is_key ?? false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const trip = kind === 'viaje' || kind === 'regata'

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const start = new Date(`${date}T${from}`)
    const end = new Date(`${trip && lastDate > date ? lastDate : date}T${to}`)
    if (end < start) return setError('El horario de fin es anterior al de inicio.')
    const base = { school_id: schoolId, kind, title: title.trim(), location: location.trim(), notes: notes.trim(), is_key: trip && isKey }
    const row = (s: Date, f: Date, series_id: string | null) => ({ ...base, starts_at: s.toISOString(), ends_at: f.toISOString(), series_id })

    setSaving(true)
    let failed
    if (event) {
      failed = (await kalai.from('school_events').update(row(start, end, event.series_id)).eq('id', event.id)).error
    } else {
      const series = repeatUntil > date ? crypto.randomUUID() : null
      const rows = [row(start, end, series)]
      for (let week = 1; series && week <= 60; week++) {
        const s = addDays(start, week * 7)
        if (dayKey(s) > repeatUntil) break
        const f = addDays(end, week * 7)
        s.setHours(start.getHours(), start.getMinutes())
        f.setHours(end.getHours(), end.getMinutes())
        rows.push(row(s, f, series))
      }
      failed = (await kalai.from('school_events').insert(rows)).error
    }
    setSaving(false)
    if (failed) return setError('No se pudo guardar.')
    onDone(start)
  }

  return (
    <form onSubmit={save} className="card teamForm">
      <div className="sectionTitle teamWide">{event ? 'Editar actividad' : 'Actividad nueva'}</div>
      <label>
        <span className="label">Tipo</span>
        <select className="select" value={kind} onChange={(e) => setKind(e.target.value as EventKind)}>
          {Object.entries(KIND_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      <label>
        <span className="label">Título</span>
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required />
      </label>
      <label>
        <span className="label">Día</span>
        <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      </label>
      {trip && (
        <label>
          <span className="label">Último día (si son varios)</span>
          <input className="input" type="date" value={lastDate} min={date} onChange={(e) => setLastDate(e.target.value)} />
        </label>
      )}
      <label>
        <span className="label">Desde</span>
        <input className="input" type="time" value={from} onChange={(e) => setFrom(e.target.value)} required />
      </label>
      <label>
        <span className="label">Hasta</span>
        <input className="input" type="time" value={to} onChange={(e) => setTo(e.target.value)} required />
      </label>
      <label>
        <span className="label">Lugar</span>
        <input className="input" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={120} />
      </label>
      {!event && (
        <label>
          <span className="label">Repetir cada semana hasta</span>
          <input className="input" type="date" value={repeatUntil} min={date} onChange={(e) => setRepeatUntil(e.target.value)} />
        </label>
      )}
      {trip && (
        <label className="teamCheck teamWide">
          <input type="checkbox" checked={isKey} onChange={(e) => setIsKey(e.target.checked)} />
          Regata o viaje clave de la temporada (se marca en el plan)
        </label>
      )}
      <label className="teamWide">
        <span className="label">Qué vamos a hacer, qué llevar</span>
        <textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
      </label>
      {error && <div className="error teamWide">{error}</div>}
      <div className="teamActions teamWide">
        <button className="button" type="submit" disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</button>
        <button className="button buttonSecondary" type="button" onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  )
}

function EventDetail({
  schoolId,
  event,
  onEdit,
  onDeleted,
}: {
  schoolId: string
  event: TeamEvent
  onEdit: () => void
  onDeleted: () => void
}) {
  const [students, setStudents] = useState<Student[] | null>(null)
  const [marks, setMarks] = useState<Map<string, AttendanceStatus>>(new Map())
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [list, { data, error: loadError }] = await Promise.all([
        listStudents(schoolId),
        kalai.from('attendance').select('student_id, status').eq('event_id', event.id),
      ])
      if (loadError) throw loadError
      setStudents(list)
      setMarks(new Map(data.map((r) => [r.student_id, r.status as AttendanceStatus])))
    } catch {
      setError('No se pudo cargar la asistencia.')
    }
  }, [schoolId, event.id])

  useEffect(() => {
    Promise.resolve().then(load)
  }, [load])

  async function mark(ids: string[], status: AttendanceStatus) {
    if (!ids.length) return
    const { error: saveError } = await kalai
      .from('attendance')
      .upsert(ids.map((student_id) => ({ event_id: event.id, student_id, status, marked_at: new Date().toISOString() })))
    if (saveError) return setError('No se pudo guardar la asistencia.')
    setError(null)
    setMarks((current) => {
      const next = new Map(current)
      for (const id of ids) next.set(id, status)
      return next
    })
  }

  async function remove(wholeSeries: boolean) {
    const question = wholeSeries
      ? '¿Borrar esta y todas las repeticiones que siguen? Se borra también su asistencia.'
      : '¿Borrar esta actividad y su asistencia?'
    if (!window.confirm(question)) return
    const q = kalai.from('school_events').delete()
    const { error: deleteError } = await (wholeSeries && event.series_id
      ? q.eq('series_id', event.series_id).gte('starts_at', event.starts_at)
      : q.eq('id', event.id))
    if (deleteError) return setError('No se pudo borrar.')
    onDeleted()
  }

  const start = new Date(event.starts_at)
  const present = [...marks.values()].filter((s) => s !== 'ausente').length

  return (
    <div className="card">
      <div className="rowBetween teamActions">
        <div>
          <div className="sectionTitle">{event.title}</div>
          <div className="teamSub">
            {[longDay(start), `${hhmm(event.starts_at)} a ${hhmm(event.ends_at)}`, event.location].filter(Boolean).join(' · ')}
          </div>
        </div>
        <div className="teamActions">
          <button className="button buttonSecondary" onClick={onEdit}>Editar</button>
          <button className="link" onClick={() => remove(false)}>Borrar</button>
          {event.series_id && <button className="link" onClick={() => remove(true)}>Borrar las que siguen</button>}
        </div>
      </div>
      {event.notes && <p className="teamNotes">{event.notes}</p>}
      {error && <div className="error">{error}</div>}
      {students && (event.kind === 'regata' || event.kind === 'viaje') && (
        <TripPeople eventId={event.id} students={students} />
      )}
      {!(event.kind === 'regata' || event.kind === 'viaje') && <EventPlan schoolId={schoolId} eventId={event.id} />}
      {students && (
        <>
          <div className="rowBetween teamActions">
            <strong>Asistencia · {present} de {students.length}</strong>
            <button
              className="button buttonSecondary"
              disabled={students.every((s) => marks.has(s.id))}
              onClick={() => mark(students.filter((s) => !marks.has(s.id)).map((s) => s.id), 'presente')}
            >
              Marcar el resto como «Vino»
            </button>
          </div>
          {students.length === 0 && <div className="subtitle">Cargá los alumnos del equipo para tomar lista.</div>}
          <div className="teamList">
            {students.map((s) => (
              <div key={s.id} className="teamAttend">
                <span className="teamName">{s.name}</span>
                <div className="segmented" role="group" aria-label={`Asistencia de ${s.name}`}>
                  {(Object.keys(STATUS_LABELS) as AttendanceStatus[]).map((status) => (
                    <button key={status} aria-pressed={marks.get(s.id) === status} onClick={() => mark([s.id], status)}>
                      {STATUS_LABELS[status]}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
