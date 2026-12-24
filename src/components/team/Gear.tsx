'use client'

import { useCallback, useEffect, useState } from 'react'
import { kalai } from '@/lib/supabase'
import { dayKey, fromKey, listStudents, shortDay, type Student } from '@/lib/team'

const KINDS: Record<string, string> = {
  casco: 'Casco',
  vela: 'Vela',
  mastil: 'Mástil y botavara',
  timon_orza: 'Timón y orza',
  gomon: 'Gomón',
  motor: 'Motor',
  boya: 'Boyas',
  radio: 'Radio',
  otro: 'Otro',
}

interface Item {
  id: string
  name: string
  kind: string
  detail: string
  equipment_assignments: { id: string; student_id: string; from_date: string; to_date: string | null }[]
  equipment_reports: { id: string; description: string; reported_at: string; resolved_at: string | null; resolution: string }[]
}

export default function Gear({ schoolId }: { schoolId: string }) {
  const [items, setItems] = useState<Item[] | null>(null)
  const [students, setStudents] = useState<Student[]>([])
  const [openId, setOpenId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [kind, setKind] = useState('casco')
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [{ data, error: loadError }, list] = await Promise.all([
        kalai
          .from('equipment')
          .select('id, name, kind, detail, equipment_assignments(id, student_id, from_date, to_date), equipment_reports(id, description, reported_at, resolved_at, resolution)')
          .eq('school_id', schoolId)
          .eq('active', true)
          .order('kind')
          .order('name'),
        listStudents(schoolId),
      ])
      if (loadError) throw loadError
      setItems(data as Item[])
      setStudents(list)
    } catch {
      setError('No se pudo cargar el material.')
    }
  }, [schoolId])

  useEffect(() => {
    Promise.resolve().then(load)
  }, [load])

  async function run(query: PromiseLike<{ error: unknown }>) {
    const { error: queryError } = await query
    if (queryError) return setError('No se pudo guardar.')
    setError(null)
    await load()
  }

  /** Cierra la asignación abierta y abre la nueva: queda la historia. */
  async function assign(item: Item, studentId: string) {
    const today = dayKey(new Date())
    const current = item.equipment_assignments.find((a) => !a.to_date)
    if (current) {
      const { error: closeError } = await kalai.from('equipment_assignments').update({ to_date: today }).eq('id', current.id)
      if (closeError) return setError('No se pudo guardar.')
    }
    if (studentId) await run(kalai.from('equipment_assignments').insert({ equipment_id: item.id, student_id: studentId, from_date: today }))
    else await load()
  }

  if (!items) return <div className="subtitle">{error ?? 'Cargando…'}</div>

  const studentName = (id: string) => students.find((s) => s.id === id)?.name ?? 'Alumno que ya no está'
  const open = items.flatMap((i) => i.equipment_reports.filter((r) => !r.resolved_at).map((r) => ({ item: i, report: r })))

  return (
    <div className="panelStack">
      <div className="stats">
        <div className="stat"><span className="statValue">{items.length}</span><span className="statLabel">Cosas cargadas</span></div>
        <div className="stat"><span className="statValue">{open.length}</span><span className="statLabel">Roturas sin resolver</span></div>
      </div>

      <form
        className="teamAdd"
        onSubmit={(e) => {
          e.preventDefault()
          void run(kalai.from('equipment').insert({ school_id: schoolId, name: name.trim(), kind }))
          setName('')
        }}
      >
        <input className="input" placeholder="Nombre (ej. Gomón 3, Vela 2214)" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
        <select className="select teamInline" aria-label="Tipo" value={kind} onChange={(e) => setKind(e.target.value)}>
          {Object.entries(KINDS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <button className="button" type="submit">Agregar</button>
      </form>
      {error && <div className="error">{error}</div>}
      {items.length === 0 && <div className="subtitle">Cargá los barcos, velas, gomones y motores del equipo.</div>}

      <div className="teamList">
        {items.map((item) => {
          const holder = item.equipment_assignments.find((a) => !a.to_date)
          const broken = item.equipment_reports.filter((r) => !r.resolved_at)
          const history = [...item.equipment_assignments].sort((a, b) => b.from_date.localeCompare(a.from_date))
          return (
            <div key={item.id} className="teamItem">
              <button className="teamRow" aria-expanded={openId === item.id} onClick={() => setOpenId(openId === item.id ? null : item.id)}>
                <span className="teamName">{item.name}</span>
                <span className="teamSub">{KINDS[item.kind] ?? item.kind}</span>
                <span className="teamSub">{holder ? studentName(holder.student_id) : 'Sin asignar'}</span>
                <span className={broken.length ? 'teamWarn' : 'teamSub'}>{broken.length ? 'Roto' : 'Bien'}</span>
              </button>
              {openId === item.id && (
                <div className="teamDetail">
                  <label>
                    <span className="label">Lo usa</span>
                    <select className="select" value={holder?.student_id ?? ''} onChange={(e) => assign(item, e.target.value)}>
                      <option value="">Nadie (en el pañol)</option>
                      {students.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                  {history.length > 0 && (
                    <div className="teamSub">
                      {history.map((a) => `${studentName(a.student_id)} (${shortDay(fromKey(a.from_date))}${a.to_date ? ` – ${shortDay(fromKey(a.to_date))}` : ' en adelante'})`).join(' · ')}
                    </div>
                  )}
                  {[...item.equipment_reports].sort((a, b) => b.reported_at.localeCompare(a.reported_at)).map((r) => (
                    <div key={r.id} className="teamAttend">
                      <div>
                        <div className={r.resolved_at ? 'teamSub' : 'teamName'}>{r.description}</div>
                        <div className="teamSub">
                          {shortDay(new Date(r.reported_at))}
                          {r.resolved_at && ` · resuelta el ${shortDay(new Date(r.resolved_at))}${r.resolution ? `: ${r.resolution}` : ''}`}
                        </div>
                      </div>
                      {!r.resolved_at && (
                        <button
                          className="button buttonSecondary"
                          onClick={() => {
                            const resolution = window.prompt('¿Cómo se resolvió? (opcional)')
                            if (resolution !== null) void run(kalai.from('equipment_reports').update({ resolved_at: new Date().toISOString(), resolution: resolution.slice(0, 1000) }).eq('id', r.id))
                          }}
                        >
                          Marcar resuelta
                        </button>
                      )}
                    </div>
                  ))}
                  <ReportForm onSave={(description) => run(kalai.from('equipment_reports').insert({ equipment_id: item.id, description }))} />
                  <button
                    className="link"
                    onClick={() => window.confirm(`¿Dar de baja ${item.name}? La historia se conserva.`) && run(kalai.from('equipment').update({ active: false }).eq('id', item.id))}
                  >
                    Dar de baja
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ReportForm({ onSave }: { onSave: (description: string) => void }) {
  const [text, setText] = useState('')
  return (
    <form
      className="teamAdd"
      onSubmit={(e) => {
        e.preventDefault()
        onSave(text.trim())
        setText('')
      }}
    >
      <input className="input" placeholder="Reportar rotura: qué pasó" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} required />
      <button className="button buttonSecondary" type="submit">Reportar</button>
    </form>
  )
}
