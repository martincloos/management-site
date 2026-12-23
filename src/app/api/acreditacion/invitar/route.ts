import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

/**
 * Manda al entrenador el mail con su link privado de acreditación.
 *
 * Se consulta con el token de quien lo pide: la RLS decide si puede ver ese
 * entrenador y marcarlo como invitado, sin claves de servidor. Sin
 * `RESEND_API_KEY` no falla: devuelve el link para mandarlo a mano.
 */
export async function POST(req: NextRequest) {
  const auth = req.headers.get('authorization') ?? ''
  if (!auth.startsWith('Bearer ')) return NextResponse.json({ error: 'No autenticado' }, { status: 401 })

  const body = await req.json().catch(() => null)
  const coachId = typeof body?.coachId === 'string' ? body.coachId : null
  if (!coachId) return NextResponse.json({ error: 'Falta el entrenador' }, { status: 400 })

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  }).schema('kalai')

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

  const base = process.env.NEXT_PUBLIC_SITE_URL || req.nextUrl.origin
  const link = `${base.replace(/\/$/, '')}/entrenador/${coach.invite_token}`
  const eventName = ev.name
  const subject = `Tu acreditación en ${eventName}`
  const text = [
    `Hola ${coach.full_name}:`,
    '',
    `Quedaste acreditado como entrenador en ${eventName}.`,
    'Entrá a este link con la cuenta de Kalai de este mail para ver tus alumnos:',
    link,
    '',
    'Es un link personal: no lo reenvíes.',
  ].join('\n')

  const key = process.env.RESEND_API_KEY
  if (!key) return NextResponse.json({ sent: false, link, subject, text })

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.RESEND_FROM || 'Kalai Analytics <no-reply@mail.kalai.com.ar>',
      to: [coach.email],
      subject,
      text,
    }),
  })
  if (!res.ok) {
    console.error('Resend', res.status, await res.text().catch(() => ''))
    return NextResponse.json({ sent: false, link, subject, text, error: 'No se pudo mandar el mail' })
  }
  return NextResponse.json({ sent: true, link, subject, text })
}
