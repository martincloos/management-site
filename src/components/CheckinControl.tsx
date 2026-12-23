'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { kalai } from '@/lib/supabase'
import { normalizeKey } from '@/lib/csv'

/**
 * Check-in del evento, del lado de la organización: los horarios de cada día
 * (programar, abrir, extender, cerrar antes) y el control de quién salió,
 * quién volvió, quién lo marcó y a qué hora.
 *
 * La base decide qué horario acepta marcas y hace cumplir las reglas: un
 * horario cerrado no se toca, y uno en curso no se puede acortar a menos de
 * 10 minutos desde ahora (migración 037).
 */

type Kind = 'salida' | 'regreso'

interface Window {
  id: string
  class_id: string
  kind: Kind
  day: string
  starts_at: string
  ends_at: string
}

interface Boat {
  id: string
  full_name: string
  sail_number: string | null
  class_id: string | null
  club: string | null
}

interface Coach {
  full_name: string
  club: string | null
  classes: string | null
  user_id: string | null
}

interface Mark {
  window_id: string
  entrant_id: string
  action: 'check' | 'uncheck'
  declared_by: string | null
  source: 'app' | 'link' | 'oficina'
  declared_label: string | null
  created_at: string
}

const KINDS: { id: Kind; label: string }[] = [
  { id: 'salida', label: 'Salida' },
  { id: 'regreso', label: 'Regreso' },
]

const MINUTE = 60_000

const pad = (n: number) => String(n).padStart(2, '0')
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const hour = (iso: string) => {
  const d = new Date(iso)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const at = (day: string, time: string) => new Date(`${day}T${time}:00`).toISOString()
const dayLabel = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric', month: 'short' })
}

function eventDays(start: string, end: string) {
  const days: string[] = []
  const [y, m, d] = start.split('-').map(Number)
  for (let i = 0; i < 40; i++) {
    const day = isoDay(new Date(y, m - 1, d + i))
    if (day > end) break
    days.push(day)
  }
  return days
}

/** La hora del equipo, fuera del componente para no leerla al dibujar. */
const clock = () => Date.now()

function statusOf(w: Window, now: number) {
  if (now < new Date(w.starts_at).getTime()) return 'scheduled'
  return now > new Date(w.ends_at).getTime() ? 'closed' : 'open'
}

/** Todas las marcas de esos horarios. La tabla solo crece: hay que paginar. */
async function loadMarks(windowIds: string[]) {
  const marks: Mark[] = []
  if (windowIds.length === 0) return marks
  for (let from = 0; ; from += 1000) {
    const { data, error } = await kalai
      .from('checkin_events')
      .select('window_id, entrant_id, action, declared_by, source, declared_label, created_at')
      .in('window_id', windowIds)
      .order('created_at')
      .order('id')
      .range(from, from + 999)
    if (error) throw error
    marks.push(...((data ?? []) as Mark[]))
    if (!data || data.length < 1000) return marks
  }
}

