import { NextRequest, NextResponse } from 'next/server'
import { fail, sendMail, siteUrl, userDb } from '@/lib/mail'

/** Manda el mail de una invitación pendiente a un equipo. */
export async function POST(req: NextRequest) {
  const db = userDb(req)
  if (!db) return fail('No autenticado', 401)

  const body = await req.json().catch(() => null)
  const schoolId = typeof body?.schoolId === 'string' ? body.schoolId : null
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : null
  if (!schoolId || !email) return fail('Falta la invitación', 400)

  // La RLS solo deja leer las invitaciones de mis equipos.
  const { data: invite } = await db
    .from('school_invites')
    .select('email')
    .eq('school_id', schoolId)
    .eq('email', email)
    .is('accepted_at', null)
    .maybeSingle()
  if (!invite) return fail('La invitación ya no está pendiente', 404)
  const { data: school } = await db.from('schools').select('name').eq('id', schoolId).maybeSingle()
  if (!school) return fail('No tenés permiso sobre ese equipo', 403)

  const link = `${siteUrl(req)}/cuenta`
  const subject = `Te invitaron al equipo ${school.name}`
  const text = [
    `Te invitaron a entrenar en el equipo "${school.name}".`,
    '',
    'Para aceptar, entrá a este link con la cuenta de Kalai de este mail (si no tenés cuenta, la creás ahí):',
    link,
    '',
    'También podés aceptarla desde Coach Data, en Herramientas › Alumnos.',
  ].join('\n')

  const result = await sendMail({ to: [invite.email], subject, text })
  return NextResponse.json({ ...result, link, subject, text, email: invite.email })
}
