'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { kalai } from '@/lib/supabase'
import { cleanText, normalizeKey, parseFlexibleDate } from '@/lib/csv'
import { requestMail, type MailOutcome } from '@/lib/sendMail.client'
import MailResult from '@/components/MailResult'
import SinEntrenador from '@/components/SinEntrenador'

/**
 * Acreditación de un entrenador (KALAI-ANALYTICS.md, "Evento: listas,
 * acreditación y check-in"): sus datos, su club y clase, los alumnos que le
 * tocan (con los de dos clubes para confirmar), los que faltan, y el link de
 * invitación. Club + clase definen los alumnos; la base arma las
 * asignaciones del check-in cuando el entrenador vincula su cuenta.
 */

interface Coach {
  id: string
  full_name: string
  email: string | null
  phone: string | null
  club: string | null
  classes: string | null
  emergency_name: string | null
  emergency_phone: string | null
  accredited_at: string | null
  invited_at: string | null
  linked_at: string | null
  user_id: string | null
}

interface Entrant {
  id: string
  full_name: string
  sail_number: string | null
  class: string | null
  club: string | null
  birth_date: string | null
  added_at_accreditation: boolean
  contact_email: string | null
}

/** Un entrenador son una o más filas de `event_coaches`, una por clase. */
interface Person {
  key: string
  name: string
  rows: Coach[]
}

interface Assignment {
  id: string | null
  class: string
  club: string
}

