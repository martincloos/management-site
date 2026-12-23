import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

/**
 * Mails de invitación (Resend). Solo para rutas del servidor.
 *
 * Sin `RESEND_API_KEY` no falla: devuelve `sent: false` y la pantalla muestra
 * el link para mandarlo a mano. Nunca se informa un envío que no salió.
 */

export interface Mail {
  to: string[]
  subject: string
  text: string
}

export interface SendResult {
  sent: boolean
  error?: string
}

export async function sendMail({ to, subject, text }: Mail): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY
  if (!key) return { sent: false }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.RESEND_FROM || 'Kalai Analytics <no-reply@mail.kalai.com.ar>',
      reply_to: 'info@kalai.com.ar',
      to,
      subject,
      text,
    }),
  }).catch(() => null)
  if (!res?.ok) {
    console.error('Resend', res?.status, await res?.text().catch(() => ''))
    return { sent: false, error: 'No se pudo mandar el mail.' }
  }
  return { sent: true }
}

/** Dirección pública del panel, para armar los links de los mails. */
export function siteUrl(req: NextRequest) {
  return (process.env.NEXT_PUBLIC_SITE_URL || req.nextUrl.origin).replace(/\/$/, '')
}

/**
 * Base con el token de quien pide: la RLS decide qué puede ver y escribir,
 * sin claves de servidor.
 */
export function userDb(req: NextRequest) {
  const auth = req.headers.get('authorization') ?? ''
  if (!auth.startsWith('Bearer ')) return null
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  }).schema('kalai')
}

export const fail = (error: string, status: number) => NextResponse.json({ error }, { status })
