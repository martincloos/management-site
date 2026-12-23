import { NextRequest, NextResponse } from 'next/server'
import { fail, sendMail, siteUrl, userDb } from '@/lib/mail'
import { EVENT_ROLE_LABELS, ROLE_LABELS } from '@/lib/roles'

/** Manda el mail de una invitación pendiente a una organización o a un evento. */
export async function POST(req: NextRequest) {
  const db = userDb(req)
  if (!db) return fail('No autenticado', 401)

  const body = await req.json().catch(() => null)
  const id = typeof body?.invitationId === 'string' ? body.invitationId : null
  if (!id) return fail('Falta la invitación', 400)

  const { data: inv } = await db
    .from('invitations')
    .select('email, role, token, status, event_id, organization_id')
    .eq('id', id)
    .maybeSingle()
  if (!inv || inv.status !== 'pending') return fail('La invitación ya no está pendiente', 404)

  const { data: target } = inv.event_id
    ? await db.from('events').select('name').eq('id', inv.event_id).maybeSingle()
    : await db.from('organizations').select('name').eq('id', inv.organization_id).maybeSingle()
  if (!target) return fail('No tenés permiso sobre esa invitación', 403)

  const role = (inv.event_id ? EVENT_ROLE_LABELS : ROLE_LABELS)[inv.role] ?? inv.role
  const link = `${siteUrl(req)}/invite/${inv.token}`
  const subject = `Te invitaron a ${target.name}`
  const text = [
    `Te invitaron ${inv.event_id ? 'al evento' : 'a la organización'} "${target.name}" como ${role}.`,
    '',
    'Para aceptar, entrá a este link con la cuenta de Kalai de este mail (si no tenés cuenta, la creás ahí):',
    link,
    '',
    'Es un link personal: no lo reenvíes.',
  ].join('\n')

  const result = await sendMail({ to: [inv.email], subject, text })
  return NextResponse.json({ ...result, link, subject, text, email: inv.email })
}
