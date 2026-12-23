'use client'

import { use, useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

/**
 * Check-in de quien no tiene entrenador: su link personal, sin cuenta.
 * La base decide qué horario está abierto y deja registrada cada marca.
 */

interface Win {
  id: string
  kind: 'salida' | 'regreso'
  day: string
  starts_at: string
  ends_at: string
  state: 'scheduled' | 'open' | 'closed'
  checked: boolean
  marked_at: string | null
}

interface View {
  event_name: string
  today: string
  name: string
  sail_number: string | null
  class: string | null
  club: string | null
  end_date: string | null
  windows: Win[]
}

const TZ = 'America/Argentina/Buenos_Aires'
const hour = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ })
const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })

export default function SelfCheckinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const [view, setView] = useState<View | null | 'notFound'>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('self_checkin_view', { p_token: token })
    // Un token mal escrito no es un error de conexión.
    if (error && error.code !== '22P02') return setError('No pudimos conectar. Revisá la señal.')
    setError(null)
    setView((data as View | null) ?? 'notFound')
  }, [token])

  useEffect(() => {
    void Promise.resolve().then(load)
    const timer = setInterval(load, 20_000)
    return () => clearInterval(timer)
  }, [load])

  async function mark(w: Win, checked: boolean) {
    setBusy(w.id)
    setError(null)
    const { data, error } = await supabase.rpc('self_checkin_submit', {
      p_token: token,
      p_window_id: w.id,
      p_checked: checked,
    })
    setBusy(null)
    if (error) {
      // Nunca dar por hecho algo que no se guardó.
      setError(
        error.code === 'P0001'
          ? error.message
          : 'NO se guardó. Probá de nuevo y, si no anda, avisá en la oficina de regata.',
      )
      return
    }
    setView(data as View)
  }

  if (view === null) {
    return (
      <div className="page pageNarrow">
        <div className="subtitle">{error ?? 'Cargando…'}</div>
      </div>
    )
  }

  if (view === 'notFound') {
    return (
      <div className="page pageNarrow">
        <div className="title">Este link no es válido</div>
        <div className="subtitle">Pedí en la oficina de regata que te lo manden de nuevo.</div>
      </div>
    )
  }

  const today = view.windows.filter((w) => w.day === view.today)
  const next = view.windows.find((w) => w.day > view.today)
  const over = !!view.end_date && view.today > view.end_date

  return (
    <div className="page pageNarrow">
      <div>
        <div className="title">{view.name}</div>
        <div className="subtitle">
          {[view.event_name, view.class, view.sail_number, view.club].filter(Boolean).join(' · ')}
        </div>
      </div>

      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {over ? (
        <div className="notice">El evento ya terminó.</div>
      ) : (
        <>
          {today.length === 0 && <div className="notice">Hoy todavía no hay horarios de check-in.</div>}
          {today.map((w) => (
            <div key={w.id} className="card selfCard">
              <div className="sectionTitle">{w.kind === 'salida' ? 'Salida al agua' : 'Regreso'}</div>
              <div className="subtitle">
                {w.state === 'open' && `Abierto hasta las ${hour(w.ends_at)}`}
                {w.state === 'scheduled' && `Abre de ${hour(w.starts_at)} a ${hour(w.ends_at)}`}
                {w.state === 'closed' && 'Cerrado'}
              </div>
              {w.checked && w.marked_at && (
                <div className="selfDone">
                  ✓ {w.kind === 'salida' ? 'Saliste' : 'Volviste'} · {hour(w.marked_at)}
                </div>
              )}
              {w.state === 'open' && !w.checked && (
                <button className="button selfButton" disabled={busy !== null} onClick={() => mark(w, true)}>
                  {busy === w.id ? 'Guardando…' : w.kind === 'salida' ? 'Salgo al agua' : 'Ya volví'}
                </button>
              )}
              {w.state === 'open' && w.checked && (
                <button className="link" disabled={busy !== null} onClick={() => mark(w, false)}>
                  Me equivoqué: desmarcar
                </button>
              )}
              {w.state === 'closed' && !w.checked && (
                <div className="subtitle">No quedó marcado. Avisá en la oficina de regata.</div>
              )}
            </div>
          ))}
          {next && (
            <div className="subtitle">
              Próximo: {dayLabel(next.day)}, {next.kind} desde las {hour(next.starts_at)}.
            </div>
          )}
        </>
      )}
    </div>
  )
}
