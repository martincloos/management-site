import { NextRequest, NextResponse } from 'next/server'
import { fail, sendMail, siteUrl, userDb } from '@/lib/mail'

/** Manda a quien no tiene entrenador su link personal de check-in. */
export async function POST(req: NextRequest) {
  const db = userDb(req)
  if (!db) return fail('No autenticado', 401)

  const body = await req.json().catch(() => null)
  const entrantId = typeof body?.entrantId === 'string' ? body.entrantId : null
  if (!entrantId) return fail('Falta el navegante', 400)

  const { data: row } = await db
    .from('entrant_links')
    .select('token, email, event_id')
    .eq('entrant_id', entrantId)
    .maybeSingle()
  if (!row) return fail('Primero cargá el email', 404)

  const [{ data: ev }, { data: boat }] = await Promise.all([
    db.from('events').select('name, start_date, end_date').eq('id', row.event_id).maybeSingle(),
    db.from('event_entrants').select('full_name, sail_number, class').eq('id', entrantId).maybeSingle(),
  ])
  if (!ev || !boat) return fail('No tenés permiso de acreditación', 403)
  if (!ev.start_date || !ev.end_date) {
    return fail('Antes de mandar links, cargá el día de inicio y de fin del evento en Configuración.', 400)
  }

  const to = row.email.split(/[,;\s]+/).filter(Boolean)
  const link = `${siteUrl(req)}/checkin/${row.token}`
  const subject = `Tu check-in en ${ev.name}`
  const text = [
    `Hola ${boat.full_name}:`,
    '',
    `Quedaste acreditado en ${ev.name} (${[boat.class, boat.sail_number].filter(Boolean).join(' · ')}).`,
    'Todos los días del evento, marcá tu salida al agua y tu regreso desde este link:',
    link,
    '',
    'Guardalo: es el mismo todos los días y no hace falta cuenta. No lo reenvíes.',
    'Si no podés marcar, avisá en la oficina de regata.',
  ].join('\n')

  const result = await sendMail({ to, subject, text })
  if (result.sent) {
    await db.from('entrant_links').update({ sent_at: new Date().toISOString() }).eq('entrant_id', entrantId)
  }
  return NextResponse.json({ ...result, link, subject, text, email: to.join(', ') })
}
