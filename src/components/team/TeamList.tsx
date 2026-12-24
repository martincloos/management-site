'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { kalai } from '@/lib/supabase'
import type { Team } from '@/lib/team'

interface SchoolInvite {
  id: string
  school_name: string
  invited_by_name: string
}

/**
 * Equipos que puedo abrir. Con `organizationId`, los de esa organización (y su
 * admin puede crear más). Sin él, todos los míos y las invitaciones pendientes.
 */
export default function TeamList({ organizationId, canCreate }: { organizationId?: string; canCreate?: boolean }) {
  const [teams, setTeams] = useState<Team[] | null>(null)
  const [invites, setInvites] = useState<SchoolInvite[]>([])
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const { data, error: loadError } = await kalai.rpc('my_teams')
    if (loadError) return setError('No se pudieron cargar los equipos.')
    setTeams((data as Team[]).filter((t) => !organizationId || t.organization_id === organizationId))
    if (!organizationId) {
      const { data: pending } = await kalai.rpc('my_school_invites')
      setInvites((pending as SchoolInvite[] | null) ?? [])
    }
  }, [organizationId])

  useEffect(() => {
    Promise.resolve().then(load)
  }, [load])

  async function create(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    const { error: createError } = await kalai.rpc('create_school', { p_organization_id: organizationId, p_name: name })
    setSaving(false)
    if (createError) return setError(createError.message)
    setError(null)
    setName('')
    void load()
  }

  async function accept(id: string) {
    const { error: acceptError } = await kalai.rpc('accept_school_invite', { p_invite_id: id })
    if (acceptError) return setError(acceptError.message)
    void load()
  }

  // En "Mi cuenta", quien no tiene equipos ni invitaciones no ve la sección.
  if (!organizationId && !teams?.length && !invites.length) return null

  return (
    <section>
      <div className="listTitle">
        <div className="sectionTitle">{organizationId ? 'Equipos' : 'Tus equipos'}</div>
      </div>
      {invites.map((i) => (
        <div key={i.id} className="teamAttend">
          <span className="teamName">
            {i.invited_by_name} te invitó a {i.school_name}
          </span>
          <button className="button" onClick={() => accept(i.id)}>Aceptar</button>
        </div>
      ))}
      {error && <div className="error">{error}</div>}
      {canCreate && (
        <form onSubmit={create} className="teamAdd">
          <input className="input" placeholder="Nombre del equipo (ej. Optimist competencia)" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          <button className="button" type="submit" disabled={saving}>Crear equipo</button>
        </form>
      )}
      {teams && teams.length > 0 ? (
        <div className="teamList">
          {teams.map((t) => (
            <Link key={t.id} href={`/equipos/${t.id}`} className="teamRow">
              <span className="teamName">{t.name}</span>
              <span className="teamSub">{organizationId || t.is_personal ? '' : t.organization_name}</span>
              <span className="teamSub">{t.students} {t.students === 1 ? 'alumno' : 'alumnos'}</span>
              <span />
            </Link>
          ))}
        </div>
      ) : (
        organizationId && teams && <div className="subtitle">{canCreate ? 'Creá el primer equipo y sumá alumnos y entrenadores.' : 'No sos entrenador de ningún equipo de esta organización.'}</div>
      )}
    </section>
  )
}