interface Draft {
  full_name: string
  email: string
  phone: string
  emergency_name: string
  emergency_phone: string
  assignments: Assignment[]
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  normalizeKey(a ?? '') === normalizeKey(b ?? '')

/** "AHS/YCB" → ["AHS", "YCB"]; un club solo, él mismo. */
const clubParts = (club: string | null) => (club ?? '').split(/\s*[/-]\s*/).filter(Boolean)

function personKey(c: Coach) {
  return c.email ? c.email.toLowerCase() : normalizeKey(c.full_name)
}

function uniq(values: (string | null)[]) {
  const seen = new Map<string, string>()
  for (const v of values) if (v && !seen.has(normalizeKey(v))) seen.set(normalizeKey(v), v)
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
}

const emptyDraft: Draft = {
  full_name: '',
  email: '',
  phone: '',
  emergency_name: '',
  emergency_phone: '',
  assignments: [{ id: null, class: '', club: '' }],
}

function draftOf(p: Person): Draft {
  const first = p.rows[0]
  const pick = (k: 'email' | 'phone' | 'emergency_name' | 'emergency_phone') => p.rows.find((r) => r[k])?.[k] ?? ''
  return {
    full_name: first.full_name,
    email: pick('email'),
    phone: pick('phone'),
    emergency_name: pick('emergency_name'),
    emergency_phone: pick('emergency_phone'),
    assignments: p.rows.map((r) => ({ id: r.id, class: r.classes ?? '', club: r.club ?? '' })),
  }
}

export default function Acreditacion({
  eventId,
  userId,
  canEdit,
  locked,
}: {
  eventId: string
  userId: string
  canEdit: boolean
  locked: boolean
}) {
  const editable = canEdit && !locked
  const [coaches, setCoaches] = useState<Coach[] | null>(null)
  const [entrants, setEntrants] = useState<Entrant[]>([])
  const [selected, setSelected] = useState<string | 'new' | null>(null)
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [dirty, setDirty] = useState(false)
  const [search, setSearch] = useState('')
  const [coachSearch, setCoachSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [invite, setInvite] = useState<MailOutcome | null>(null)
  const [view, setView] = useState<'coaches' | 'solo'>('coaches')

  const load = useCallback(async () => {
    const [c, e] = await Promise.all([
      kalai.from('event_coaches').select('*').eq('event_id', eventId).order('full_name'),
      kalai
        .from('event_entrants')
        .select('id, full_name, sail_number, class, club, birth_date, added_at_accreditation, contact_email')
        .eq('event_id', eventId)
        .order('sail_number'),
    ])
    setCoaches((c.data ?? []) as Coach[])
    setEntrants((e.data ?? []) as Entrant[])
    return (c.data ?? []) as Coach[]
  }, [eventId])

  useEffect(() => {
    // load() es async: los setState ocurren después del await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  const people = useMemo(() => {
    const map = new Map<string, Person>()
    for (const c of coaches ?? []) {
      const key = personKey(c)
      const p = map.get(key) ?? { key, name: c.full_name, rows: [] }
      p.rows.push(c)
      map.set(key, p)
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name))
  }, [coaches])

  const person = people.find((p) => p.key === selected) ?? null

  // Cada palabra tiene que aparecer en algún dato: "perez yco" encuentra igual.
  const words = coachSearch.split(/\s+/).map(normalizeKey).filter(Boolean)
  const found = people.filter((p) => {
    const text = normalizeKey(p.rows.flatMap((r) => [r.full_name, r.email, r.phone, r.club, r.classes]).join(' '))
    return words.every((w) => text.includes(w))
  })
  const classes = useMemo(() => uniq(entrants.map((e) => e.class)), [entrants])
  const clubs = useMemo(() => uniq(entrants.flatMap((e) => clubParts(e.club))), [entrants])
  const pendingDual = useMemo(() => entrants.filter((e) => clubParts(e.club).length > 1), [entrants])

  /** Barcos cuyo club y clase no tienen ningún entrenador acreditado. */
  const uncovered = useMemo(() => {
    const groups = new Map<string, { club: string; cls: string; n: number }>()
    for (const e of entrants) {
      if (clubParts(e.club).length > 1) continue
      const covered = (coaches ?? []).some((c) => c.accredited_at && same(c.club, e.club) && same(c.classes, e.class))
      if (covered) continue
      const k = `${normalizeKey(e.club ?? '')}|${normalizeKey(e.class ?? '')}`
      const g = groups.get(k) ?? { club: e.club ?? 'Sin club', cls: e.class ?? 'sin clase', n: 0 }
      g.n++
      groups.set(k, g)
    }
    return Array.from(groups.values()).sort((a, b) => b.n - a.n)
  }, [entrants, coaches])

  const uncoveredIds = useMemo(
    () =>
      new Set(
        entrants
          .filter(
            (e) =>
              clubParts(e.club).length <= 1 &&
              !(coaches ?? []).some((c) => c.accredited_at && same(c.club, e.club) && same(c.classes, e.class)),
          )
          .map((e) => e.id),
      ),
    [entrants, coaches],
  )

  function open(key: string | 'new') {
    setError(null)
    setInvite(null)
    setSearch('')
    setDirty(false)
    setSelected(key)
    const p = people.find((x) => x.key === key)
    setDraft(p ? draftOf(p) : emptyDraft)
  }

  function change(patch: Partial<Draft>) {
    setDraft((d) => ({ ...d, ...patch }))
    setDirty(true)
    setInvite(null)
  }

  async function savePerson(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const name = cleanText(draft.full_name)
    const assignments = draft.assignments.map((a) => ({ ...a, class: cleanText(a.class), club: cleanText(a.club) }))
    if (!name) return setError('Falta el nombre.')
    if (assignments.some((a) => !a.class || !a.club)) return setError('Completá la clase y el club.')
    const base = {
      full_name: name,
      email: cleanText(draft.email).toLowerCase() || null,
      phone: cleanText(draft.phone) || null,
      emergency_name: cleanText(draft.emergency_name) || null,
      emergency_phone: cleanText(draft.emergency_phone) || null,
    }
    setBusy(true)
    let failed: string | null = null
    for (const a of assignments) {
      const payload = { ...base, club: a.club, classes: a.class }
      const { error } = a.id
        ? await kalai.from('event_coaches').update(payload).eq('id', a.id)
        : await kalai.from('event_coaches').insert({
            ...payload,
            event_id: eventId,
            created_by: userId,
            // Una clase nueva hereda lo que ya tenía la persona.
            user_id: person?.rows.find((r) => r.user_id)?.user_id ?? null,
          })
      if (error) failed = error.message
    }
    const removed = (person?.rows ?? []).filter((r) => !assignments.some((a) => a.id === r.id))
    if (!failed && removed.length) {
      const { error } = await kalai
        .from('event_coaches')
        .delete()
        .in(
          'id',
          removed.map((r) => r.id),
        )
      if (error) failed = error.message
    }
    const fresh = await load()
    setBusy(false)
    if (failed) return setError(failed)
    const key = base.email ?? normalizeKey(name)
    const rows = fresh.filter((c) => personKey(c) === key)
    setSelected(key)
    setDraft(draftOf({ key, name, rows }))
    setDirty(false)
  }

  async function updateEntrant(id: string, patch: Partial<Entrant>) {
    setError(null)
    const { error, data } = await kalai.from('event_entrants').update(patch).eq('id', id).select('id')
    if (error) {
      setError(
        error.code === '23505'
          ? `Ya hay otro barco de esa clase con la vela ${patch.sail_number ?? ''}.`
          : error.message,
      )
    } else if (!data?.length) {
      setError('No tenés permiso para cambiar este barco.')
    }
    await load()
  }

  /** Acredita y, si hay email, le manda la invitación en el mismo paso. */
  async function accredit() {
    if (!person) return
    setBusy(true)
    setError(null)
    const { error } = await kalai
      .from('event_coaches')
      .update({ accredited_at: new Date().toISOString(), accredited_by: userId })
      .in(
        'id',
        person.rows.map((r) => r.id),
      )
    if (error) {
      setError(error.message)
      await load()
      setBusy(false)
      return
    }
    await sendInvite()
  }

  async function sendInvite() {
    const row = person?.rows.find((r) => r.email)
    if (!row) {
      await load()
      setBusy(false)
      return
    }
    setBusy(true)
    setError(null)
    const out = await requestMail('/api/acreditacion/invitar', { coachId: row.id })
    if (out.link === undefined) setError(out.error)
    else setInvite(out)
    await load()
    setBusy(false)
  }

  if (coaches === null) return <div className="subtitle">Cargando…</div>

  const accredited = people.filter((p) => p.rows.every((r) => r.accredited_at)).length
  const savedRows = person?.rows ?? []
  const isAccredited = savedRows.length > 0 && savedRows.every((r) => r.accredited_at)

  return (
    <div className="listPanel">
      <div className="listTitle">
        <div>
          <div className="sectionTitle">Acreditación</div>
          <div className="subtitle">Elegí el entrenador que tenés adelante, o cargalo si no está.</div>
        </div>
        {editable && view === 'coaches' && (
          <button className="button" onClick={() => open('new')}>
            Nuevo entrenador
          </button>
        )}
      </div>

      {locked && <div className="notice">El evento está bloqueado hasta registrar el pago.</div>}

      <div className="stats">
        <div className="stat">
          <div className="statValue">
            {accredited}/{people.length}
          </div>
          <div className="statLabel">Entrenadores acreditados</div>
        </div>
        <div className="stat">
          <div className="statValue">
            {entrants.length - uncovered.reduce((s, g) => s + g.n, 0) - pendingDual.length}
          </div>
          <div className="statLabel">Barcos con entrenador</div>
        </div>
        <div className="stat">
          <div className="statValue">{uncovered.reduce((s, g) => s + g.n, 0)}</div>
          <div className="statLabel">Barcos sin entrenador</div>
        </div>
        <div className="stat">
          <div className="statValue">{pendingDual.length}</div>
          <div className="statLabel">Con dos clubes, sin confirmar</div>
        </div>
      </div>

      <div className="chkDays">
        {(
          [
            ['coaches', 'Entrenadores'],
            ['solo', 'Sin entrenador'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={view === id ? 'chkDay chkDayOn' : 'chkDay'}
            aria-pressed={view === id}
            onClick={() => setView(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {view === 'solo' ? (
        <SinEntrenador
          eventId={eventId}
          userId={userId}
          editable={editable}
          entrants={entrants}
          uncovered={uncoveredIds}
        />
      ) : (
      <div className="accLayout">
        <div className="accList">
          {people.length === 0 && <div className="subtitle">Todavía no hay entrenadores cargados.</div>}
          {people.length > 0 && (
            <input
              className="input"
              type="search"
              placeholder="Buscar por nombre, club o clase"
              aria-label="Buscar entrenador"
              value={coachSearch}
              onChange={(e) => setCoachSearch(e.target.value)}
            />
          )}
          {people.length > 0 && found.length === 0 && (
            <div className="subtitle">Ningún entrenador coincide. Si no está, cargalo con Nuevo entrenador.</div>
          )}
          <div className="accScroll">
            {found.map((p) => {
              const done = p.rows.every((r) => r.accredited_at)
              const linked = p.rows.some((r) => r.user_id)
              const invited = p.rows.some((r) => r.invited_at)
              return (
                <button
                  key={p.key}
                  type="button"
                  className={selected === p.key ? 'accItem accItemOpen' : 'accItem'}
                  onClick={() => open(p.key)}
                >
                  <span className="cellStrong">{p.name}</span>
                  <span className="cellSub">
                    {p.rows.map((r) => `${r.classes ?? '—'} · ${r.club ?? '—'}`).join(' / ')}
                  </span>
                  <span className={done ? 'accState accStateOk' : 'accState'}>
                    {linked ? 'Con cuenta' : invited ? 'Invitado' : done ? 'Acreditado' : 'Pendiente'}
                  </span>
                </button>
              )
            })}
          </div>
          {uncovered.length > 0 && (
            <details className="reviewItem">
              <summary>
                <span className="cellStrong">{uncovered.length} club y clase sin entrenador acreditado</span>
              </summary>
              <ul>
                {uncovered.map((g) => (
                  <li key={g.club + g.cls}>
                    {g.club} · {g.cls}: {g.n}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>

        <div className="accDetail">
          {selected === null ? (
            <div className="subtitle">Elegí un entrenador de la lista.</div>
          ) : (
            <>
              <form className="rowEditor" onSubmit={savePerson}>
                <fieldset className="editorGroup">
                  <legend>1. El entrenador</legend>
                  <div className="editorGrid">
                    {(
                      [
                        ['full_name', 'Nombre y apellido *', 'text'],
                        ['email', 'Email (para la invitación)', 'email'],
                        ['phone', 'Teléfono', 'tel'],
                        ['emergency_name', 'Contacto de emergencia', 'text'],
                        ['emergency_phone', 'Teléfono de emergencia', 'tel'],
                      ] as const
                    ).map(([key, label, type]) => (
                      <label key={key}>
                        <span className="label">{label}</span>
                        <input
                          className="input"
                          type={type}
                          value={draft[key]}
                          disabled={!editable}
                          onChange={(e) => change({ [key]: e.target.value })}
                        />
                      </label>
                    ))}
                  </div>
                </fieldset>
                <fieldset className="editorGroup">
                  <legend>2. Club y clase</legend>
                  {draft.assignments.map((a, i) => (
                    <div key={a.id ?? `new-${i}`} className="accAssign">
                      {(
                        [
                          ['class', 'Clase', 'acc-classes'],
                          ['club', 'Club', 'acc-clubs'],
                        ] as const
                      ).map(([key, label, list]) => (
                        <label key={key}>
                          <span className="label">{label}</span>
                          <input
                            className="input"
                            list={list}
                            value={a[key]}
                            disabled={!editable}
                            onChange={(e) =>
                              change({
                                assignments: draft.assignments.map((x, j) =>
                                  j === i ? { ...x, [key]: e.target.value } : x,
                                ),
                              })
                            }
                          />
                        </label>
                      ))}
                      {editable && draft.assignments.length > 1 && (
                        <button
                          type="button"
                          className="link linkDanger"
                          onClick={() => change({ assignments: draft.assignments.filter((_, j) => j !== i) })}
                        >
                          Quitar
                        </button>
                      )}
                    </div>
                  ))}
                  <datalist id="acc-classes">
                    {classes.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                  <datalist id="acc-clubs">
                    {clubs.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                  {editable && (
                    <button
                      type="button"
                      className="link"
                      onClick={() =>
                        change({
                          assignments: [...draft.assignments, { id: null, class: '', club: draft.assignments[0].club }],
                        })
                      }
                    >
                      + Entrena otra clase
                    </button>
                  )}
                </fieldset>
                {editable && (dirty || selected === 'new') && (
                  <div className="editorActions">
                    <button className="button" type="submit" disabled={busy}>
                      {busy ? 'Guardando…' : 'Guardar y ver alumnos'}
                    </button>
                    <button className="button buttonSecondary" type="button" onClick={() => setSelected(null)}>
                      Cancelar
                    </button>
                  </div>
                )}
              </form>

              {error && <div className="error">{error}</div>}

              {person && !dirty && (
                <>
                  <div className="subsectionTitle">3. Sus alumnos: ¿están bien? ¿falta alguno?</div>
                  {person.rows.map((r) => (
                    <StudentGroup
                      key={r.id}
                      coach={r}
                      entrants={entrants}
                      others={uniq(
                        coaches
                          .filter(
                            (c) => personKey(c) !== person.key && same(c.club, r.club) && same(c.classes, r.classes),
                          )
                          .map((c) => c.full_name),
                      )}
                      clubs={clubs}
                      editable={editable}
                      onUpdate={updateEntrant}
                    />
                  ))}

                  {editable && (
                    <AddStudent
                      eventId={eventId}
                      userId={userId}
                      rows={person.rows}
                      entrants={entrants}
                      search={search}
                      onSearch={setSearch}
                      onUpdate={updateEntrant}
                      onAdded={load}
                    />
                  )}

                  <div className="subsectionTitle">4. Acreditar e invitar</div>
                  {editable && (
                    <div className="editorActions">
                      <button className="button" type="button" onClick={accredit} disabled={busy || isAccredited}>
                        {isAccredited ? 'Acreditado' : busy ? 'Acreditando…' : draft.email ? 'Acreditar y mandar invitación' : 'Acreditar'}
                      </button>
                      <button
                        className="button buttonSecondary"
                        type="button"
                        onClick={sendInvite}
                        disabled={busy || !isAccredited || !draft.email}
                      >
                        {savedRows.some((r) => r.invited_at) ? 'Reenviar invitación' : 'Mandar invitación'}
                      </button>
                    </div>
                  )}
                  {!draft.email && <div className="subtitle">Para invitarlo falta el email.</div>}
                  {invite && <MailResult result={invite} />}
                </>
              )}
            </>
          )}
        </div>
      </div>
      )}
    </div>
  )
}

function StudentGroup({
  coach,
  entrants,
  others,
  clubs,
  editable,
  onUpdate,
}: {
  coach: Coach
  entrants: Entrant[]
  others: string[]
  clubs: string[]
  editable: boolean
  onUpdate: (id: string, patch: Partial<Entrant>) => Promise<void>
}) {
  const [moving, setMoving] = useState<string | null>(null)
  const inClass = entrants.filter((e) => same(e.class, coach.classes))
  const mine = inClass.filter((e) => same(e.club, coach.club))
  const dual = inClass.filter((e) => {
    const parts = clubParts(e.club)
    return parts.length > 1 && parts.some((p) => same(p, coach.club))
  })

  const sail = (e: Entrant) => (
    <input
      key={`${e.id}-${e.sail_number}`}
      className="input accSail"
      aria-label={`Vela de ${e.full_name}`}
      placeholder="Vela"
      defaultValue={e.sail_number ?? ''}
      disabled={!editable}
      onBlur={(ev) => {
        const v = cleanText(ev.target.value) || null
        if (v !== e.sail_number) onUpdate(e.id, { sail_number: v })
      }}
    />
  )

  return (
    <div className="accGroup">
      <div>
        <span className="cellStrong">
          {coach.classes} · {coach.club}: {mine.length} {mine.length === 1 ? 'barco' : 'barcos'}
        </span>
        {others.length > 0 && <span className="cellSub">También los entrena: {others.join(', ')}</span>}
      </div>

      {dual.length > 0 && (
        <div className="accDual">
          <div className="cellWarn">Anotados con dos clubes: ¿van con vos?</div>
          {dual.map((e) => (
            <div key={e.id} className="accStudent">
              {sail(e)}
              <div>
                <span className="cellStrong">{e.full_name}</span>
                <span className="cellSub">{e.club}</span>
              </div>
              {editable && (
                <div className="accActions">
                  <button
                    className="button buttonSecondary"
                    type="button"
                    onClick={() => onUpdate(e.id, { club: coach.club })}
                  >
                    Va conmigo
                  </button>
                  {clubParts(e.club)
                    .filter((p) => !same(p, coach.club))
                    .map((p) => (
                      <button key={p} className="link" type="button" onClick={() => onUpdate(e.id, { club: p })}>
                        Va con {p}
                      </button>
                    ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {mine.length === 0 && dual.length === 0 && (
        <div className="subtitle">No hay inscriptos con esa clase y ese club. Buscalos abajo.</div>
      )}

      {mine.map((e) => (
        <div key={e.id} className="accStudent">
          {sail(e)}
          <div>
            <span className="cellStrong">{e.full_name}</span>
            {e.added_at_accreditation && <span className="cellSub">Inscripto en la acreditación</span>}
          </div>
          {editable &&
            (moving === e.id ? (
              <div className="accActions">
                <input
                  className="input"
                  list="acc-clubs"
                  placeholder="Club correcto"
                  autoFocus
                  onKeyDown={(ev) => {
                    const v = cleanText(ev.currentTarget.value)
                    if (ev.key === 'Enter' && v) {
                      const known = clubs.find((c) => same(c, v))
                      onUpdate(e.id, { club: known ?? v })
                      setMoving(null)
                    }
                    if (ev.key === 'Escape') setMoving(null)
                  }}
                />
                <button className="link" type="button" onClick={() => setMoving(null)}>
                  Cancelar
                </button>
              </div>
            ) : (
              <div className="accActions">
                <button className="link" type="button" onClick={() => setMoving(e.id)}>
                  No es de este club
                </button>
              </div>
            ))}
        </div>
      ))}
    </div>
  )
}

function AddStudent({
  eventId,
  userId,
  rows,
  entrants,
  search,
  onSearch,
  onUpdate,
  onAdded,
}: {
  eventId: string
  userId: string
  rows: Coach[]
  entrants: Entrant[]
  search: string
  onSearch: (v: string) => void
  onUpdate: (id: string, patch: Partial<Entrant>) => Promise<void>
  onAdded: () => Promise<unknown>
}) {
  const [target, setTarget] = useState(0)
  const [creating, setCreating] = useState(false)
  const [values, setValues] = useState({ name: '', sail: '', birth: '', dni: '', phone: '', reason: '' })
  const [error, setError] = useState<string | null>(null)
  const coach = rows[target] ?? rows[0]

  const q = normalizeKey(search)
  const results =
    q.length < 2
      ? []
      : entrants
          .filter((e) => !(same(e.club, coach.club) && same(e.class, coach.classes)))
          .filter((e) => normalizeKey(`${e.full_name} ${e.sail_number ?? ''}`).includes(q))
          .slice(0, 8)

  async function add(e: Entrant) {
    const from = `${e.class ?? 'sin clase'} · ${e.club ?? 'sin club'}`
    if (!window.confirm(`${e.full_name} figura en ${from}. ¿Pasarlo a ${coach.classes} · ${coach.club}?`)) return
    await onUpdate(e.id, { class: coach.classes, club: coach.club })
    onSearch('')
  }

  async function create(ev: React.FormEvent) {
    ev.preventDefault()
    setError(null)
    const name = cleanText(values.name)
    if (!name) return setError('Falta el nombre.')
    if (!cleanText(values.reason)) return setError('Anotá por qué no estaba inscripto.')
    const birth = values.birth ? parseFlexibleDate(values.birth) : null
    const { data, error } = await kalai
      .from('event_entrants')
      .insert({
        event_id: eventId,
        created_by: userId,
        full_name: name,
        sail_number: cleanText(values.sail) || null,
        class: coach.classes,
        club: coach.club,
        birth_date: birth,
        dni: cleanText(values.dni) || null,
        contact_phone: cleanText(values.phone) || null,
        notes: `Inscripto en la acreditación: ${cleanText(values.reason)}`,
        added_at_accreditation: true,
      })
      .select('id')
      .single()
    if (error) return setError(error.code === '23505' ? 'Ya hay otro barco de esa clase con esa vela.' : error.message)
    await kalai.from('entrant_crew').insert({ entrant_id: data.id, full_name: name, position: 0 })
    setValues({ name: '', sail: '', birth: '', dni: '', phone: '', reason: '' })
    setCreating(false)
    await onAdded()
  }

  return (
    <div className="accGroup">
      <div className="cellStrong">¿Falta alguno?</div>
      {rows.length > 1 && (
        <select className="select" value={target} onChange={(e) => setTarget(Number(e.target.value))}>
          {rows.map((r, i) => (
            <option key={r.id} value={i}>
              Agregar a {r.classes} · {r.club}
            </option>
          ))}
        </select>
      )}
      <input
        className="input"
        placeholder="Buscalo en la lista general por nombre o vela"
        value={search}
        onChange={(e) => onSearch(e.target.value)}
      />
      {results.map((e) => (
        <div key={e.id} className="accStudent">
          <span className="cellNum">{e.sail_number ?? '—'}</span>
          <div>
            <span className="cellStrong">{e.full_name}</span>
            <span className="cellSub">
              {e.class ?? 'sin clase'} · {e.club ?? 'sin club'}
            </span>
          </div>
          <div className="accActions">
            <button className="button buttonSecondary" type="button" onClick={() => add(e)}>
              Es mío
            </button>
          </div>
        </div>
      ))}
      {q.length >= 2 && results.length === 0 && <div className="subtitle">No aparece en la lista.</div>}
      {!creating ? (
        <button
          className="link"
          type="button"
          onClick={() => {
            setValues((v) => ({ ...v, name: search }))
            setCreating(true)
          }}
        >
          No está inscripto: inscribirlo
        </button>
      ) : (
        <form className="rowEditor" onSubmit={create}>
          <div className="editorGrid">
            {(
              [
                ['name', 'Nombre y apellido *', 'text'],
                ['sail', 'Vela', 'text'],
                ['birth', 'Fecha de nacimiento', 'date'],
                ['dni', 'DNI', 'text'],
                ['phone', 'Teléfono de contacto', 'tel'],
                ['reason', '¿Por qué no estaba inscripto? *', 'text'],
              ] as const
            ).map(([key, label, type]) => (
              <label key={key}>
                <span className="label">{label}</span>
                <input
                  className="input"
                  type={type}
                  value={values[key]}
                  onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
                />
              </label>
            ))}
          </div>
          {error && <div className="error">{error}</div>}
          <div className="editorActions">
            <button className="button" type="submit">
              Inscribir en {coach.classes} · {coach.club}
            </button>
            <button className="button buttonSecondary" type="button" onClick={() => setCreating(false)}>
              Cancelar
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
