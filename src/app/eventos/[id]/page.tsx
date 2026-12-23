'use client'

import { useEffect, useState, useCallback } from 'react'
import { useRouter, useParams } from 'next/navigation'
import Link from 'next/link'
import { supabase, kalai } from '@/lib/supabase'
import { EVENT_ROLE_LABELS, EVENT_INVITABLE_ROLES, EVENT_ACCESS, type EventSection } from '@/lib/roles'
import {
  daysUntil,
  eventBudgetUsd,
  eventDays,
  fetchOfficialArsRate,
  isEventFinished,
  PAYMENT_LOCK_DAYS,
  PAYMENT_WARNING_DAYS,
  type OfficialRate,
} from '@/lib/budget'
import EventList from '@/components/EventList'
import { EntityLogo } from '@/components/EntityLogo'
import { Tabs, Soon, useHashTab } from '@/components/Tabs'
import { formatDateRange } from '@/lib/dates'
import RaceCoursesSection from '@/components/RaceCoursesSection'
import CheckinControl from '@/components/CheckinControl'
import Acreditacion from '@/components/Acreditacion'
import { requestMail, type MailOutcome } from '@/lib/sendMail.client'
import MailResult from '@/components/MailResult'

interface EventRow {
  id: string
  name: string
  description: string | null
  start_date: string | null
  end_date: string | null
  organization_id: string | null
  created_by: string
  venue_name: string | null
  venue_address: string | null
  venue_city: string | null
  venue_country: string | null
  num_classes: number | null
  expected_participants: number | null
  num_race_courses: number | null
  paid: boolean
  hidden_by_founder: boolean
  logo_url: string | null
  organizations: { name: string; logo_url: string | null } | null
}

const EVENT_TABS = ['resumen', 'administracion', 'roles', 'jueces', 'notice', 'configuracion']

type AdminSection = 'checkin' | 'acreditacion' | 'cambios' | 'inscriptos' | 'entrenadores'

interface MemberRow {
  role: string
  user_id: string
  email: string
}

interface InvitationRow {
  id: string
  email: string
  role: string
  token: string
}

type GateState = 'loading' | 'signedOut' | 'notFound' | 'ready'

