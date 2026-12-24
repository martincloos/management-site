import { kalai } from '@/lib/supabase'

// Equipos de una organización (migraciones 061 y 067 de Coach Data).

export interface Team {
  id: string
  name: string
  organization_id: string
  organization_name: string
  is_personal: boolean
  students: number
}

export interface Student {
  id: string
  name: string
  sail_number: string | null
}

export interface Contact {
  student_id: string
  birth_date: string | null
  dni: string
  guardian_name: string
  guardian_phone: string
  guardian_email: string
  medical_notes: string
  medical_cert_until: string | null
}

export type EventKind = 'entrenamiento' | 'fisico' | 'teoria' | 'regata' | 'viaje' | 'otro'

export const KIND_LABELS: Record<EventKind, string> = {
  entrenamiento: 'Agua',
  fisico: 'Físico',
  teoria: 'Teoría',
  regata: 'Regata',
  viaje: 'Viaje',
  otro: 'Otro',
}

export type AttendanceStatus = 'presente' | 'tarde' | 'ausente'

export const STATUS_LABELS: Record<AttendanceStatus, string> = {
  presente: 'Vino',
  tarde: 'Tarde',
  ausente: 'Faltó',
}

export interface TeamEvent {
  id: string
  kind: EventKind
  title: string
  starts_at: string
  ends_at: string
  location: string
  notes: string
  series_id: string | null
}

export const teamDisplayName = (t: Pick<Team, 'name' | 'organization_name' | 'is_personal'>) =>
  t.is_personal ? t.name : `${t.organization_name} · ${t.name}`

export async function listStudents(schoolId: string): Promise<Student[]> {
  const { data, error } = await kalai
    .from('students')
    .select('id, name, sail_number')
    .eq('school_id', schoolId)
    .eq('active', true)
    .order('name')
  if (error) throw error
  return data ?? []
}

/** Fecha local 'AAAA-MM-DD' (no UTC: a la noche en Argentina sería mañana). */
export function dayKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const hhmm = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })

export const longDay = (d: Date) => d.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })

export interface Attendance {
  present: number
  total: number
}

/**
 * Asistencia de los últimos 12 meses por alumno: sobre las actividades en las
 * que se tomó lista. Se pide de a páginas (la API corta en 1000 filas).
 */
export async function attendanceByStudent(schoolId: string): Promise<Map<string, Attendance>> {
  const since = new Date()
  since.setFullYear(since.getFullYear() - 1)
  const out = new Map<string, Attendance>()
  for (let from = 0; ; from += 1000) {
    const { data, error } = await kalai
      .from('attendance')
      .select('student_id, status, school_events!inner(school_id, starts_at)')
      .eq('school_events.school_id', schoolId)
      .gte('school_events.starts_at', since.toISOString())
      .order('event_id')
      .order('student_id')
      .range(from, from + 999)
    if (error) throw error
    for (const row of data ?? []) {
      const a = out.get(row.student_id) ?? { present: 0, total: 0 }
      a.total++
      if (row.status !== 'ausente') a.present++
      out.set(row.student_id, a)
    }
    if ((data?.length ?? 0) < 1000) return out
  }
}
