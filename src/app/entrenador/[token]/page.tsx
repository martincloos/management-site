'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { supabase, kalai } from '@/lib/supabase'
import { formatDateRange } from '@/lib/dates'

/** Link privado de acreditación de un entrenador: vincula su cuenta y muestra sus alumnos. */

interface Preview {
  event_id: string
  event_name: string
  start_date: string | null
  end_date: string | null
  coach_name: string
  email: string | null
  linked: boolean
  assignments: { class: string | null; club: string | null }[] | null
}

interface Boat {
  id: string
  sail_number: string | null
  full_name: string
  class: string | null
  club: string | null
}

export default function CoachInvitePage() {
  const { token } = useParams<{ token: string }>()
  const router = useRouter()
  const [state, setState] = useState<'loading' | 'signedOut' | 'notFound' | 'ready'>('loading')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [email, setEmail] = useState('')
  const [boats, setBoats] = useState<Boat[]>([])
  const [linked, setLinked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data: auth } = await supabase.auth.getSession()
    if (!auth.session) return setState('signedOut')
    const mine = auth.session.user.email ?? ''
    setEmail(mine)
    const { data } = await kalai.rpc('coach_invite_preview', { p_token: token })
    if (!data) return setState('notFound')
    const p = data as Preview
    setPreview(p)
    // Vinculado a ESTA cuenta: la RLS deja ver las filas propias.
    const { data: own } = await kalai
      .from('event_coaches')
      .select('id')
      .eq('event_id', p.event_id)
      .eq('user_id', auth.session.user.id)
      .limit(1)
    if (own?.length) {
      setLinked(true)
      const { data: rows } = await kalai
        .from('event_entrants')
        .select('id, sail_number, full_name, class, club')
        .eq('event_id', p.event_id)
        .order('sail_number')
      const same = (a: string | null, b: string | null) => (a ?? '').toLowerCase() === (b ?? '').toLowerCase()
      setBoats(
        ((rows ?? []) as Boat[]).filter((b) =>
          (p.assignments ?? []).some((a) => same(a.class, b.class) && same(a.club, b.club)),
        ),
      )
    }
    setState('ready')
  }, [token])

  useEffect(() => {
    // load() es async: los setState ocurren después del await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  async function accept() {
    setBusy(true)
    setError(null)
    const { error } = await kalai.rpc('accept_coach_invite', { p_token: token })
    setBusy(false)
    if (error) return setError(error.message)
    await load()
  }

  async function switchAccount() {
    await supabase.auth.signOut()
    router.push(`/login?next=/entrenador/${token}`)
  }

  if (state === 'loading') {
    return (
      <div className="page">
        <div className="subtitle">Cargando…</div>
      </div>
    )
  }

  if (state === 'signedOut') {
    return (
      <div className="page pageNarrow">
        <div>
          <div className="title">Tu acreditación</div>
          <div className="subtitle">
            Entrá con tu cuenta de Kalai, la misma de Coach Data, con el mail donde te llegó el link. Si no tenés,
            creala con ese mail.
          </div>
        </div>
        <button className="button" onClick={() => router.push(`/login?next=/entrenador/${token}`)}>
          Entrar o crear cuenta
        </button>
      </div>
    )
  }

  if (state === 'notFound' || !preview) {
    return (
      <div className="page pageNarrow">
        <div className="title">No encontramos esa invitación</div>
        <div className="subtitle">Pedile a la organización que te la mande de nuevo.</div>
      </div>
    )
  }

  const wrongAccount = !linked && (preview.email ?? '').toLowerCase() !== email.toLowerCase()

  return (
    <div className="page pageNarrow">
      <div>
        <div className="title">{preview.event_name}</div>
        <div className="subtitle">
          {formatDateRange(preview.start_date, preview.end_date)} · {preview.coach_name}
        </div>
      </div>

      <div className="card">
        <div className="sectionTitle">Sos entrenador de</div>
        {(preview.assignments ?? []).map((a, i) => (
          <div key={i} className="memberRow">
            <span className="cellStrong">{a.class}</span>
            <span>{a.club}</span>
          </div>
        ))}
      </div>

      {linked ? (
        <>
          <div className="card">
            <div className="sectionTitle">Tus alumnos ({boats.length})</div>
            {boats.length === 0 && <div className="subtitle">Todavía no hay barcos cargados para vos.</div>}
            {boats.map((b) => (
              <div key={b.id} className="memberRow">
                <span className="cellStrong">{b.full_name}</span>
                <span className="cellNum">{b.sail_number ?? 'Sin vela'}</span>
              </div>
            ))}
          </div>
          <div className="subtitle">Los ves también en Coach Data, en Perfil → Eventos.</div>
        </>
      ) : wrongAccount ? (
        <div className="notice">
          Esta invitación es para {preview.email} y entraste como {email}.
          <div>
            <button className="link" onClick={switchAccount}>
              Entrar con otra cuenta
            </button>
          </div>
        </div>
      ) : (
        <button className="button" onClick={accept} disabled={busy}>
          {busy ? 'Un momento…' : 'Confirmar que soy yo'}
        </button>
      )}
      {error && <div className="error">{error}</div>}
    </div>
  )
}