export default function EventPage() {
  const router = useRouter()
  const { id } = useParams<{ id: string }>()
  const [state, setState] = useState<GateState>('loading')
  const [userId, setUserId] = useState<string | null>(null)

  const [event, setEvent] = useState<EventRow | null>(null)
  const [founderEmail, setFounderEmail] = useState('')
  const [isOrgAdmin, setIsOrgAdmin] = useState(false)
  const [members, setMembers] = useState<MemberRow[] | null>(null)
  const [invitations, setInvitations] = useState<InvitationRow[] | null>(null)

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [venueName, setVenueName] = useState('')
  const [venueAddress, setVenueAddress] = useState('')
  const [venueCity, setVenueCity] = useState('')
  const [venueCountry, setVenueCountry] = useState('')
  const [numClasses, setNumClasses] = useState('')
  const [expectedParticipants, setExpectedParticipants] = useState('')
  const [numRaceCourses, setNumRaceCourses] = useState('')
  const [savingInfo, setSavingInfo] = useState(false)
  const [infoMsg, setInfoMsg] = useState<string | null>(null)
  const [arsRate, setArsRate] = useState<OfficialRate | null>(null)
  const [entrantsCount, setEntrantsCount] = useState<number | null>(null)
  const [coachesCount, setCoachesCount] = useState<number | null>(null)
  const [tab, setTab] = useHashTab(EVENT_TABS, 'resumen')
  const [adminSection, setAdminSection] = useState<AdminSection>('checkin')

  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState('secretario')
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [expandedMemberId, setExpandedMemberId] = useState<string | null>(null)
  const [expandedInviteId, setExpandedInviteId] = useState<string | null>(null)
  const [mailResult, setMailResult] = useState<MailOutcome | null>(null)
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null)

  const isFounder = !!event && event.created_by === userId
  // Qué ve y qué toca cada rol (lib/roles.ts). El admin de la organización y
  // quien creó el evento son administradores generales.
  const myMembership = members?.find((m) => m.user_id === userId)
  const myRole = isFounder || isOrgAdmin ? 'admin' : (myMembership?.role ?? '')
  const isEventAdmin = myRole === 'admin'
  const access = EVENT_ACCESS[myRole]
  const isStaff = !!access
  const can = (section: EventSection) => !!access?.edits.includes(section)
  const days = event ? eventDays(event.start_date, event.end_date) : 1
  const budgetUsd = event ? eventBudgetUsd(days, event.expected_participants ?? 0, event.num_race_courses ?? 0) : 0
  const daysToStart = event ? daysUntil(event.start_date) : null
  const showPaymentWarning = !!event && !event.paid && daysToStart !== null && daysToStart <= PAYMENT_WARNING_DAYS
  const isLocked = !!event && !event.paid && daysToStart !== null && daysToStart <= PAYMENT_LOCK_DAYS
  const overageCount =
    event && event.expected_participants != null && entrantsCount != null
      ? entrantsCount - event.expected_participants
      : 0
  const overageUsd = overageCount > 0 ? Math.round(overageCount * 0.3 * days * 100) / 100 : 0
  const finished = event ? isEventFinished(event.start_date, event.end_date) : false
  const [lifecycleSaving, setLifecycleSaving] = useState(false)
  const [lifecycleError, setLifecycleError] = useState<string | null>(null)

  useEffect(() => {
    if (event && !arsRate) {
      fetchOfficialArsRate().then(setArsRate)
    }
  }, [event, arsRate])

  const loadEvent = useCallback(async (eventId: string, currentUserId: string) => {
    const { data: eventRow } = await kalai
      .from('events')
      .select(
        'id, name, description, start_date, end_date, organization_id, created_by, venue_name, venue_address, venue_city, venue_country, num_classes, expected_participants, num_race_courses, paid, hidden_by_founder, logo_url, organizations(name, logo_url)',
      )
      .eq('id', eventId)
      .maybeSingle()

    if (!eventRow) {
      return null
    }
    const typedEvent = eventRow as unknown as EventRow
    setEvent(typedEvent)
    setName(typedEvent.name)
    setDescription(typedEvent.description ?? '')
    setStartDate(typedEvent.start_date ?? '')
    setEndDate(typedEvent.end_date ?? '')
    setVenueName(typedEvent.venue_name ?? '')
    setVenueAddress(typedEvent.venue_address ?? '')
    setVenueCity(typedEvent.venue_city ?? '')
    setVenueCountry(typedEvent.venue_country ?? '')
    setNumClasses(typedEvent.num_classes != null ? String(typedEvent.num_classes) : '')
    setExpectedParticipants(typedEvent.expected_participants != null ? String(typedEvent.expected_participants) : '')
    setNumRaceCourses(typedEvent.num_race_courses != null ? String(typedEvent.num_race_courses) : '')

    const { data: founderProfile } = await supabase
      .from('profiles')
      .select('email')
      .eq('id', typedEvent.created_by)
      .maybeSingle()
    setFounderEmail(founderProfile?.email ?? typedEvent.created_by)

    if (typedEvent.organization_id) {
      const { data: myOrgMembership } = await kalai
        .from('organization_members')
        .select('role')
        .eq('organization_id', typedEvent.organization_id)
        .eq('user_id', currentUserId)
        .maybeSingle()
      setIsOrgAdmin(myOrgMembership?.role === 'admin')
    } else {
      setIsOrgAdmin(false)
    }

    const { data: memberRows } = await kalai.from('event_memberships').select('role, user_id').eq('event_id', eventId)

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
      .eq('event_id', eventId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
    setInvitations(inviteRows ?? [])

    const [{ count: nEntrants }, { count: nCoaches }] = await Promise.all([
      kalai.from('event_entrants').select('id', { count: 'exact', head: true }).eq('event_id', eventId),
      kalai.from('event_coaches').select('id', { count: 'exact', head: true }).eq('event_id', eventId),
    ])
    setEntrantsCount(nEntrants ?? null)
    setCoachesCount(nCoaches ?? null)

    return typedEvent
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) {
        router.replace('/login')
        setState('signedOut')
        return
      }
      setUserId(session.user.id)
      const eventRow = await loadEvent(id, session.user.id)
      setState(eventRow ? 'ready' : 'notFound')
    })
  }, [id, router, loadEvent])

  async function handleSaveInfo(e: React.FormEvent) {
    e.preventDefault()
    if (!event || !userId) return
    setInfoMsg(null)
    setSavingInfo(true)
    const { error } = await kalai
      .from('events')
      .update({
        name: name.trim(),
        description: description.trim() || null,
        start_date: startDate || null,
        end_date: endDate || null,
        venue_name: venueName.trim() || null,
        venue_address: venueAddress.trim() || null,
        venue_city: venueCity.trim() || null,
        venue_country: venueCountry.trim() || null,
        num_classes: numClasses ? Number(numClasses) : null,
        expected_participants: expectedParticipants ? Number(expectedParticipants) : null,
        num_race_courses: numRaceCourses ? Number(numRaceCourses) : null,
      })
      .eq('id', event.id)
    setSavingInfo(false)
    if (error) {
      setErrorMsg(error.message)
      return
    }
    setInfoMsg('Guardado.')
    await loadEvent(event.id, userId)
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault()
    if (!event || !userId) return
    setErrorMsg(null)
    setSaving(true)
    const { data: created, error } = await kalai
      .from('invitations')
      .insert({
      event_id: event.id,
      organization_id: event.organization_id,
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
    await loadEvent(event.id, userId)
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
    if (!event || !userId) return
    setErrorMsg(null)
    const { error } = await kalai
      .from('event_memberships')
      .update({ role })
      .eq('event_id', event.id)
      .eq('user_id', memberUserId)
    if (error) {
      setErrorMsg(error.message)
      return
    }
    await loadEvent(event.id, userId)
  }

  async function handleRemoveMember(memberUserId: string) {
    if (!event || !userId) return
    if (!window.confirm('¿Quitar a esta persona del evento?')) return
    setErrorMsg(null)
    const { error } = await kalai
      .from('event_memberships')
      .delete()
      .eq('event_id', event.id)
      .eq('user_id', memberUserId)
    if (error) {
      setErrorMsg(error.message)
      return
    }
    setExpandedMemberId(null)
    await loadEvent(event.id, userId)
  }

  async function handleRevokeInvitation(invitationId: string) {
    if (!event || !userId) return
    if (!window.confirm('¿Cancelar esta invitación? El link deja de funcionar.')) return
    setErrorMsg(null)
    const { error } = await kalai.from('invitations').update({ status: 'revoked' }).eq('id', invitationId)
    if (error) {
      setErrorMsg(error.message)
      return
    }
    await loadEvent(event.id, userId)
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

  async function handleDeleteEvent() {
    if (!event) return
    if (!window.confirm('¿Borrar este evento definitivamente? No se puede deshacer.')) return
    setLifecycleError(null)
    setLifecycleSaving(true)
    const { error } = await kalai.from('events').delete().eq('id', event.id)
    setLifecycleSaving(false)
    if (error) {
      setLifecycleError(error.message)
      return
    }
    router.push('/cuenta')
  }

  async function handleHideEvent() {
    if (!event) return
    setLifecycleError(null)
    setLifecycleSaving(true)
    const { error } = await kalai.from('events').update({ hidden_by_founder: true }).eq('id', event.id)
    setLifecycleSaving(false)
    if (error) {
      setLifecycleError(error.message)
      return
    }
    router.push('/cuenta')
  }

  if (state === 'loading' || state === 'signedOut') {
    return (
      <div className="page">
        <div className="subtitle">Cargando…</div>
      </div>
    )
  }

  if (state === 'notFound' || !event) {
    return (
      <div className="page pageNarrow">
        <div className="card">
          <div className="error">No pertenecés a este evento, o no existe.</div>
        </div>
        <Link className="link" href="/cuenta">
          ← Volver a mi cuenta
        </Link>
      </div>
    )
  }

  const range = formatDateRange(event.start_date, event.end_date)
  const place = [event.venue_name, event.venue_city].filter(Boolean).join(', ')
  const staffCount = (members ?? []).filter((m) => EVENT_ACCESS[m.role]).length
  // Los entrenadores no tienen acceso al panel: no van en la lista de personas.
  const people = (members ?? []).filter((m) => m.role !== 'entrenador')
  const coachUsers = (members ?? []).filter((m) => m.role === 'entrenador').length

  const tabs = [
    { id: 'resumen', label: 'Resumen' },
    ...(isStaff ? [{ id: 'administracion', label: 'Administración' }] : []),
    ...(isEventAdmin ? [{ id: 'roles', label: 'Roles y usuarios' }] : []),
    ...(access?.jueces ? [{ id: 'jueces', label: 'Jueces', soon: true }] : []),
    ...(access?.notice ? [{ id: 'notice', label: 'Notice board', soon: true }] : []),
    ...(isEventAdmin ? [{ id: 'configuracion', label: 'Configuración' }] : []),
  ]

  const allSections: { id: AdminSection; label: string; soon?: boolean }[] = [
    { id: 'checkin', label: 'Check-in' },
    { id: 'acreditacion', label: 'Acreditación' },
    { id: 'inscriptos', label: 'Inscriptos' },
    { id: 'entrenadores', label: 'Entrenadores' },
    { id: 'cambios', label: 'Cambios de inscripción', soon: true },
  ]
  const adminSections = allSections.filter((a) => access?.sections.includes(a.id))
  // La sección elegida, o la primera que este rol puede ver.
  const section = adminSections.some((a) => a.id === adminSection) ? adminSection : adminSections[0]?.id

  return (
    <div className="dash">
      <div className="crumbs">
        <Link href="/cuenta">Mi cuenta</Link>
        <span>/</span>
        {event.organization_id && (
          <>
            <Link href={`/organizaciones/${event.organization_id}`}>{event.organizations?.name ?? 'Organización'}</Link>
            <span>/</span>
          </>
        )}
        <span>{event.name}</span>
      </div>

      <header className="hero">
        <EntityLogo
          kind="event"
          id={event.id}
          name={event.name}
          url={event.logo_url}
          canEdit={isEventAdmin && !isLocked}
          onChange={(url) => setEvent({ ...event, logo_url: url })}
        />
        <div className="heroText">
          {event.organizations && (
            <div className="heroKicker">
              <Link href={`/organizaciones/${event.organization_id}`}>{event.organizations.name}</Link>
            </div>
          )}
          <h1 className="heroTitle">{event.name}</h1>
          <div className="heroMeta">
            {range && <span className="heroDates">{range}</span>}
            {place && <span>{place}</span>}
            {isEventAdmin && (
              <span className="badge" style={event.paid ? {} : { color: 'var(--k-boya-ink)' }}>
                {event.paid ? 'Pagado' : 'Pago pendiente'}
              </span>
            )}
          </div>
        </div>
      </header>

      <Tabs tabs={tabs} active={tab} onChange={setTab} />

      {tab === 'resumen' && (
        <div className="tabPanel">
          {isLocked && isEventAdmin && (
            <div className="notice">
              <div className="noticeTitle">Evento bloqueado por falta de pago</div>
              <div className="subtitle">
                Faltan {PAYMENT_LOCK_DAYS} días o menos para el evento y el pago sigue pendiente, así que quedó en solo
                lectura. Escribinos para regularizarlo.
              </div>
            </div>
          )}
          {!isLocked && showPaymentWarning && isEventAdmin && (
            <div className="notice">
              <div className="noticeTitle">Pago pendiente</div>
              <div className="subtitle">
                Faltan {daysToStart} días para el evento. A los {PAYMENT_LOCK_DAYS} días o menos sin pago, el evento se
                bloquea. Escribinos para coordinar el pago.
              </div>
            </div>
          )}

          <div className="stats">
            <div className="stat">
              <span className="statValue">{entrantsCount ?? '—'}</span>
              <span className="statLabel">Barcos inscriptos</span>
            </div>
            <div className="stat">
              <span className="statValue">{coachesCount ?? '—'}</span>
              <span className="statLabel">Entrenadores cargados</span>
            </div>
            <div className="stat">
              <span className="statValue">{coachUsers}</span>
              <span className="statLabel">Entrenadores con cuenta</span>
            </div>
            <div className="stat">
              <span className="statValue">{staffCount}</span>
              <span className="statLabel">Staff</span>
            </div>
            {daysToStart !== null && daysToStart >= 0 && (
              <div className="stat">
                <span className="statValue">{daysToStart}</span>
                <span className="statLabel">{daysToStart === 1 ? 'Día para empezar' : 'Días para empezar'}</span>
              </div>
            )}
          </div>

          <div className="split">
            <div className="card">
              <div className="sectionTitle">El evento</div>
              {event.description ? (
                <div style={{ fontSize: 17, lineHeight: 1.5 }}>{event.description}</div>
              ) : (
                <div className="subtitle">
                  {isEventAdmin ? 'Sin descripción. Se carga en Configuración.' : 'Sin descripción.'}
                </div>
              )}
              {(event.venue_name || event.venue_address) && (
                <div>
                  <div className="label">Sede</div>
                  <div className="subtitle">
                    {[event.venue_name, event.venue_address, event.venue_city, event.venue_country]
                      .filter(Boolean)
                      .join(', ')}
                  </div>
                </div>
              )}
            </div>
            {isStaff && (
              <div className="card">
                <div className="sectionTitle">Ir a</div>
                {adminSections
                  .filter((a) => !a.soon)
                  .map((a) => (
                    <button
                      key={a.id}
                      className="memberRow"
                      style={{
                        background: 'none',
                        border: 'none',
                        borderBottom: '1px solid var(--k-line)',
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                        textAlign: 'left',
                        width: '100%',
                        color: 'var(--k-tint)',
                        fontWeight: 600,
                      }}
                      onClick={() => {
                        setAdminSection(a.id)
                        setTab('administracion')
                      }}
                    >
                      {a.label}
                    </button>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'administracion' && isStaff && userId && (
        <div className="tabPanel">
          <div className="adminLayout">
            <nav className="sideNav">
              {adminSections.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className={`sideNavItem${section === a.id ? ' sideNavActive' : ''}${a.soon ? ' sideNavSoon' : ''}`}
                  onClick={() => setAdminSection(a.id)}
                >
                  {a.label}
                </button>
              ))}
            </nav>
            <div className="panelStack">
              {section === 'checkin' && (
                <CheckinControl
                  eventId={event.id}
                  startDate={event.start_date}
                  endDate={event.end_date}
                  userId={userId}
                  canEdit={can('checkin')}
                  locked={isLocked}
                />
              )}
              {section === 'acreditacion' && (
                <Acreditacion eventId={event.id} userId={userId} canEdit={can('acreditacion')} locked={isLocked} />
              )}
              {section === 'inscriptos' && (
                <EventList
                  kind="entrants"
                  eventId={event.id}
                  userId={userId}
                  canEdit={can('inscriptos')}
                  locked={isLocked}
                  onCountChange={setEntrantsCount}
                />
              )}
              {section === 'entrenadores' && (
                <EventList
                  kind="coaches"
                  eventId={event.id}
                  userId={userId}
                  canEdit={can('entrenadores')}
                  locked={isLocked}
                  onCountChange={setCoachesCount}
                />
              )}
              {section === 'cambios' && (
                <Soon
                  title="Cambios de inscripción"
                  items={[
                    'Agregar o dar de baja inscriptos y entrenadores después de la importación',
                    'Registro de cada cambio: quién lo hizo y cuándo',
                  ]}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'roles' && isEventAdmin && (
        <div className="tabPanel">
          <div className="split">
            <div className="card">
              <div className="sectionTitle">Personas con acceso</div>
              <div className="subtitle">
                Los admins de {event.organizations?.name ?? 'la organización'} son administradores generales del evento.
                Los entrenadores no se invitan acá: entran desde Acreditación y usan Coach Data.
              </div>
              <div className="memberRow">
                <span>{founderEmail}</span>
                <span className="badge">Creó el evento</span>
              </div>
              {people.length > 0 ? (
                people.map((m) => {
                  const expanded = expandedMemberId === m.user_id
                  return (
                    <div key={m.user_id} style={{ borderBottom: '1px solid var(--k-line)' }}>
                      <div
                        className="memberRow"
                        style={{ borderBottom: 'none', cursor: isEventAdmin ? 'pointer' : 'default' }}
                        onClick={() => isEventAdmin && setExpandedMemberId(expanded ? null : m.user_id)}
                      >
                        <span>{m.email}</span>
                        <span className="badge">{EVENT_ROLE_LABELS[m.role] ?? m.role}</span>
                      </div>
                      {isEventAdmin && expanded && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 16 }}>
                          <div>
                            <div className="label">Rol</div>
                            <select
                              className="select"
                              value={m.role}
                              onChange={(e) => handleChangeRole(m.user_id, e.target.value)}
                            >
                              {EVENT_INVITABLE_ROLES.map((value) => (
                                <option key={value} value={value}>
                                  {EVENT_ROLE_LABELS[value]}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="subtitle">{EVENT_ACCESS[m.role]?.detail}</div>
                          {errorMsg && <div className="error">{errorMsg}</div>}
                          <button className="button buttonSecondary" onClick={() => handleRemoveMember(m.user_id)}>
                            Quitar del evento
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })
              ) : (
                <div className="subtitle">Todavía no invitaste a nadie.</div>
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
                          <span className="badge">{EVENT_ROLE_LABELS[inv.role] ?? inv.role}</span>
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
            {isEventAdmin && !isLocked && (
              <form className="card" onSubmit={handleInvite}>
                <div className="sectionTitle">Invitar a alguien</div>
                <div className="subtitle">
                  Le llega una invitación para entrar con su cuenta de Kalai (la misma de Coach Data).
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
                    {EVENT_INVITABLE_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {EVENT_ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="subtitle">{EVENT_ACCESS[inviteRole]?.detail}</div>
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

      {tab === 'jueces' && access?.jueces && (
        <div className="tabPanel">
          <Soon
            title="Jueces"
            items={['Cargar y administrar protestas', 'Pedidos de reparación', 'Audiencias y resoluciones']}
          />
        </div>
      )}

      {tab === 'notice' && access?.notice && (
        <div className="tabPanel">
          <Soon
            title="Notice board"
            items={[
              'Publicar documentos del evento (instrucciones, avisos, resultados)',
              'Horarios de protestas y audiencias',
              'Recibir protestas y pedidos de los participantes',
              'Elegir qué es público y qué no',
            ]}
          />
        </div>
      )}

      {tab === 'configuracion' && isEventAdmin && (
        <div className="tabPanel">
          <div className="split">
            <div className="panelStack">
              <form className="card" onSubmit={handleSaveInfo}>
                <div className="sectionTitle">Datos del evento</div>
                <div className="subtitle">El logo se cambia tocándolo, arriba.</div>
                {isEventAdmin ? (
                  <>
                    <fieldset
                      disabled={isLocked}
                      style={{
                        border: 'none',
                        padding: 0,
                        margin: 0,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 16,
                      }}
                    >
                      <div>
                        <div className="label">Nombre</div>
                        <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
                      </div>
                      <div>
                        <div className="label">Descripción</div>
                        <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
                      </div>
                      <div className="fieldRow">
                        <div style={{ flex: 1 }}>
                          <div className="label">Desde</div>
                          <input
                            className="input"
                            type="date"
                            value={startDate}
                            onChange={(e) => setStartDate(e.target.value)}
                          />
                        </div>
                        <div style={{ flex: 1 }}>
                          <div className="label">Hasta</div>
                          <input
                            className="input"
                            type="date"
                            value={endDate}
                            onChange={(e) => setEndDate(e.target.value)}
                          />
                        </div>
                      </div>

                      <div className="subsectionTitle">Sede</div>
                      <div>
                        <div className="label">Club / lugar</div>
                        <input className="input" value={venueName} onChange={(e) => setVenueName(e.target.value)} />
                      </div>
                      <div>
                        <div className="label">Dirección</div>
                        <input
                          className="input"
                          value={venueAddress}
                          onChange={(e) => setVenueAddress(e.target.value)}
                        />
                      </div>
                      <div className="fieldRow">
                        <div style={{ flex: 1 }}>
                          <div className="label">Ciudad</div>
                          <input className="input" value={venueCity} onChange={(e) => setVenueCity(e.target.value)} />
                        </div>
                        <div style={{ flex: 1 }}>
                          <div className="label">País</div>
                          <input
                            className="input"
                            value={venueCountry}
                            onChange={(e) => setVenueCountry(e.target.value)}
                          />
                        </div>
                      </div>

                      <div className="subsectionTitle">Escala del evento</div>
                      <div className="fieldRow">
                        <div style={{ flex: 1 }}>
                          <div className="label">Clases</div>
                          <input
                            className="input"
                            type="number"
                            min="0"
                            value={numClasses}
                            onChange={(e) => setNumClasses(e.target.value)}
                          />
                        </div>
                        <div style={{ flex: 1 }}>
                          <div className="label">Participantes estimados</div>
                          <input
                            className="input"
                            type="number"
                            min="0"
                            value={expectedParticipants}
                            onChange={(e) => setExpectedParticipants(e.target.value)}
                          />
                        </div>
                        <div style={{ flex: 1 }}>
                          <div className="label">Canchas de regata</div>
                          <input
                            className="input"
                            type="number"
                            min="0"
                            value={numRaceCourses}
                            onChange={(e) => setNumRaceCourses(e.target.value)}
                          />
                        </div>
                      </div>

                      {infoMsg && <div className="success">{infoMsg}</div>}
                      <button className="button" type="submit" disabled={savingInfo}>
                        {savingInfo ? 'Guardando…' : 'Guardar'}
                      </button>
                    </fieldset>
                  </>
                ) : (
                  <>
                    <div style={{ fontSize: 20, fontWeight: 700 }}>{event.name}</div>
                    {event.description && <div className="subtitle">{event.description}</div>}
                    {(event.start_date || event.end_date) && (
                      <div className="subtitle">
                        {event.start_date ?? '?'} al {event.end_date ?? '?'}
                      </div>
                    )}
                    {event.venue_name && (
                      <div className="subtitle">
                        {event.venue_name}
                        {event.venue_city ? `, ${event.venue_city}` : ''}
                      </div>
                    )}
                  </>
                )}
              </form>

              {isEventAdmin && (
                <RaceCoursesSection
                  eventId={event.id}
                  eventName={event.name}
                  venueName={event.venue_name}
                  startDate={event.start_date}
                  endDate={event.end_date}
                  numRaceCourses={event.num_race_courses}
                  canEdit={isEventAdmin}
                  locked={isLocked}
                />
              )}
            </div>
            <div className="panelStack">
              {isEventAdmin && (
                <div className="card">
                  <div className="sectionTitle">Presupuesto y pago</div>
                  <div className="subtitle">
                    {days} día{days === 1 ? '' : 's'} · USD 0.3/participante/día + USD 5/cancha/día
                  </div>
                  <div className="figure">
                    USD {budgetUsd.toLocaleString('es-AR')}
                    {arsRate && (
                      <span
                        style={{ fontFamily: 'var(--k-font)', fontSize: 15, fontWeight: 400, color: 'var(--k-dim)' }}
                      >
                        {' '}
                        ≈ ARS {Math.round(budgetUsd * arsRate.venta).toLocaleString('es-AR')} (oficial hoy)
                      </span>
                    )}
                  </div>
                  <div className="memberRow" style={{ borderBottom: 'none', paddingTop: 4 }}>
                    <span>Estado</span>
                    <span className="badge" style={event.paid ? {} : { color: 'var(--k-boya-ink)' }}>
                      {event.paid ? 'Pagado' : 'Pendiente de pago'}
                    </span>
                  </div>
                  {!event.paid && isEventAdmin && (
                    <a
                      className="button"
                      style={{ textAlign: 'center', textDecoration: 'none', display: 'block' }}
                      href={`${process.env.NEXT_PUBLIC_COACH_DATA_WEB_URL ?? 'https://app.kalai.com.ar'}/evento-pago/${event.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Pagar ahora
                    </a>
                  )}
                  {overageCount > 0 && (
                    <div className="notice">
                      Tenés {entrantsCount} participantes cargados, {overageCount} más de los{' '}
                      {event.expected_participants} pagados. Diferencia estimada: USD{' '}
                      {overageUsd.toLocaleString('es-AR')}.
                    </div>
                  )}
                </div>
              )}

              {isFounder && (
                <div className="card">
                  <div className="sectionTitle">Zona de peligro</div>
                  {finished ? (
                    <>
                      <div className="subtitle">Este evento ya finalizó. Se puede borrar en forma definitiva.</div>
                      {lifecycleError && <div className="error">{lifecycleError}</div>}
                      <button className="button buttonSecondary" onClick={handleDeleteEvent} disabled={lifecycleSaving}>
                        {lifecycleSaving ? 'Borrando…' : 'Borrar definitivamente'}
                      </button>
                    </>
                  ) : event.paid ? (
                    <>
                      <div className="subtitle">
                        Este evento ya está pago y no se puede borrar mientras esté vigente. Lo podés sacar de tu
                        listado (sigue existiendo normal para el resto de los miembros) y se borra solo cuando finalice.
                      </div>
                      {lifecycleError && <div className="error">{lifecycleError}</div>}
                      <button className="button buttonSecondary" onClick={handleHideEvent} disabled={lifecycleSaving}>
                        {lifecycleSaving ? 'Ocultando…' : 'Ocultar de mi listado'}
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="subtitle">
                        Este evento todavía no está pago: se puede borrar en cualquier momento.
                      </div>
                      {lifecycleError && <div className="error">{lifecycleError}</div>}
                      <button className="button buttonSecondary" onClick={handleDeleteEvent} disabled={lifecycleSaving}>
                        {lifecycleSaving ? 'Borrando…' : 'Borrar evento'}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
