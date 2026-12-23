'use client'

import { useEffect, useState, useCallback } from 'react'
import { useRouter, useParams } from 'next/navigation'
import Link from 'next/link'
import { supabase, kalai } from '@/lib/supabase'
import { ROLE_LABELS, INVITABLE_ROLES } from '@/lib/roles'
import { formatDateRange, daysFromToday } from '@/lib/dates'
import { isEventFinished } from '@/lib/budget'
import { EntityLogo } from '@/components/EntityLogo'
import { Tabs, Soon, useHashTab } from '@/components/Tabs'
import { requestMail, type MailOutcome } from '@/lib/sendMail.client'
import MailResult from '@/components/MailResult'

interface Organization {
  id: string
  name: string
  type: string
  description: string | null
  admin_user_id: string
  logo_url: string | null
}

interface MemberRow {
  role: string
  user_id: string
  email: string
}

interface InvitationRow {
  id: string
  email: string
  role: string
  status: string
  token: string
}

interface EventRow {
  id: string
  name: string
  start_date: string | null
  end_date: string | null
  logo_url: string | null
  venue_name: string | null
  venue_city: string | null
  paid: boolean
}

const ORG_TABS = ['eventos', 'escuelas', 'billing', 'miembros', 'configuracion']

type GateState = 'loading' | 'signedOut' | 'notFound' | 'ready'

const ORG_TYPES: Record<string, string> = {
  club: 'Club',
  federacion: 'Federación',
  asociacion: 'Asociación',
  empresa: 'Empresa',
  equipo: 'Equipo de entrenamiento',
  otro: 'Otro',
}

