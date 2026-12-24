'use client'

import { useCallback, useEffect, useState } from 'react'
import { kalai } from '@/lib/supabase'
import { requestMail, type MailOutcome } from '@/lib/sendMail.client'
import MailResult from '@/components/MailResult'

interface Coach {
  user_id: string
  name: string
}

interface Invite {
  id: string
  email: string
}

export default function Coaches({ schoolId, userId, canRemove }: { schoolId: string; userId: string; canRemove: boolean }) {
  const [coaches, setCoaches] = useState<Coach[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [mail, setMail] = useState<MailOutcome | null>(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const [team, pending] = await Promise.all([
      kalai.rpc('school_team', { p_school_id: schoolId }),
      kalai.from('school_invites').select('id, email').eq('school_id', schoolId).is('accepted_at', null).order('email'),
    ])
    if (team.error || pending.error) return setError('No se pudo cargar el equipo.')
    setCoaches(team.data as Coach[])
    setInvites(pending.data)
  }, [schoolId])

  useEffect(() => {
    Promise.resolve().then(load)
  }, [load])

  async function send(address: string) {
    const out = await requestMail('/api/equipos/invitar', { schoolId, email: address })
    if ('link' in out && out.link) setMail(out as MailOutcome)
    else setError((out as { error: string }).error)
  }

  async function invite(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    setMail(null)
    const address = email.trim().toLowerCase()
    const { error: inviteError } = await kalai.rpc('invite_school_coach', { p_school_id: schoolId, p_email: address })
    if (inviteError) setError(inviteError.message)
    else {
      setEmail('')
      await send(address)
      await load()
    }
    setSaving(false)
  }

  async function removeCoach(c: Coach) {
    if (!window.confirm(c.user_id === userId ? '¿Salir de este equipo?' : `¿Sacar a ${c.name} del equipo?`)) return
    const { error: removeError } = await kalai.from('school_coaches').delete().eq('school_id', schoolId).eq('user_id', c.user_id)
    if (removeError) return setError('No se pudo sacar.')
    void load()
  }

  async function cancel(id: string) {
    const { error: cancelError } = await kalai.from('school_invites').delete().eq('id', id)
    if (cancelError) return setError('No se pudo cancelar.')
    void load()
  }

  return (
    <div className="panelStack">
      <form onSubmit={invite} className="teamAdd">
        <input className="input" type="email" placeholder="Mail del entrenador" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <button className="button" type="submit" disabled={saving}>{saving ? 'Invitando…' : 'Invitar entrenador'}</button>
      </form>
      {error && <div className="error">{error}</div>}
      {mail && <MailResult result={mail} />}
      <div className="teamList">
        {coaches.map((c) => (
          <div key={c.user_id} className="teamAttend">
            <span className="teamName">{c.name}</span>
            {(canRemove || c.user_id === userId) && <button className="link" onClick={() => removeCoach(c)}>{c.user_id === userId ? 'Salir' : 'Sacar'}</button>}
          </div>
        ))}
        {invites.map((i) => (
          <div key={i.id} className="teamAttend">
            <span className="teamName">
              {i.email} <span className="badge">Invitación pendiente</span>
            </span>
            <span className="teamActions">
              <button className="link" onClick={() => send(i.email)}>Reenviar mail</button>
              <button className="link" onClick={() => cancel(i.id)}>Cancelar</button>
            </span>
          </div>
        ))}
      </div>
      {coaches.length === 0 && invites.length === 0 && (
        <div className="subtitle">Invitá a los entrenadores: ven los alumnos y el calendario desde acá y desde Coach Data.</div>
      )}
    </div>
  )
}
