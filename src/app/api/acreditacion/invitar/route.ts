import { NextRequest, NextResponse } from 'next/server'
import { fail, sendMail, siteUrl, userDb } from '@/lib/mail'

/**
 * Manda al entrenador el mail con su link privado de acreditación.
 *
 * Se consulta con el token de quien lo pide: la RLS decide si puede ver ese
 * entrenador y marcarlo como invitado, sin claves de servidor. Sin
 * `RESEND_API_KEY` no falla: devuelve el link para mandarlo a mano.
 */
export async function POST(req: NextRequest) {
  const db = userDb(req)
  if (!db) return fail('No autenticado', 401)

  const body = await req.json().catch(() => null)
  const coachId = typeof body?.coachId === 'string' ? body.coachId : null
  if (!coachId) return fail('Falta el entrenador', 400)

  const { data: coach } = await db
    .from('event_coaches')
    .select('id, event_id, full_name, email, invite_token')
    .eq('id', coachId)
    .maybeSingle()
  if (!coach?.email) return NextResponse.json({ error: 'El entrenador no tiene email' }, { status: 400 })

  // La sección Eventos de Coach Data dura lo que dura el evento: sin fechas
  // cargadas no se puede invitar.
  const { data: ev } = await db
    .from('events')
    .select('name, start_date, end_date')
    .eq('id', coach.event_id)
    .maybeSingle()
  if (!ev?.start_date || !ev?.end_date) {
    return NextResponse.json(
      { error: 'Antes de invitar, cargá el día de inicio y de fin del evento en Configuración.' },
      { status: 400 },
    )
  }

  // Marcar primero: si la RLS no deja escribir, tampoco puede mandar el mail.
  const { data: marked } = await db
    .from('event_coaches')
    .update({ invited_at: new Date().toISOString() })
    .eq('id', coach.id)
    .select('id')
  if (!marked?.length) return NextResponse.json({ error: 'No tenés permiso de acreditación' }, { status: 403 })

  const link = `${siteUrl(req)}/entrenador/${coach.invite_token}`
  const subject = `Tu acreditación en ${ev.name}`
  const text = [
    `Hola ${coach.full_name}:`,
    '',
    `Quedaste acreditado como entrenador en ${ev.name}.`,
    'Entrá a este link con la cuenta de Kalai de este mail para ver tus alumnos (si no tenés cuenta, la creás ahí):',
    link,
    '',
    'El check-in de cada día lo hacés en la app Coach Data, en Perfil → Eventos.',
    'Es un link personal: no lo reenvíes.',
  ].join('\n')

  const result = await sendMail({ to: [coach.email], subject, text })
  return NextResponse.json({ ...result, link, subject, text, email: coach.email })
}