export default function CheckinControl({
  eventId,
  startDate,
  endDate,
  userId,
  canEdit,
  locked,
}: {
  eventId: string
  startDate: string | null
  endDate: string | null
  userId: string
  canEdit: boolean
  locked: boolean
}) {
  const editable = canEdit && !locked
  const days = useMemo(() => (startDate ? eventDays(startDate, endDate ?? startDate) : []), [startDate, endDate])
  const [picked, setPicked] = useState<string | null>(null)
  const [now, setNow] = useState(() => clock())
  const today = isoDay(new Date(now))
  const day = picked ?? (days.includes(today) ? today : (days[0] ?? today))

  const [classes, setClasses] = useState<{ id: string; name: string }[] | null>(null)
  const [windows, setWindows] = useState<Window[]>([])
  const [boats, setBoats] = useState<Boat[]>([])
  const [coaches, setCoaches] = useState<Coach[]>([])
  const [marks, setMarks] = useState<Mark[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [form, setForm] = useState({ classId: '', allDays: true, salida: ['', ''], regreso: ['', ''] })
  const [filter, setFilter] = useState<'all' | 'salida' | 'regreso' | 'water'>('all')
  const [classFilter, setClassFilter] = useState('')
  const [search, setSearch] = useState('')

  const load = useCallback(async () => {
    try {
      const [cls, win, ent, coa] = await Promise.all([
        kalai.from('event_classes').select('id, name').eq('event_id', eventId).order('name'),
        kalai.from('checkin_windows').select('id, class_id, kind, day, starts_at, ends_at').eq('event_id', eventId),
        kalai
          .from('event_entrants')
          .select('id, full_name, sail_number, class_id, club')
          .eq('event_id', eventId)
          .order('sail_number')
          .limit(5000),
        kalai.from('event_coaches').select('full_name, club, classes, user_id').eq('event_id', eventId),
      ])
      for (const r of [cls, win, ent, coa]) if (r.error) throw r.error
      const allWindows = (win.data ?? []) as Window[]
      setClasses(cls.data ?? [])
      setWindows(allWindows)
      setBoats((ent.data ?? []) as Boat[])
      setCoaches((coa.data ?? []) as Coach[])
      setMarks(await loadMarks(allWindows.filter((w) => w.day === day).map((w) => w.id)))
      setError(null)
    } catch (err) {
      setError((err as { message?: string }).message ?? 'No se pudo cargar el check-in.')
    }
  }, [eventId, day])

  useEffect(() => {
    void Promise.resolve().then(load)
  }, [load])

  // En el día, se actualiza solo: lo que marcan los entrenadores tiene que verse.
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(clock())
      if (day === isoDay(new Date())) load()
    }, 20_000)
    return () => clearInterval(timer)
  }, [day, load])

  const dayWindows = windows.filter((w) => w.day === day)
  const windowFor = (classId: string, kind: Kind) => dayWindows.find((w) => w.class_id === classId && w.kind === kind)

  async function run(action: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true)
    setNotice(null)
    const { error } = await action()
    await load()
    setNow(clock())
    if (error) setError(error.message)
    setBusy(false)
  }

  const update = (w: Window, patch: Partial<Window>) =>
    run(() => kalai.from('checkin_windows').update(patch).eq('id', w.id))

  const extend = (w: Window, minutes: number) =>
    update(w, { ends_at: new Date(new Date(w.ends_at).getTime() + minutes * MINUTE).toISOString() })

  /** Abre ya por una hora. El minuto de gracia cubre relojes adelantados. */
  function openNow(classId: string, kind: Kind) {
    const starts_at = new Date(clock() - MINUTE).toISOString()
    const existing = windowFor(classId, kind)
    if (existing) {
      const ends_at = new Date(Math.max(new Date(existing.ends_at).getTime(), clock() + 60 * MINUTE)).toISOString()
      return update(existing, { starts_at, ends_at })
    }
    const ends_at = new Date(clock() + 60 * MINUTE).toISOString()
    return run(() =>
      kalai
        .from('checkin_windows')
        .insert({ event_id: eventId, class_id: classId, kind, day, starts_at, ends_at, created_by: userId }),
    )
  }

  async function program(e: React.FormEvent) {
    e.preventDefault()
    setNotice(null)
    const kinds = KINDS.filter((k) => form[k.id][0] || form[k.id][1])
    if (kinds.length === 0) return setError('Poné al menos el horario de salida o el de regreso.')
    for (const k of kinds) {
      const [from, to] = form[k.id]
      if (!from || !to || to <= from) return setError(`${k.label}: completá desde y hasta, en ese orden.`)
    }
    setBusy(true)
    let created = 0
    let changed = 0
    let closed = 0
    const failures: string[] = []
    const inserts: object[] = []
    for (const d of form.allDays ? days : [day]) {
      for (const c of classes ?? []) {
        if (form.classId && c.id !== form.classId) continue
        for (const k of kinds) {
          const [from, to] = form[k.id]
          const starts_at = at(d, from)
          const ends_at = at(d, to)
          const existing = windows.find((w) => w.day === d && w.class_id === c.id && w.kind === k.id)
          if (!existing) {
            // Un horario que ya pasó nacería cerrado y no se podría corregir.
            if (new Date(ends_at).getTime() <= clock()) closed++
            else
              inserts.push({
                event_id: eventId,
                class_id: c.id,
                kind: k.id,
                day: d,
                starts_at,
                ends_at,
                created_by: userId,
              })
          } else if (statusOf(existing, clock()) === 'closed') closed++
          else {
            const { error } = await kalai.from('checkin_windows').update({ starts_at, ends_at }).eq('id', existing.id)
            if (error) failures.push(error.message)
            else changed++
          }
        }
      }
    }
    if (inserts.length) {
      const { error } = await kalai.from('checkin_windows').insert(inserts)
      if (error) failures.push(error.message)
      else created = inserts.length
    }
    await load()
    setNow(clock())
    setError(failures[0] ?? null)
    setNotice(
      `${created} horarios nuevos, ${changed} actualizados` +
        (closed ? `, ${closed} sin tocar porque ya pasaron` : '') +
        '.',
    )
    setBusy(false)
  }

  // Control del día: la última marca de cada barco en cada horario es la que vale.
  const latest = new Map<string, Mark>()
  for (const m of marks) latest.set(`${m.window_id}:${m.entrant_id}`, m)
  const markOf = (b: Boat, kind: Kind) => {
    const w = b.class_id ? windowFor(b.class_id, kind) : undefined
    return w ? latest.get(`${w.id}:${b.id}`) : undefined
  }
  const done = (b: Boat, kind: Kind) => markOf(b, kind)?.action === 'check'
  const onWater = (b: Boat) => done(b, 'salida') && !done(b, 'regreso')
  const who = (m: Mark) => {
    if (m.source === 'link') return 'Por su link'
    if (m.source === 'oficina') return m.declared_label ?? 'Oficina'
    return coaches.find((c) => c.user_id === m.declared_by)?.full_name ?? 'Otra persona'
  }

  // Marca de oficina: para cuando la app falla. Vale también con el horario cerrado.
  const canOffice = canEdit && day <= today

  async function office(ids: string[], classId: string, kind: Kind, checked: boolean) {
    const w = windowFor(classId, kind)
    if (!w || ids.length === 0) return
    await run(() =>
      kalai.rpc('office_checkin_batch', { p_window_id: w.id, p_entrant_ids: ids, p_checked: checked }),
    )
  }

  async function officeAll(list: Boat[], classId: string, kind: Kind) {
    const missing = list.filter((b) => !done(b, kind)).map((b) => b.id)
    const label = kind === 'salida' ? 'la salida' : 'el regreso'
    if (!window.confirm(`¿Marcar ${label} de ${missing.length} barco(s) desde la oficina?`)) return
    await office(missing, classId, kind, true)
  }

  const expected = boats.filter((b) => dayWindows.some((w) => w.class_id === b.class_id))
  const className = (id: string) => classes?.find((c) => c.id === id)?.name ?? ''
  const coachNames = (classId: string, club: string) =>
    coaches
      .filter(
        (c) =>
          c.classes?.toLowerCase() === className(classId).toLowerCase() && c.club?.toLowerCase() === club.toLowerCase(),
      )
      .map((c) => c.full_name)
      .join(', ')

  const words = search.split(/\s+/).map(normalizeKey).filter(Boolean)
  const shown = expected.filter((b) => {
    if (classFilter && b.class_id !== classFilter) return false
    if (words.length) {
      const text = normalizeKey(
        [b.full_name, b.sail_number, b.club, coachNames(b.class_id!, b.club ?? '')].join(' '),
      )
      if (!words.every((w) => text.includes(w))) return false
    }
    if (filter === 'water') return onWater(b)
    if (filter === 'all') return true
    return !!windowFor(b.class_id!, filter) && !done(b, filter)
  })

  const groups = new Map<string, { classId: string; club: string; boats: Boat[] }>()
  for (const b of shown) {
    const key = `${b.class_id}|${(b.club ?? '').toLowerCase()}`
    if (!groups.has(key)) groups.set(key, { classId: b.class_id!, club: b.club ?? 'Sin club', boats: [] })
    groups.get(key)!.boats.push(b)
  }
  const sortedGroups = Array.from(groups.values()).sort(
    (a, b) => className(a.classId).localeCompare(className(b.classId)) || a.club.localeCompare(b.club),
  )

  function cell(classId: string, kind: Kind) {
    const w = windowFor(classId, kind)
    const state = w ? statusOf(w, now) : null
    const canOpen = editable && day === today && state !== 'open' && state !== 'closed'
    // Cerrar antes: deja 10 minutos, que es lo mínimo que permite la base.
    const canClose = w && new Date(w.ends_at).getTime() - now > 11 * MINUTE
    return (
      <div className="chkCell">
        <span className={state === 'open' ? 'chkState chkOpen' : 'chkState'}>
          {!w && 'Sin horario'}
          {w && state === 'scheduled' && `Programado ${hour(w.starts_at)}–${hour(w.ends_at)}`}
          {w && state === 'open' && `Abierto hasta ${hour(w.ends_at)}`}
          {w && state === 'closed' && `Cerrado · ${hour(w.starts_at)}–${hour(w.ends_at)}`}
        </span>
        {editable && (
          <span className="chkActions">
            {canOpen && (
              <button type="button" className="link" disabled={busy} onClick={() => openNow(classId, kind)}>
                Abrir ahora
              </button>
            )}
            {w && state === 'open' && (
              <>
                <button type="button" className="link" disabled={busy} onClick={() => extend(w, 15)}>
                  +15 min
                </button>
                <button type="button" className="link" disabled={busy} onClick={() => extend(w, 30)}>
                  +30 min
                </button>
                {canClose && (
                  <button
                    type="button"
                    className="link"
                    disabled={busy}
                    onClick={() => update(w, { ends_at: new Date(clock() + 10.5 * MINUTE).toISOString() })}
                  >
                    Cerrar en 10 min
                  </button>
                )}
              </>
            )}
            {w && state === 'scheduled' && (
              <button
                type="button"
                className="link linkDanger"
                disabled={busy}
                onClick={() => run(() => kalai.from('checkin_windows').delete().eq('id', w.id))}
              >
                Borrar
              </button>
            )}
          </span>
        )}
      </div>
    )
  }

  function markCell(b: Boat, kind: Kind, label: string) {
    const m = markOf(b, kind)
    const checked = m?.action === 'check'
    return (
      <span className={m?.action === 'check' ? 'chkMark chkMarkOk' : 'chkMark'}>
        <b>{label}</b>{' '}
        {!b.class_id || !windowFor(b.class_id, kind)
          ? '—'
          : !m
            ? 'Falta'
            : `${m.action === 'check' ? '✓' : 'Desmarcado'} ${hour(m.created_at)} · ${who(m)}`}
        {canOffice && b.class_id && windowFor(b.class_id, kind) && (
          <button
            type="button"
            className="link chkOffice"
            disabled={busy}
            aria-label={`${checked ? 'Desmarcar' : 'Marcar'} ${label.toLowerCase()} de ${b.full_name}`}
            onClick={() => office([b.id], b.class_id!, kind, !checked)}
          >
            {checked ? 'Desmarcar' : 'Marcar'}
          </button>
        )}
      </span>
    )
  }

  if (classes === null) return <p className="muted">{error ?? 'Cargando…'}</p>

  if (!startDate)
    return <p className="muted">Primero cargá las fechas del evento: los horarios del check-in son por día.</p>

  if (classes.length === 0)
    return <p className="muted">Primero cargá los inscriptos: los horarios del check-in son por clase.</p>

  const count = (kind: Kind) => {
    const list = expected.filter((b) => windowFor(b.class_id!, kind))
    return list.length ? `${list.filter((b) => done(b, kind)).length}/${list.length}` : '—'
  }

  return (
    <>
      <section className="card">
        <h2 className="sectionTitle">Horarios de check-in</h2>
        <p className="muted">
          Los entrenadores solo pueden marcar mientras el horario está abierto. Uno cerrado queda como registro y no se
          puede cambiar.
        </p>
        <div className="chkDays">
          {days.map((d) => (
            <button
              key={d}
              type="button"
              className={d === day ? 'chkDay chkDayOn' : 'chkDay'}
              aria-pressed={d === day}
              onClick={() => {
                setPicked(d)
                setNotice(null)
              }}
            >
              {d === today ? 'Hoy' : dayLabel(d)}
            </button>
          ))}
        </div>

        <div>
          {classes.map((c) => (
            <div key={c.id} className="chkClass">
              <strong>{c.name}</strong>
              {KINDS.map((k) => (
                <div key={k.id}>
                  <span className="chkKind">{k.label}</span>
                  {cell(c.id, k.id)}
                </div>
              ))}
            </div>
          ))}
        </div>

        {editable && (
          <form className="rowEditor" onSubmit={program}>
            <h3 className="subsectionTitle">Programar horarios</h3>
            <div className="editorGrid">
              <label>
                <span className="label">Clase</span>
                <select
                  className="select"
                  value={form.classId}
                  onChange={(e) => setForm({ ...form, classId: e.target.value })}
                >
                  <option value="">Todo el evento</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="label">Días</span>
                <select
                  className="select"
                  value={form.allDays ? 'all' : 'one'}
                  onChange={(e) => setForm({ ...form, allDays: e.target.value === 'all' })}
                >
                  <option value="all">Todos los días del evento</option>
                  <option value="one">Solo {dayLabel(day)}</option>
                </select>
              </label>
              {KINDS.flatMap((k) =>
                [0, 1].map((i) => (
                  <label key={`${k.id}${i}`}>
                    <span className="label">
                      {k.label}: {i === 0 ? 'desde' : 'hasta'}
                    </span>
                    <input
                      className="input"
                      type="time"
                      value={form[k.id][i]}
                      onChange={(e) => {
                        const next = [...form[k.id]]
                        next[i] = e.target.value
                        setForm({ ...form, [k.id]: next })
                      }}
                    />
                  </label>
                )),
              )}
            </div>
            <button type="submit" className="button" disabled={busy}>
              {busy ? 'Guardando…' : 'Programar'}
            </button>
          </form>
        )}
        {notice && <p className="muted">{notice}</p>}
        {error && <p className="error">{error}</p>}
      </section>

      <section className="card">
        <h2 className="sectionTitle">Control del {dayLabel(day)}</h2>
        {expected.length === 0 ? (
          <p className="muted">Ese día no tiene horarios de check-in.</p>
        ) : (
          <>
            <div className="stats">
              <div className="stat">
                <span className="statValue">{count('salida')}</span>
                <span className="statLabel">Salieron</span>
              </div>
              <div className="stat">
                <span className="statValue">{count('regreso')}</span>
                <span className="statLabel">Volvieron</span>
              </div>
              <div className="stat">
                <span className="statValue">{expected.filter(onWater).length}</span>
                <span className="statLabel">Salieron y no volvieron</span>
              </div>
            </div>
            {canOffice && (
              <p className="muted">
                Si a un entrenador no le anda la app, marcalo acá: queda registrado que se hizo desde la oficina.
              </p>
            )}
            <div className="listFilters">
              <input
                className="input"
                type="search"
                placeholder="Buscar por navegante, vela, club o entrenador"
                aria-label="Buscar en el control"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select className="select" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
                <option value="all">Todos los barcos</option>
                <option value="salida">Falta la salida</option>
                <option value="regreso">Falta el regreso</option>
                <option value="water">Salieron y no volvieron</option>
              </select>
              <select className="select" value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
                <option value="">Todas las clases</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            {sortedGroups.length === 0 && <p className="muted">No hay barcos en esta vista.</p>}
            {sortedGroups.map((g) => (
              <div key={`${g.classId}|${g.club}`} className="accGroup">
                <div>
                  <strong>
                    {className(g.classId)} · {g.club}
                  </strong>
                  <p className="muted">{coachNames(g.classId, g.club) || 'Sin entrenador acreditado'}</p>
                  {canOffice && (
                    <span className="chkActions">
                      {KINDS.filter((k) => windowFor(g.classId, k.id) && g.boats.some((b) => !done(b, k.id))).map((k) => (
                        <button
                          key={k.id}
                          type="button"
                          className="link"
                          disabled={busy}
                          onClick={() => officeAll(g.boats, g.classId, k.id)}
                        >
                          Marcar {k.label.toLowerCase()} a todos
                        </button>
                      ))}
                    </span>
                  )}
                </div>
                {g.boats.map((b) => (
                  <div key={b.id} className="chkBoat">
                    <span className="accSail">{b.sail_number ?? '—'}</span>
                    <span>{b.full_name}</span>
                    {markCell(b, 'salida', 'Salida')}
                    {markCell(b, 'regreso', 'Regreso')}
                  </div>
                ))}
              </div>
            ))}
          </>
        )}
      </section>
    </>
  )
}
