'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { kalai } from '@/lib/supabase'
import { guessFieldMap, parseCsv, parseFlexibleDate, readCsvFile, cleanText } from '@/lib/csv'
import { attendanceByStudent, dayKey, listStudents, type Attendance, type Contact, type Student } from '@/lib/team'

const EMPTY: Omit<Contact, 'student_id'> = {
  birth_date: null,
  dni: '',
  guardian_name: '',
  guardian_phone: '',
  guardian_email: '',
  medical_notes: '',
  medical_cert_until: null,
}

const ALIASES: Record<string, string[]> = {
  name: ['nombre y apellido', 'alumno', 'nombre completo'],
  first: ['nombre'],
  last: ['apellido'],
  sail_number: ['vela', 'nro vela', 'numero de vela', 'sail'],
  birth_date: ['fecha de nacimiento', 'nacimiento', 'fecha nac'],
  dni: ['dni', 'documento'],
  guardian_name: ['tutor', 'padre', 'madre', 'responsable'],
  guardian_phone: ['telefono', 'celular', 'telefono tutor', 'whatsapp'],
  guardian_email: ['mail', 'email', 'correo'],
}

type ImportRow = { name: string; sail_number: string | null; contact: Omit<Contact, 'student_id'>; repeated: boolean }

function ageOf(birth: string) {
  const [y, m, d] = birth.split('-').map(Number)
  const now = new Date()
  const before = now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)
  return now.getFullYear() - y - (before ? 1 : 0)
}

