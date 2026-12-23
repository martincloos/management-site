import { supabase } from '@/lib/supabase'

export interface MailOutcome {
  sent: boolean
  link: string
  subject: string
  text: string
  email: string
  error?: string
}

/** Pide al servidor que mande un mail, con la sesión de quien está mirando. */
export async function requestMail(path: string, body: object): Promise<MailOutcome | { error: string; link?: undefined }> {
  const { data } = await supabase.auth.getSession()
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
    body: JSON.stringify(body),
  }).catch(() => null)
  const out = await res?.json().catch(() => null)
  if (!res?.ok || !out) return { error: out?.error ?? 'No se pudo mandar el mail.' }
  return out as MailOutcome
}