export default function OrganizationPage() {
  const router = useRouter()
  const { id } = useParams<{ id: string }>()
  const [state, setState] = useState<GateState>('loading')
  const [userId, setUserId] = useState<string | null>(null)

  const [org, setOrg] = useState<Organization | null>(null)
  const [members, setMembers] = useState<MemberRow[] | null>(null)
  const [invitations, setInvitations] = useState<InvitationRow[] | null>(null)
  const [events, setEvents] = useState<EventRow[]>([])

  const [name, setName] = useState('')
  const [type, setType] = useState('club')
  const [description, setDescription] = useState('')
  const [savingInfo, setSavingInfo] = useState(false)
  const [infoMsg, setInfoMsg] = useState<string | null>(null)

  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState('staff')
  const [transferTargetId, setTransferTargetId] = useState('')
  const [saving, setSaving] = useState(false)
  const [transferring, setTransferring] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [expandedMemberId, setExpandedMemberId] = useState<string | null>(null)
  const [expandedInviteId, setExpandedInviteId] = useState<string | null>(null)
  const [mailResult, setMailResult] = useState<MailOutcome | null>(null)
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null)

  const [showCreateEvent, setShowCreateEvent] = useState(false)
  const [eventName, setEventName] = useState('')
  const [eventDescription, setEventDescription] = useState('')
  const [eventStart, setEventStart] = useState('')
  const [eventEnd, setEventEnd] = useState('')
  const [creatingEvent, setCreatingEvent] = useState(false)

  const myMembership = members?.find((m) => m.user_id === userId) ?? null
  const isAdmin = myMembership?.role === 'admin'
  const isFounder = !!org && org.admin_user_id === userId
  const [tab, setTab] = useHashTab(ORG_TABS, 'eventos')

  const loadOrg = useCallback(async (organizationId: string) => {
    const { data: orgRow } = await kalai
      .from('organizations')
      .select('id, name, type, description, admin_user_id, logo_url')
      .eq('id', organizationId)
      .maybeSingle()

    if (!orgRow) {
      setOrg(null)
      return null
    }
    setOrg(orgRow)
    setName(orgRow.name)
    setType(orgRow.type)
    setDescription(orgRow.description ?? '')

    const { data: eventRows } = await kalai
      .from('events')
      .select('id, name, start_date, end_date, logo_url, venue_name, venue_city, paid')
      .eq('organization_id', organizationId)
      .order('start_date', { ascending: true, nullsFirst: false })
    setEvents(eventRows ?? [])

    const { data: memberRows } = await kalai
      .from('organization_members')
      .select('role, user_id')
      .eq('organization_id', organizationId)

    const memberIds = (memberRows ?? []).map((m) => m.user_id)
    const { data: profileRows } = memberIds.length
      ? await supabase.from('profiles').select('id, email').in('id', memberIds)
      : { data: [] }
    const emailById = new Map((profileRows ?? []).map((p) => [p.id, p.email as string]))

    setMembers(
      (memberRows ?? []).map((m) => ({
        role: m.role,
        user_id: m.user_id,
        email: emailById.get(m.user_id) ?? m.user_id,
      })),
    )

    const { data: inviteRows } = await kalai
      .from('invitations')
      .select('id, email, role, status, token')
      .eq('organization_id', organizationId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
    setInvitations(inviteRows ?? [])

    return orgRow
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) {
        router.replace('/login')
        setState('signedOut')
        return
      }
      setUserId(session.user.id)

      const orgRow = await loadOrg(id)
      setState(orgRow ? 'ready' : 'notFound')
    })
  }, [id, router, loadOrg])

  async function handleSaveInfo(e: React.FormEvent) {
    e.preventDefault()
    if (!org) return
    setInfoMsg(null)
    setSavingInfo(true)
    const { error } = await kalai
      .from('organizations')
      .update({ name: name.trim(), type, description: description.trim() || null })
      .eq('id', org.id)
    setSavingInfo(false)
    if (error) {
      setErrorMsg(error.message)
      return
    }
    setInfoMsg('Guardado.')
    await loadOrg(org.id)
  }

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault()
    if (!org) return
    setErrorMsg(null)
    setCreatingEvent(true)
    const { data, error } = await kalai.rpc('create_event', {
      p_name: eventName,
      p_description: eventDescription.trim() || null,
      p_start_date: eventStart || null,
      p_end_date: eventEnd || null,
      p_organization_id: org.id,
    })
    setCreatingEvent(false)
    if (error) {
      setErrorMsg(error.message)
      return
    }
    if (data?.id) {
      router.push(`/eventos/${data.id}`)
    }
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault()
    if (!org || !userId) return
    setErrorMsg(null)
    setSaving(true)
    const { data: created, error } = await kalai
      .from('invitations')
      .insert({
      organization_id: org.id,
      email: inviteEmail.trim().toLowerCase(),
      role: inviteRole,
      invited_by: userId,
    })
      .select('id')
      .single()
    setSaving(false)
    if (error) {
      setErrorMsg(error.message)
      return
    }
    setInviteEmail('')
    await loadOrg(org.id)
    await mailInvitation(created.id)
  }

  async function mailInvitation(invitationId: string) {
    setMailResult(null)
    setErrorMsg(null)
    const out = await requestMail('/api/invitaciones/enviar', { invitationId })
    if (out.link === undefined) setErrorMsg(out.error)
    else setMailResult(out)
  }

  async function handleChangeRole(memberUserId: string, role: string) {
    if (!org) return
    setErrorMsg(null)
    const { error } = await kalai
      .from('organization_members')
      .update({ role })
      .eq('organization_id', org.id)
      .eq('user_id', memberUserId)
    if (error) {
      setErrorMsg(error.message)
      return
    }
    await loadOrg(org.id)
  }

  async function handleRemoveMember(memberUserId: string) {
    if (!org) return
    if (!window.confirm('¿Quitar a esta persona de la organización?')) return
    setErrorMsg(null)
    const { error } = await kalai
      .from('organization_members')
      .delete()
      .eq('organization_id', org.id)
      .eq('user_id', memberUserId)
    if (error) {
      setErrorMsg(error.message)
      return
    }
    setExpandedMemberId(null)
    await loadOrg(org.id)
  }

  async function handleRevokeInvitation(invitationId: string) {
    if (!org) return
    if (!window.confirm('¿Cancelar esta invitación? El link deja de funcionar.')) return
    setErrorMsg(null)
    const { error } = await kalai.from('invitations').update({ status: 'revoked' }).eq('id', invitationId)
    if (error) {
      setErrorMsg(error.message)
      return
    }
    await loadOrg(org.id)
  }

  async function copyInviteLink(invitationId: string, token: string) {
    const link = `${window.location.origin}/invite/${token}`
    try {
      await navigator.clipboard.writeText(link)
      setCopiedInviteId(invitationId)
      setTimeout(() => setCopiedInviteId(null), 2000)
    } catch {
      // Clipboard API puede fallar (permiso, contexto no seguro) — el
      // link igual queda visible en pantalla para copiar a mano.
    }
  }

  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault()
    if (!org || !transferTargetId) return
    const targetEmail = members?.find((m) => m.user_id === transferTargetId)?.email
    if (
      !window.confirm(
        `¿Transferir la administración principal a ${targetEmail}? No vas a poder deshacerlo vos mismo: la otra persona pasaría a ser quien puede transferirla de nuevo.`,
      )
    ) {
      return
    }
    setErrorMsg(null)
    setTransferring(true)
    const { error } = await kalai.rpc('transfer_org_ownership', {
      p_organization_id: org.id,
      p_new_founder_user_id: transferTargetId,
    })
    setTransferring(false)
    if (error) {
      setErrorMsg(error.message)
      return
    }
    setTransferTargetId('')
    await loadOrg(org.id)
  }

  if (state === 'loading' || state === 'signedOut') {
    return (
      <div className="page">
        <div className="subtitle">Cargando…</div>
      </div>
    )
  }

  if (state === 'notFound' || !org) {
    return (
      <div className="page pageNarrow">
        <div className="card">
          <div className="error">No pertenecés a esta organización, o no existe.</div>
        </div>
        <Link className="link" href="/cuenta">
          ← Volver a mi cuenta
        </Link>
      </div>
    )
  }

  const upcoming = events.filter((ev) => !isEventFinished(ev.start_date, ev.end_date))
  const past = events.filter((ev) => isEventFinished(ev.start_date, ev.end_date)).reverse()

  const tabs = [
    { id: 'eventos', label: 'Eventos' },
    { id: 'escuelas', label: 'Escuelas', soon: true },
    { id: 'billing', label: 'Billing', soon: true },
    { id: 'miembros', label: 'Miembros' },
    ...(isAdmin ? [{ id: 'configuracion', label: 'Configuración' }] : []),
  ]

  function eventRow(ev: EventRow) {
    const range = formatDateRange(ev.start_date, ev.end_date)
    const inDays = daysFromToday(ev.start_date)
    const when =
      inDays == null
        ? 'Sin fecha'
        : inDays > 1
          ? `Faltan ${inDays} días`
          : inDays === 1
            ? 'Mañana'
            : inDays === 0
              ? 'Hoy'
              : isEventFinished(ev.start_date, ev.end_date)
                ? 'Terminado'
                : 'En curso'
    const place = [ev.venue_name, ev.venue_city].filter(Boolean).join(', ')
    return (
      <Link key={ev.id} href={`/eventos/${ev.id}`} className="eventRow">
        <EntityLogo kind="event" id={ev.id} name={ev.name} url={ev.logo_url} size="s" />
        <div style={{ minWidth: 0 }}>
          <div className="eventName">{ev.name}</div>
          <div className="eventSub">
            {place || 'Sin sede cargada'}
            {isAdmin && !ev.paid && !isEventFinished(ev.start_date, ev.end_date) && ' · Pago pendiente'}
          </div>
        </div>
        <div className="eventWhenBlock">
          <div className="eventWhen">{range ?? '—'}</div>
          <div className="eventWhenSub">{when}</div>
        </div>
      </Link>
    )
  }

  return (
    <div className="dash">
      <div className="crumbs">
        <Link href="/cuenta">Mi cuenta</Link>
        <span>/</span>
        <span>{org.name}</span>
      </div>

      <header className="hero">
        <EntityLogo
          kind="org"
          id={org.id}
          name={org.name}
          url={org.logo_url}
          canEdit={isAdmin}
          onChange={(url) => setOrg({ ...org, logo_url: url })}
        />
        <div className="heroText">
          <div className="heroKicker">{ORG_TYPES[org.type] ?? org.type}</div>
          <h1 className="heroTitle">{org.name}</h1>
          {org.description && <div className="heroMeta">{org.description}</div>}
        </div>
      </header>

      <Tabs tabs={tabs} active={tab} onChange={setTab} />

      {tab === 'eventos' && (
        <div className="tabPanel">
          <div className="stats">
            <div className="stat">
              <span className="statValue">{upcoming.length}</span>
              <span className="statLabel">Próximos eventos</span>
            </div>
            <div className="stat">
              <span className="statValue">{past.length}</span>
              <span className="statLabel">Eventos terminados</span>
            </div>
            <div className="stat">
              <span className="statValue">{members?.length ?? 0}</span>
              <span className="statLabel">Miembros</span>
            </div>
          </div>

          <section>
            <div className="listTitle">
              <div className="sectionTitle">Próximos eventos</div>
              {isAdmin && !showCreateEvent && (
                <button className="button" onClick={() => setShowCreateEvent(true)}>
                  Crear evento
                </button>
              )}
            </div>

            {showCreateEvent && (
              <form
                onSubmit={handleCreateEvent}
                className="formNarrow"
                style={{ display: 'flex', flexDirection: 'column', gap: 16, margin: '8px 0 32px' }}
              >
                <div className="subsectionTitle">Evento nuevo</div>
                <div>
                  <div className="label">Nombre</div>
                  <input className="input" value={eventName} onChange={(e) => setEventName(e.target.value)} required />
                </div>
                <div>
                  <div className="label">Descripción</div>
                  <input
                    className="input"
                    value={eventDescription}
                    onChange={(e) => setEventDescription(e.target.value)}
                  />
                </div>
                <div className="fieldRow">
                  <div>
                    <div className="label">Desde</div>
                    <input
                      className="input"
                      type="date"
                      value={eventStart}
                      onChange={(e) => setEventStart(e.target.value)}
                    />
                  </div>
                  <div>
                    <div className="label">Hasta</div>
                    <input
                      className="input"
                      type="date"
                      value={eventEnd}
                      onChange={(e) => setEventEnd(e.target.value)}
                    />
                  </div>
                </div>
                {errorMsg && <div className="error">{errorMsg}</div>}
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <button className="button" type="submit" disabled={creatingEvent}>
                    {creatingEvent ? 'Creando…' : 'Crear evento'}
                  </button>
                  <button className="button buttonSecondary" type="button" onClick={() => setShowCreateEvent(false)}>
                    Cancelar
                  </button>
                </div>
              </form>
            )}

            {upcoming.length > 0 ? (
              <div className="eventList">{upcoming.map(eventRow)}</div>
            ) : (
              <div className="subtitle">
                {isAdmin
                  ? 'No hay eventos próximos. Creá uno para empezar a cargar inscriptos.'
                  : 'No hay eventos próximos.'}
              </div>
            )}
          </section>

          {past.length > 0 && (
            <section>
              <div className="listTitle">
                <div className="sectionTitle">Eventos terminados</div>
              </div>
              <div className="eventList">{past.map(eventRow)}</div>
            </section>
          )}
        </div>
      )}

      {tab === 'escuelas' && (
        <div className="tabPanel">
          <Soon
            title="Escuelas"
            items={[
              'Entrenadores de cada escuela, invitados por mail',
              'Alumnos: lista de la escuela, con contacto y ficha',
              'Materiales: barcos, velas y gomones, quién usa cada uno y roturas',
              'Calendario de entrenamientos',
              'Asistencias, tomadas desde Coach Data',
            ]}
          />
        </div>
      )}

      {tab === 'billing' && (
        <div className="tabPanel">
          <Soon
            title="Billing"
            items={[
              'Coach Data Pro para los entrenadores de la organización, asignado por mail',
              'Regatta RC para los eventos',
              'Pagos de cada evento y comprobantes',
            ]}
          />
        </div>
      )}

      {tab === 'miembros' && (
        <div className="tabPanel">
          <div className="split">
            <div className="card">
              <div className="sectionTitle">Miembros</div>
              <div className="subtitle">
                Admin maneja todo, incluidos miembros y eventos. Staff entra a los eventos donde se le dé acceso.
              </div>
              {members && members.length > 0 ? (
                members.map((m) => {
                  const expanded = expandedMemberId === m.user_id
                  const memberIsFounder = m.user_id === org.admin_user_id
                  const canEditThisRow = isAdmin && !memberIsFounder
                  return (
                    <div key={m.user_id} style={{ borderBottom: '1px solid var(--k-line)' }}>
                      <div
                        className="memberRow"
                        style={{ borderBottom: 'none', cursor: canEditThisRow ? 'pointer' : 'default' }}
                        onClick={() => canEditThisRow && setExpandedMemberId(expanded ? null : m.user_id)}
                      >
                        <span>{m.email}</span>
                        <div style={{ display: 'flex', gap: 6 }}>
                          {memberIsFounder && <span className="badge">Fundador</span>}
                          <span className="badge">{ROLE_LABELS[m.role] ?? m.role}</span>
                        </div>
                      </div>
                      {canEditThisRow && expanded && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 16 }}>
                          <div>
                            <div className="label">Rol</div>
                            <select
                              className="select"
                              value={m.role}
                              onChange={(e) => handleChangeRole(m.user_id, e.target.value)}
                            >
                              {Object.entries(ROLE_LABELS).map(([value, label]) => (
                                <option key={value} value={value}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          </div>
                          {errorMsg && <div className="error">{errorMsg}</div>}
                          <button className="button buttonSecondary" onClick={() => handleRemoveMember(m.user_id)}>
                            Quitar de la organización
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })
              ) : (
                <div className="subtitle">Todavía no hay miembros.</div>
              )}

              {invitations && invitations.length > 0 && (
                <>
                  <div className="subsectionTitle">Invitaciones pendientes</div>
                  {invitations.map((inv) => {
                    const expanded = expandedInviteId === inv.id
                    return (
                      <div key={inv.id} style={{ borderBottom: '1px solid var(--k-line)' }}>
                        <div
                          className="memberRow"
                          style={{ borderBottom: 'none', cursor: 'pointer' }}
                          onClick={() => setExpandedInviteId(expanded ? null : inv.id)}
                        >
                          <span>{inv.email}</span>
                          <span className="badge">{ROLE_LABELS[inv.role] ?? inv.role}</span>
                        </div>
                        {expanded && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingBottom: 16 }}>
                            <div className="code">{`${window.location.origin}/invite/${inv.token}`}</div>
                            <div style={{ display: 'flex', gap: 16 }}>
                              <button
                                className="link"
                                style={{ background: 'none', border: 'none', cursor: 'pointer' }}
                                onClick={() => copyInviteLink(inv.id, inv.token)}
                              >
                                {copiedInviteId === inv.id ? '¡Copiado!' : 'Copiar link'}
                              </button>
                              <button
                                className="link"
                                style={{ background: 'none', border: 'none', cursor: 'pointer' }}
                                onClick={() => mailInvitation(inv.id)}
                              >
                                Mandar el mail de nuevo
                              </button>
                              <button
                                className="link"
                                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--k-ink)' }}
                                onClick={() => handleRevokeInvitation(inv.id)}
                              >
                                Cancelar invitación
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </>
              )}
            </div>

            {isAdmin && (
              <form className="card" onSubmit={handleInvite}>
                <div className="sectionTitle">Invitar a alguien</div>
                <div className="subtitle">
                  Le llega una invitación para sumarse con su cuenta de Kalai (la misma de Coach Data).
                </div>
                <div>
                  <div className="label">Email</div>
                  <input
                    className="input"
                    type="email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <div className="label">Rol</div>
                  <select className="select" value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}>
                    {INVITABLE_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>
                {errorMsg && <div className="error">{errorMsg}</div>}
                <button className="button" type="submit" disabled={saving}>
                  {saving ? 'Invitando…' : 'Invitar'}
                </button>
                {mailResult && <MailResult result={mailResult} />}
              </form>
            )}
          </div>
        </div>
      )}

      {tab === 'configuracion' && isAdmin && (
        <div className="tabPanel">
          <div className="split">
            <form className="card" onSubmit={handleSaveInfo}>
              <div className="sectionTitle">Datos de la organización</div>
              <div>
                <div className="label">Nombre</div>
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div>
                <div className="label">Tipo</div>
                <select className="select" value={type} onChange={(e) => setType(e.target.value)}>
                  {Object.entries(ORG_TYPES).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <div className="label">Descripción</div>
                <input
                  className="input"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Qué es, objetivos…"
                />
              </div>
              <div className="subtitle">El logo se cambia tocándolo, arriba.</div>
              {infoMsg && <div className="success">{infoMsg}</div>}
              <button className="button" type="submit" disabled={savingInfo}>
                {savingInfo ? 'Guardando…' : 'Guardar'}
              </button>
            </form>

            {isFounder && members && members.length > 1 && (
              <form className="card" onSubmit={handleTransfer}>
                <div className="sectionTitle">Transferir administración principal</div>
                <div className="subtitle">
                  Sos el admin fundador: solo vos podés borrar la organización, y nadie puede sacarte de admin. Si
                  querés dejarle esa responsabilidad a otra persona, elegila acá. Vas a seguir siendo admin, pero dejás
                  de ser el fundador.
                </div>
                <div>
                  <div className="label">Nuevo admin principal</div>
                  <select
                    className="select"
                    value={transferTargetId}
                    onChange={(e) => setTransferTargetId(e.target.value)}
                    required
                  >
                    <option value="" disabled>
                      Elegí un miembro
                    </option>
                    {members
                      .filter((m) => m.user_id !== userId)
                      .map((m) => (
                        <option key={m.user_id} value={m.user_id}>
                          {m.email}
                        </option>
                      ))}
                  </select>
                </div>
                {errorMsg && <div className="error">{errorMsg}</div>}
                <button className="button buttonSecondary" type="submit" disabled={transferring || !transferTargetId}>
                  {transferring ? 'Transfiriendo…' : 'Transferir administración principal'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