export default function Students({ schoolId }: { schoolId: string }) {
  const [students, setStudents] = useState<Student[] | null>(null)
  const [contacts, setContacts] = useState<Map<string, Contact>>(new Map())
  const [attendance, setAttendance] = useState<Map<string, Attendance>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [sail, setSail] = useState('')
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState<ImportRow[] | null>(null)

  const load = useCallback(async () => {
    try {
      const list = await listStudents(schoolId)
      const ids = list.map((s) => s.id)
      const [{ data, error: contactsError }, att] = await Promise.all([
        ids.length
          ? kalai.from('student_contacts').select('*').in('student_id', ids)
          : Promise.resolve({ data: [] as Contact[], error: null }),
        attendanceByStudent(schoolId),
      ])
      if (contactsError) throw contactsError
      setContacts(new Map((data as Contact[]).map((c) => [c.student_id, c])))
      setAttendance(att)
      setStudents(list)
      setError(null)
    } catch {
      setError('No se pudieron cargar los alumnos. Recargá la página.')
    }
  }, [schoolId])

  useEffect(() => {
    Promise.resolve().then(load)
  }, [load])

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    const { error: insertError } = await kalai
      .from('students')
      .insert({ school_id: schoolId, name: cleanText(name), sail_number: cleanText(sail) || null })
    setSaving(false)
    if (insertError) return setError('No se pudo agregar el alumno.')
    setName('')
    setSail('')
    void load()
  }

  async function pickFile(file: File | undefined) {
    if (!file) return
    const { headers, rows } = parseCsv(await readCsvFile(file))
    const map = guessFieldMap(headers, ALIASES)
    const known = new Set((students ?? []).map((s) => s.name.toLowerCase()))
    const out: ImportRow[] = []
    for (const row of rows) {
      const v: Record<string, string> = {}
      for (const [i, field] of Object.entries(map)) v[field] = row[Number(i)] ?? ''
      const full = cleanText(v.name || [v.first, v.last].filter(Boolean).join(' ')).slice(0, 80)
      if (!full) continue
      out.push({
        name: full,
        sail_number: v.sail_number || null,
        repeated: known.has(full.toLowerCase()),
        contact: {
          ...EMPTY,
          birth_date: parseFlexibleDate(v.birth_date ?? ''),
          dni: (v.dni ?? '').slice(0, 20),
          guardian_name: (v.guardian_name ?? '').slice(0, 120),
          guardian_phone: (v.guardian_phone ?? '').slice(0, 40),
          guardian_email: (v.guardian_email ?? '').slice(0, 120),
        },
      })
      known.add(full.toLowerCase())
    }
    if (!out.length) return setError('El archivo no tiene una columna de nombre que se reconozca.')
    setError(null)
    setPreview(out)
  }

  async function runImport() {
    const rows = (preview ?? []).filter((r) => !r.repeated)
    setSaving(true)
    const { data, error: insertError } = await kalai
      .from('students')
      .insert(rows.map((r) => ({ school_id: schoolId, name: r.name, sail_number: r.sail_number })))
      .select('id')
    let failed = !!insertError
    if (data) {
      // PostgREST devuelve las filas en el orden en que se mandaron.
      const { error: contactError } = await kalai
        .from('student_contacts')
        .insert(data.map((s, i) => ({ student_id: s.id, ...rows[i].contact })))
      failed = !!contactError
    }
    setSaving(false)
    setPreview(null)
    if (failed) setError('La importación quedó incompleta. Revisá la lista antes de repetirla.')
    void load()
  }

  if (!students) return <div className="subtitle">{error ?? 'Cargando…'}</div>

  const shown = students.filter((s) => `${s.name} ${s.sail_number ?? ''}`.toLowerCase().includes(query.toLowerCase()))
  const today = dayKey(new Date())
  const noCert = students.filter((s) => {
    const until = contacts.get(s.id)?.medical_cert_until
    return !until || until < today
  }).length

  return (
    <div className="panelStack">
      <div className="stats">
        <div className="stat">
          <span className="statValue">{students.length}</span>
          <span className="statLabel">Alumnos</span>
        </div>
        <div className="stat">
          <span className="statValue">{noCert}</span>
          <span className="statLabel">Sin apto médico vigente</span>
        </div>
      </div>

      <form onSubmit={add} className="teamAdd">
        <input className="input" placeholder="Nombre y apellido" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
        <input className="input" placeholder="Vela" value={sail} onChange={(e) => setSail(e.target.value)} maxLength={20} />
        <button className="button" type="submit" disabled={saving}>Agregar alumno</button>
        <label className="button buttonSecondary">
          Importar CSV
          <input type="file" accept=".csv,text/csv" hidden onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = '' }} />
        </label>
      </form>
      {error && <div className="error">{error}</div>}

      {preview && (
        <div className="card">
          <div className="sectionTitle">Antes de importar</div>
          <div>
            {preview.filter((r) => !r.repeated).length} alumnos nuevos
            {preview.some((r) => r.repeated) && ` · ${preview.filter((r) => r.repeated).length} ya están (no se tocan)`}
          </div>
          <ul className="teamPreview">
            {preview.slice(0, 8).map((r, i) => (
              <li key={i}>
                {r.name}
                {r.sail_number && ` · vela ${r.sail_number}`}
                {r.contact.birth_date && ` · nació ${r.contact.birth_date}`}
                {r.repeated && ' · ya está'}
              </li>
            ))}
          </ul>
          <div className="teamActions">
            <button className="button" onClick={runImport} disabled={saving || preview.every((r) => r.repeated)}>
              {saving ? 'Importando…' : 'Importar'}
            </button>
            <button className="button buttonSecondary" onClick={() => setPreview(null)}>Cancelar</button>
          </div>
        </div>
      )}

      {students.length > 8 && (
        <input className="input" placeholder="Buscar por nombre o vela" value={query} onChange={(e) => setQuery(e.target.value)} />
      )}

      {students.length === 0 ? (
        <div className="subtitle">Todavía no hay alumnos. Agregalos de a uno o importá la planilla del club.</div>
      ) : (
        <div className="teamList">
          {shown.map((s) => {
            const c = contacts.get(s.id)
            const a = attendance.get(s.id)
            const certOk = !!c?.medical_cert_until && c.medical_cert_until >= today
            return (
              <div key={s.id} className="teamItem">
                <button className="teamRow" aria-expanded={openId === s.id} onClick={() => setOpenId(openId === s.id ? null : s.id)}>
                  <span className="teamName">{s.name}</span>
                  <span className="teamSub">
                    {[s.sail_number && `Vela ${s.sail_number}`, c?.birth_date && `${ageOf(c.birth_date)} años`].filter(Boolean).join(' · ')}
                  </span>
                  <span className={certOk ? 'teamSub' : 'teamWarn'}>{certOk ? 'Apto al día' : 'Sin apto'}</span>
                  <span className="teamNum">{a ? `${Math.round((a.present / a.total) * 100)} %` : '—'}</span>
                </button>
                {openId === s.id && (
                  <StudentForm
                    schoolId={schoolId}
                    student={s}
                    contact={c}
                    onDone={() => {
                      setOpenId(null)
                      void load()
                    }}
                  />
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function StudentForm({ schoolId, student, contact, onDone }: { schoolId: string; student: Student; contact: Contact | undefined; onDone: () => void }) {
  const [name, setName] = useState(student.name)
  const [sail, setSail] = useState(student.sail_number ?? '')
  const [c, setC] = useState<Omit<Contact, 'student_id'>>(contact ?? EMPTY)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const field = (key: keyof typeof EMPTY, label: string, type = 'text', max = 120) => (
    <label>
      <span className="label">{label}</span>
      <input
        className="input"
        type={type}
        maxLength={max}
        value={c[key] ?? ''}
        onChange={(e) => setC({ ...c, [key]: e.target.value || (type === 'date' ? null : '') })}
      />
    </label>
  )

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    const a = await kalai.from('students').update({ name: cleanText(name), sail_number: cleanText(sail) || null }).eq('id', student.id)
    const b = await kalai.from('student_contacts').upsert({
      student_id: student.id,
      birth_date: c.birth_date,
      dni: c.dni,
      guardian_name: c.guardian_name,
      guardian_phone: c.guardian_phone,
      guardian_email: c.guardian_email,
      medical_notes: c.medical_notes,
      medical_cert_until: c.medical_cert_until,
      updated_at: new Date().toISOString(),
    })
    setSaving(false)
    if (a.error || b.error) return setError('No se pudo guardar.')
    onDone()
  }

  async function archive() {
    if (!window.confirm(`¿Sacar a ${student.name} del equipo? Su historial se conserva.`)) return
    const { error: archiveError } = await kalai.from('students').update({ active: false }).eq('id', student.id)
    if (archiveError) return setError('No se pudo sacar.')
    onDone()
  }

  return (
    <form onSubmit={save} className="teamForm">
      <label>
        <span className="label">Nombre y apellido</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
      </label>
      <label>
        <span className="label">Vela</span>
        <input className="input" value={sail} onChange={(e) => setSail(e.target.value)} maxLength={20} />
      </label>
      {field('birth_date', 'Nacimiento', 'date')}
      {field('dni', 'DNI', 'text', 20)}
      {field('guardian_name', 'Madre, padre o tutor')}
      {field('guardian_phone', 'Teléfono', 'tel', 40)}
      {field('guardian_email', 'Mail', 'email')}
      {field('medical_cert_until', 'Apto médico hasta', 'date')}
      <label className="teamWide">
        <span className="label">Para tener en cuenta (alergias, medicación)</span>
        <input className="input" value={c.medical_notes} maxLength={1000} onChange={(e) => setC({ ...c, medical_notes: e.target.value })} />
      </label>
      {error && <div className="error teamWide">{error}</div>}
      <div className="teamActions teamWide">
        <button className="button" type="submit" disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</button>
        <Link className="link" href={`/equipos/${schoolId}/alumnos/${student.id}`}>Ver progreso</Link>
        <button className="link" type="button" onClick={archive}>Sacar del equipo</button>
      </div>
    </form>
  )
}
