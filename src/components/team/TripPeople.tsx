'use client'

import { useCallback, useEffect, useState } from 'react'
import { kalai } from '@/lib/supabase'
import type { Student } from '@/lib/team'

type Status = 'va' | 'no' | 'duda'
const LABELS: Record<Status, string> = { va: 'Va', no: 'No va', duda: 'Sin saber' }

interface Row {
  status: Status
  authorized: boolean
}

/** Quién va a una regata o viaje, y si trajo la autorización. */
export default function TripPeople({ eventId, students }: { eventId: string; students: Student[] }) {
  const [rows, setRows] = useState<Map<string, Row>>(new Map())
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error: loadError } = await kalai.from('trip_people').select('student_id, status, authorized').eq('event_id', eventId)
    if (loadError) return setError('No se pudo cargar quién va.')
    setRows(new Map(data.map((r) => [r.student_id, { status: r.status as Status, authorized: r.authorized }])))
  }, [eventId])

  useEffect(() => {
    Promise.resolve().then(load)
  }, [load])

  async function save(studentId: string, row: Row) {
    const { error: saveError } = await kalai.from('trip_people').upsert({ event_id: eventId, student_id: studentId, ...row })
    if (saveError) return setError('No se pudo guardar.')
    setError(null)
    setRows((current) => new Map(current).set(studentId, row))
  }

  const going = students.filter((s) => rows.get(s.id)?.status === 'va')

  return (
    <div className="teamBlock">
      <strong>
        Quién va · {going.length} de {students.length}
        {going.length > 0 && ` · ${going.filter((s) => !rows.get(s.id)?.authorized).length} sin autorización`}
      </strong>
      <div className="teamList">
        {students.map((s) => {
          const row = rows.get(s.id) ?? { status: 'duda' as Status, authorized: false }
          return (
            <div key={s.id} className="teamAttend">
              <span className="teamName">{s.name}</span>
              <span className="teamActions">
                <label className="teamCheck">
                  <input type="checkbox" checked={row.authorized} onChange={(e) => save(s.id, { ...row, authorized: e.target.checked })} />
                  Autorización
                </label>
                <span className="segmented" role="group" aria-label={`Va ${s.name}`}>
                  {(Object.keys(LABELS) as Status[]).map((status) => (
                    <button key={status} aria-pressed={rows.get(s.id)?.status === status} onClick={() => save(s.id, { ...row, status })}>
                      {LABELS[status]}
                    </button>
                  ))}
                </span>
              </span>
            </div>
          )
        })}
      </div>
      {error && <div className="error">{error}</div>}
    </div>
  )
}
