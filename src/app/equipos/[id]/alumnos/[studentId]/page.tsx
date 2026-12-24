'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { supabase, kalai } from '@/lib/supabase'
import { AREAS, attendanceByStudent, dayKey, fromKey, type Attendance, type Team } from '@/lib/team'

interface Evaluation {
  id: string
  day: string
  scores: Record<string, number>
  comment: string
}
interface Goal {
  id: string
  title: string
  status: 'pendiente' | 'en_camino' | 'logrado'
}
interface Result {
  id: string
  day: string
  regatta: string
  place: number | null
  fleet: number | null
  notes: string
}
interface Water {
  day: string
  rating: number
  leg: string | null
}

const GOAL_LABELS = { pendiente: 'Pendiente', en_camino: 'En camino', logrado: 'Logrado' }
const RATINGS = ['', 'muy lento', 'lento', 'normal', 'rápido', 'muy rápido']
const LEGS: Record<string, string> = { cenida: 'Ceñida', traves: 'Través', popa: 'Popa' }
const day = (key: string) => fromKey(key).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' })

export default function StudentPage() {
  const router = useRouter()
  const { id, studentId } = useParams<{ id: string; studentId: string }>()
  const [team, setTeam] = useState<Team | null>(null)
  const [student, setStudent] = useState<{ name: string; sail_number: string | null } | null | undefined>(undefined)
  const [evaluations, setEvaluations] = useState<Evaluation[]>([])
  const [goals, setGoals] = useState<Goal[]>([])
  const [results, setResults] = useState<Result[]>([])
  const [water, setWater] = useState<Water[]>([])
  const [gear, setGear] = useState<string[]>([])
  const [attendance, setAttendance] = useState<Attendance | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [evaluating, setEvaluating] = useState(false)
  const [goalTitle, setGoalTitle] = useState('')

  const load = useCallback(async () => {
    const { data: session } = await supabase.auth.getSession()
    if (!session.session) return router.replace(`/login?next=/equipos/${id}/alumnos/${studentId}`)
    const [teams, s, e, g, r, w, q, a] = await Promise.all([
      kalai.rpc('my_teams'),
      kalai.from('students').select('name, sail_number').eq('id', studentId).eq('school_id', id).maybeSingle(),
      kalai.from('evaluations').select('id, day, scores, comment').eq('student_id', studentId).order('day', { ascending: false }).order('created_at', { ascending: false }),
      kalai.from('student_goals').select('id, title, status').eq('student_id', studentId).order('created_at'),
      kalai.from('student_results').select('id, day, regatta, place, fleet, notes').eq('student_id', studentId).order('day', { ascending: false }),
      kalai.from('speed_notes').select('day, rating, leg').eq('student_id', studentId).order('at', { ascending: false }).limit(12),
      kalai.from('equipment_assignments').select('equipment(name)').eq('student_id', studentId).is('to_date', null),
      attendanceByStudent(id).catch(() => new Map<string, Attendance>()),
    ])
    if (e.error || g.error || r.error) setError('No se pudo cargar todo. Recargá la página.')
    setTeam((teams.data as Team[] | null)?.find((t) => t.id === id) ?? null)
    setStudent(s.data ?? null)
    setEvaluations((e.data as Evaluation[] | null) ?? [])
    setGoals((g.data as Goal[] | null) ?? [])
    setResults(r.data ?? [])
    setWater(w.data ?? [])
    setGear(((q.data as unknown as { equipment: { name: string } | null }[] | null) ?? []).flatMap((x) => (x.equipment ? [x.equipment.name] : [])))
    setAttendance(a.get(studentId) ?? null)
  }, [id, studentId, router])

  useEffect(() => {
    Promise.resolve().then(load)
  }, [load])

  async function run(query: PromiseLike<{ error: unknown }>) {
    const { error: queryError } = await query
    if (queryError) return setError('No se pudo guardar.')
    setError(null)
    void load()
  }

  if (student === undefined) return <div className="dash"><div className="subtitle">Cargando…</div></div>
  if (!student)
    return (
      <div className="dash">
        <div className="subtitle">Ese alumno no existe o no sos parte del equipo.</div>
        <Link className="link" href="/cuenta">Volver a mi cuenta</Link>
      </div>
    )

  const [latest, previous] = evaluations

  return (
    <div className="dash">
      <div className="crumbs noPrint">
        <Link href="/cuenta">Mi cuenta</Link>
        <span>/</span>
        <Link href={`/equipos/${id}#alumnos`}>{team?.name ?? 'Equipo'}</Link>
        <span>/</span>
        <span>{student.name}</span>
      </div>
      <header className="hero">
        <div className="heroText">
          <div className="heroKicker">{[team?.organization_name, team?.name].filter(Boolean).join(' · ')}</div>
          <h1 className="heroTitle">{student.name}</h1>
          <div className="heroMeta">
            {[student.sail_number && `Vela ${student.sail_number}`, attendance && `Asistencia del año ${Math.round((attendance.present / attendance.total) * 100)} % (${attendance.present} de ${attendance.total})`, gear.length > 0 && `Usa: ${gear.join(', ')}`].filter(Boolean).join(' · ')}
          </div>
        </div>
        <button className="button buttonSecondary noPrint" onClick={() => window.print()}>Imprimir informe para la familia</button>
      </header>
      {error && <div className="error">{error}</div>}

      <div className="split">
        <div className="panelStack">
          <section>
            <div className="listTitle">
              <div className="sectionTitle">Cómo viene</div>
              <button className="button noPrint" onClick={() => setEvaluating(!evaluating)}>{evaluating ? 'Cerrar' : 'Evaluar'}</button>
            </div>
            {evaluating && (
              <EvaluationForm
                studentId={studentId}
                previous={latest}
                onDone={() => { setEvaluating(false); void load() }}
              />
            )}
            {!latest && !evaluating && <div className="subtitle">Todavía no hay evaluaciones.</div>}
            {latest && (
              <>
                {AREAS.map(([key, label]) => {
                  const now = latest.scores[key]
                  if (!now) return null
                  const change = previous?.scores[key] ? now - previous.scores[key] : null
                  return (
                    <div key={key} className="teamSkill">
                      <span>{label}</span>
                      <span className="teamMeter" aria-hidden="true"><span style={{ width: `${now * 20}%` }} /></span>
                      <span className="teamSub">{now} de 5</span>
                      <strong>{change == null ? '' : change > 0 ? `+${change}` : change === 0 ? '=' : change}</strong>
                    </div>
                  )
                })}
                {latest.comment && <p className="teamNotes">{latest.comment}</p>}
                <div className="teamSub">
                  Evaluación del {day(latest.day)}
                  {previous && ` · comparada con la del ${day(previous.day)}`}
                </div>
              </>
            )}
          </section>

          <section>
            <div className="sectionTitle">Objetivos</div>
            <div className="teamList">
              {goals.map((g) => (
                <div key={g.id} className="teamAttend">
                  <span className="teamName">{g.title}</span>
                  <span className="teamActions">
                    <select className="select teamInline noPrint" aria-label={`Estado de ${g.title}`} value={g.status} onChange={(e) => run(kalai.from('student_goals').update({ status: e.target.value }).eq('id', g.id))}>
                      {Object.entries(GOAL_LABELS).map(([v, l]) => (
                        <option key={v} value={v}>{l}</option>
                      ))}
                    </select>
                    <span className="printOnly">{GOAL_LABELS[g.status]}</span>
                    <button className="link noPrint" onClick={() => run(kalai.from('student_goals').delete().eq('id', g.id))}>Borrar</button>
                  </span>
                </div>
              ))}
            </div>
            <form
              className="teamAdd noPrint"
              onSubmit={(e) => {
                e.preventDefault()
                void run(kalai.from('student_goals').insert({ student_id: studentId, title: goalTitle.trim() }))
                setGoalTitle('')
              }}
            >
              <input className="input" placeholder="Objetivo nuevo" value={goalTitle} onChange={(e) => setGoalTitle(e.target.value)} maxLength={200} required />
              <button className="button buttonSecondary" type="submit">Agregar</button>
            </form>
          </section>
        </div>

        <div className="panelStack">
          <section>
            <div className="sectionTitle">Regatas</div>
            <div className="teamList">
              {results.map((r) => (
                <div key={r.id} className="teamAttend">
                  <div>
                    <div className="teamName">{r.regatta}</div>
                    <div className="teamSub">{[day(r.day), r.notes].filter(Boolean).join(' · ')}</div>
                  </div>
                  <span className="teamActions">
                    <span className="teamNum">{r.place ? `${r.place}º${r.fleet ? ` de ${r.fleet}` : ''}` : '—'}</span>
                    <button className="link noPrint" onClick={() => window.confirm(`¿Borrar ${r.regatta}?`) && run(kalai.from('student_results').delete().eq('id', r.id))}>Borrar</button>
                  </span>
                </div>
              ))}
            </div>
            <ResultForm onSave={(row) => run(kalai.from('student_results').insert({ student_id: studentId, ...row }))} />
          </section>

          {water.length > 0 && (
            <section>
              <div className="sectionTitle">En el agua (lo anotado en Coach Data)</div>
              <div className="teamList">
                {water.map((w, i) => (
                  <div key={i} className="teamAttend">
                    <span>{day(w.day)}{w.leg && ` · ${LEGS[w.leg] ?? w.leg}`}</span>
                    <span className="teamName">{RATINGS[w.rating]}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

function EvaluationForm({ studentId, previous, onDone }: { studentId: string; previous: Evaluation | undefined; onDone: () => void }) {
  // Arranca en lo de la última vez: se cambia solo lo que se movió.
  const [scores, setScores] = useState<Record<string, number>>(previous?.scores ?? {})
  const [comment, setComment] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!Object.keys(scores).length) return setError('Puntuá al menos un área.')
    const { error: saveError } = await kalai.from('evaluations').insert({ student_id: studentId, day: dayKey(new Date()), scores, comment: comment.trim() })
    if (saveError) return setError('No se pudo guardar.')
    onDone()
  }

  return (
    <form onSubmit={save} className="card noPrint">
      <div className="teamSub">De 1 (está empezando) a 5 (muy bien para su nivel).</div>
      {AREAS.map(([key, label]) => (
        <div key={key} className="teamAttend">
          <span>{label}</span>
          <span className="segmented" role="group" aria-label={label}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button type="button" key={n} aria-pressed={scores[key] === n} onClick={() => setScores((current) => ({ ...current, [key]: n }))}>{n}</button>
            ))}
          </span>
        </div>
      ))}
      <label>
        <span className="label">Comentario (lo lee la familia en el informe)</span>
        <textarea className="input" rows={3} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} />
      </label>
      {error && <div className="error">{error}</div>}
      <button className="button" type="submit">Guardar evaluación</button>
    </form>
  )
}

function ResultForm({ onSave }: { onSave: (row: { regatta: string; day: string; place: number | null; fleet: number | null }) => void }) {
  const [regatta, setRegatta] = useState('')
  const [date, setDate] = useState(() => dayKey(new Date()))
  const [place, setPlace] = useState('')
  const [fleet, setFleet] = useState('')

  return (
    <form
      className="teamAdd noPrint"
      onSubmit={(e) => {
        e.preventDefault()
        onSave({ regatta: regatta.trim(), day: date, place: Number(place) || null, fleet: Number(fleet) || null })
        setRegatta('')
        setPlace('')
        setFleet('')
      }}
    >
      <input className="input" placeholder="Regata" value={regatta} onChange={(e) => setRegatta(e.target.value)} maxLength={120} required />
      <input className="input" type="date" aria-label="Fecha" value={date} onChange={(e) => setDate(e.target.value)} required />
      <input className="input teamNarrow" type="number" min={1} max={2000} placeholder="Puesto" aria-label="Puesto" value={place} onChange={(e) => setPlace(e.target.value)} />
      <input className="input teamNarrow" type="number" min={1} max={2000} placeholder="De" aria-label="Cantidad de barcos" value={fleet} onChange={(e) => setFleet(e.target.value)} />
      <button className="button buttonSecondary" type="submit">Agregar resultado</button>
    </form>
  )
}
