'use client'

import { useCallback, useEffect, useState } from 'react'
import { kalai } from '@/lib/supabase'
import { cleanText, normalizeKey } from '@/lib/csv'
import { requestMail, type MailOutcome } from '@/lib/sendMail.client'
import MailResult from '@/components/MailResult'

/**
 * Acreditación de quien no tiene entrenador: se le carga su mail y le llega un
 * link personal para marcar salida y regreso cada día, sin cuenta.
 */

export interface SoloEntrant {
  id: string
  full_name: string
  sail_number: string | null
  class: string | null
  club: string | null
  contact_email: string | null
}

interface LinkRow {
  entrant_id: string
  email: string
  token: string
  sent_at: string | null
}

export default function SinEntrenador({
  eventId,
  userId,
  editable,
  entrants,
  uncovered,
}: {
  eventId: string
  userId: string
  editable: boolean
  entrants: SoloEntrant[]
  /** Barcos sin ningún entrenador acreditado para su club y clase. */
  uncovered: Set<string>
}) {
  const [links, setLinks] = useState<LinkRow[] | null>(null)
  const [emails, setEmails] = useState<Record<string, string>>({})
  const [results, setResults] = useState<Record<string, MailOutcome>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await kalai.from('entrant_links').select('entrant_id, email, token, sent_at').eq('event_id', eventId)
    setLinks((data ?? []) as LinkRow[])
  }, [eventId])

  useEffect(() => {
    // load() es async: los setState ocurren después del await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  if (links === null) return <div className="subtitle">Cargando…</div>

  const linkOf = new Map(links.map((l) => [l.entrant_id, l]))
  const words = search.split(/\s+/).map(normalizeKey).filter(Boolean)
  // Sin buscar: los que no tienen entrenador y los que ya tienen link. Buscando: cualquiera.
  const list = entrants.filter((e) => {
    if (words.length === 0) return uncovered.has(e.id) || linkOf.has(e.id)
    const text = normalizeKey([e.full_name, e.sail_number, e.class, e.club].join(' '))
    return words.every((w) => text.includes(w))
  })
  const shown = list.slice(0, 60)

  async function send(e: SoloEntrant) {
    const current = linkOf.get(e.id)
    const email = cleanText(emails[e.id] ?? current?.email ?? e.contact_email ?? '').toLowerCase()
    setErrors((x) => ({ ...x, [e.id]: '' }))
    if (!/^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+/.test(email)) {
      return setErrors((x) => ({ ...x, [e.id]: 'Cargá un email válido.' }))
    }
    setBusy(e.id)
    const { error } = await kalai
      .from('entrant_links')
      .upsert({ entrant_id: e.id, event_id: eventId, email, created_by: userId }, { onConflict: 'entrant_id' })
    if (error) {
      setErrors((x) => ({ ...x, [e.id]: error.message }))
    } else {
      const out = await requestMail('/api/acreditacion/link', { entrantId: e.id })
      if (out.link === undefined) setErrors((x) => ({ ...x, [e.id]: out.error }))
      else setResults((x) => ({ ...x, [e.id]: out }))
    }
    await load()
    setBusy(null)
  }

  async function remove(e: SoloEntrant) {
    if (!window.confirm(`¿Anular el link de ${e.full_name}? Deja de funcionar.`)) return
    const { error } = await kalai.from('entrant_links').delete().eq('entrant_id', e.id)
    if (error) setErrors((x) => ({ ...x, [e.id]: error.message }))
    setResults((x) => {
      const next = { ...x }
      delete next[e.id]
      return next
    })
    await load()
  }

  return (
    <div className="accDetail">
      <div className="subtitle">
        Cargá el email personal y le llega su link para marcar salida y regreso cada día. Sirve el mismo link todos los
        días, sin cuenta.
      </div>
      <input
        className="input"
        type="search"
        placeholder="Buscar en toda la lista por nombre, vela, clase o club"
        aria-label="Buscar navegante"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {shown.length === 0 && (
        <div className="subtitle">{words.length ? 'No aparece en la lista.' : 'Todos tienen entrenador.'}</div>
      )}
      {shown.map((e) => {
        const l = linkOf.get(e.id)
        const value = emails[e.id] ?? l?.email ?? e.contact_email ?? ''
        const changed = !!l && cleanText(value).toLowerCase() !== l.email
        return (
          <div key={e.id} className="accGroup">
            <div>
              <span className="cellStrong">
                {e.sail_number ?? '—'} · {e.full_name}
              </span>
              <span className="cellSub">
                {e.class ?? 'sin clase'} · {e.club ?? 'sin club'}
                {!uncovered.has(e.id) && ' · tiene entrenador'}
                {l && (l.sent_at ? ' · link enviado' : ' · link creado, sin enviar')}
              </span>
            </div>
            {editable && (
              <div className="soloRow">
                <input
                  className="input"
                  type="email"
                  multiple
                  placeholder="Email personal"
                  aria-label={`Email de ${e.full_name}`}
                  value={value}
                  onChange={(ev) => setEmails((x) => ({ ...x, [e.id]: ev.target.value }))}
                />
                <button className="button" type="button" disabled={busy !== null} onClick={() => send(e)}>
                  {busy === e.id ? 'Mandando…' : !l ? 'Acreditar y mandar link' : changed ? 'Cambiar y mandar' : 'Reenviar'}
                </button>
                {l && (
                  <button className="link linkDanger" type="button" onClick={() => remove(e)}>
                    Anular
                  </button>
                )}
              </div>
            )}
            {!e.class && <div className="cellWarn">Sin clase no le aparecen horarios: corregilo en Inscriptos.</div>}
            {errors[e.id] && <div className="error">{errors[e.id]}</div>}
            {results[e.id] && <MailResult result={results[e.id]} />}
          </div>
        )
      })}
      {list.length > shown.length && (
        <div className="subtitle">Hay {list.length - shown.length} más: buscá para encontrarlos.</div>
      )}
    </div>
  )
}
