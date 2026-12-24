'use client'

import { useEffect, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { supabase, kalai } from '@/lib/supabase'
import { regatta, ensureRegattaSession } from '@/lib/regatta'
import { isEventFinished } from '@/lib/budget'
import { formatDateRange, daysFromToday } from '@/lib/dates'
import { ROLE_LABELS, EVENT_ROLE_LABELS } from '@/lib/roles'
import { PRICES, PRODUCT_LABELS, type BillingCycle, type ProductId } from '@/lib/plans'
import TeamList from '@/components/team/TeamList'
import { EntityLogo } from '@/components/EntityLogo'

interface Membership {
  role: string
  organization_id: string
  organizations: { id: string; name: string; type: string; logo_url: string | null }
}

interface PendingInvitation {
  id: string
  token: string
  role: string
  event_id: string | null
  organizations: { name: string } | null
  events: { name: string } | null
}

interface EventSummary {
  id: string
  name: string
  start_date: string | null
  end_date: string | null
  created_by: string | null
  hidden_by_founder: boolean
  logo_url: string | null
  organization_id: string
  organizations: { name: string } | null
}

interface MyEvent extends EventSummary {
  roleLabel: string
}

interface SubscriptionRow {
  plan_type: string
  status: string
  expires_at: string | null
  trial_ends_at: string | null
}

// Misma lógica que apps/mobile/src/context/SubscriptionContext.tsx de
// Coach Data — no hay paquete compartido entre repos, se copia el
// cálculo (pequeño y estable) en vez de importar entre proyectos.
function isCurrentlyPro(row: SubscriptionRow | null): boolean {
  if (!row) return false
  const now = Date.now()
  if (row.status === 'active') return row.expires_at == null || new Date(row.expires_at).getTime() > now
  if (row.status === 'trialing') return row.trial_ends_at != null && new Date(row.trial_ends_at).getTime() > now
  return false
}

interface RegattaSubscriptionRow {
  status: string
  current_period_end: string | null
}

// `subscriptions` de Regatta RC tiene columnas distintas a las de Coach
// Data (`plan`/`current_period_end`, sin `trial_ends_at` — ver migración
// 002 de regatta-cr) y solo un estado "activo" posible, sin trial.
function isRegattaRcActive(row: RegattaSubscriptionRow | null): boolean {
  if (!row) return false
  return (
    row.status === 'active' &&
    (row.current_period_end == null || new Date(row.current_period_end).getTime() > Date.now())
  )
}

const ORG_TYPES: Record<string, string> = {
  club: 'Club',
  federacion: 'Federación',
  asociacion: 'Asociación',
  empresa: 'Empresa',
  equipo: 'Equipo de entrenamiento',
  otro: 'Otro',
}

const EVENT_SELECT =
  'id, name, start_date, end_date, created_by, hidden_by_founder, logo_url, organization_id, organizations(name)'

function extractInviteToken(input: string): string | null {
  const match = input.trim().match(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/)
  return match ? match[0] : null
}

function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' })
}

type GateState = 'loading' | 'signedOut' | 'ready'

/**
 * Inicio de cada persona: sus organizaciones y eventos primero (es a lo que
 * se viene), y al costado su cuenta, sus apps y suscripciones. Los eventos
 * no se crean acá: se crean desde una organización (KALAI-ANALYTICS.md).
 */
export default function HomePage() {
  const router = useRouter()
  const [state, setState] = useState<GateState>('loading')
  const [userId, setUserId] = useState<string | null>(null)
  const [userEmail, setUserEmail] = useState<string | null>(null)
  const [userName, setUserName] = useState<string | null>(null)

  const [subscription, setSubscription] = useState<SubscriptionRow | null>(null)
  const [regattaSubscription, setRegattaSubscription] = useState<RegattaSubscriptionRow | null>(null)
  const [regattaRcUnavailable, setRegattaRcUnavailable] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState<ProductId | null>(null)
  const [selectedCycle, setSelectedCycle] = useState<BillingCycle>('annual')
  const [checkoutLoading, setCheckoutLoading] = useState(false)
  const [checkoutError, setCheckoutError] = useState<string | null>(null)
  const [checkoutSuccessBanner, setCheckoutSuccessBanner] = useState(false)

  const [memberships, setMemberships] = useState<Membership[]>([])
  const [invitations, setInvitations] = useState<PendingInvitation[]>([])
  const [myEvents, setMyEvents] = useState<MyEvent[]>([])
  const [showPast, setShowPast] = useState(false)

  const [orgName, setOrgName] = useState('')
  const [orgType, setOrgType] = useState('club')
  const [creatingOrg, setCreatingOrg] = useState(false)
  const [showCreateOrg, setShowCreateOrg] = useState(false)
  const [orgError, setOrgError] = useState<string | null>(null)
  const [joinCode, setJoinCode] = useState('')
  const [joinError, setJoinError] = useState<string | null>(null)

  const loadPersonalData = useCallback(async (userId: string, email: string) => {
    const { data: subscriptionRow } = await supabase
      .from('subscriptions')
      .select('plan_type, status, expires_at, trial_ends_at')
      .eq('user_id', userId)
      .maybeSingle()
    setSubscription(subscriptionRow)

    // Proyecto Supabase separado (ver `src/lib/regatta.ts`) — si Regatta
    // RC está caído o el puente de identidad falla, no tiene que tirar
    // abajo el resto del inicio, solo mostrar el estado como "no disponible".
    try {
      await ensureRegattaSession()
      const { data: regattaSubRow } = await regatta
        .from('subscriptions')
        .select('status, current_period_end')
        .eq('user_id', userId)
        .maybeSingle()
      setRegattaSubscription(regattaSubRow)
      setRegattaRcUnavailable(false)
    } catch (err) {
      console.error('No se pudo cargar la suscripción de Regatta RC', err)
      setRegattaRcUnavailable(true)
    }

    const { data: membershipRows } = await kalai
      .from('organization_members')
      .select('role, organization_id, organizations(id, name, type, logo_url)')
      .eq('user_id', userId)
    const orgs = (membershipRows ?? []) as unknown as Membership[]
    setMemberships(orgs)

    const { data: inviteRows } = await kalai
      .from('invitations')
      .select('id, token, role, event_id, organizations(name), events(name)')
      .eq('email', email.toLowerCase())
      .eq('status', 'pending')
    setInvitations((inviteRows ?? []) as unknown as PendingInvitation[])

    // Eventos: los de mis organizaciones, los que creé y los que me
    // invitaron. Cada uno con el rol con el que lo veo.
    const orgIds = orgs.map((m) => m.organization_id)
    const [{ data: orgEvents }, { data: createdEvents }, { data: memberEvents }] = await Promise.all([
      orgIds.length
        ? kalai.from('events').select(EVENT_SELECT).in('organization_id', orgIds)
        : Promise.resolve({ data: [] }),
      kalai.from('events').select(EVENT_SELECT).eq('created_by', userId),
      kalai.from('event_memberships').select(`role, events(${EVENT_SELECT})`).eq('user_id', userId),
    ])
    const roleByOrg = new Map(orgs.map((m) => [m.organization_id, m.role]))
    const byId = new Map<string, MyEvent>()
    for (const ev of (orgEvents ?? []) as unknown as EventSummary[]) {
      byId.set(ev.id, { ...ev, roleLabel: ROLE_LABELS[roleByOrg.get(ev.organization_id) ?? ''] ?? 'Organización' })
    }
    for (const ev of (createdEvents ?? []) as unknown as EventSummary[]) {
      if (!byId.has(ev.id)) byId.set(ev.id, { ...ev, roleLabel: 'Admin' })
    }
    for (const row of (memberEvents ?? []) as unknown as { role: string; events: EventSummary | null }[]) {
      if (row.events) byId.set(row.events.id, { ...row.events, roleLabel: EVENT_ROLE_LABELS[row.role] ?? row.role })
    }
    setMyEvents(
      Array.from(byId.values()).sort((a, b) => (a.start_date ?? '9999').localeCompare(b.start_date ?? '9999')),
    )
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) {
        router.replace('/login')
        setState('signedOut')
        return
      }
      const email = session.user.email ?? ''
      setUserId(session.user.id)
      setUserEmail(email)

      const { data: profile } = await supabase.from('profiles').select('name').eq('id', session.user.id).maybeSingle()
      setUserName(profile?.name ?? null)

      await loadPersonalData(session.user.id, email)
      setState('ready')

      // Mercado Pago vuelve acá después del pago (`back_url` de ambos
      // checkouts) — el webhook puede tardar unos segundos en llegar, así
      // que se muestra un aviso y se reintenta la carga una vez más en
      // vez de asumir que ya está confirmado.
      if (typeof window !== 'undefined' && window.location.search.includes('checkout=success')) {
        setCheckoutSuccessBanner(true)
        setTimeout(() => loadPersonalData(session.user.id, email), 4000)
      }
    })
  }, [router, loadPersonalData])

  async function handleCheckout(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedProduct) return
    setCheckoutError(null)
    setCheckoutLoading(true)

    const { data: sessionData } = await supabase.auth.getSession()
    const token = sessionData.session?.access_token
    if (!token) {
      setCheckoutLoading(false)
      setCheckoutError('Tu sesión expiró. Recargá la página e intentá de nuevo.')
      return
    }

    const endpoint = selectedProduct === 'coachdata' ? '/api/checkout/coachdata' : '/api/checkout/regattarc'
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ cycle: selectedCycle }),
      })
      const result = await response.json()
      if (!response.ok || !result.url) {
        setCheckoutError(result.error ?? 'No pudimos iniciar el pago. Probá de nuevo en unos minutos.')
        setCheckoutLoading(false)
        return
      }
      window.location.href = result.url
    } catch {
      setCheckoutError('No pudimos conectar con el checkout. Revisá tu conexión e intentá de nuevo.')
      setCheckoutLoading(false)
    }
  }

  async function handleCreateOrg(e: React.FormEvent) {
    e.preventDefault()
    setOrgError(null)
    setCreatingOrg(true)
    const { data, error } = await kalai.rpc('create_organization', { p_name: orgName, p_type: orgType })
    setCreatingOrg(false)
    if (error) {
      setOrgError(error.message)
      return
    }
    if (data?.id) {
      router.push(`/organizaciones/${data.id}`)
    }
  }

  function handleJoinByCode(e: React.FormEvent) {
    e.preventDefault()
    setJoinError(null)
    const token = extractInviteToken(joinCode)
    if (!token) {
      setJoinError('No pudimos reconocer ese código o link de invitación.')
      return
    }
    router.push(`/invite/${token}`)
  }

  async function handleSignOut() {
    await supabase.auth.signOut()
    router.replace('/login')
  }

  if (state === 'loading' || state === 'signedOut') {
    return (
      <div className="dash">
        <div className="subtitle" style={{ paddingTop: 40 }}>
          Cargando…
        </div>
      </div>
    )
  }

  const pro = isCurrentlyPro(subscription)
  const trialing = pro && subscription?.status === 'trialing'
  const regattaRcPro = isRegattaRcActive(regattaSubscription)
  const rawFirst = (userName ?? '').trim().split(/\s+/)[0] ?? ''
  const firstName = rawFirst ? rawFirst[0].toUpperCase() + rawFirst.slice(1) : ''

  const visibleEvents = myEvents.filter((ev) => !(ev.created_by === userId && ev.hidden_by_founder))
  const upcoming = visibleEvents.filter((ev) => !isEventFinished(ev.start_date, ev.end_date))
  const past = visibleEvents.filter((ev) => isEventFinished(ev.start_date, ev.end_date)).reverse()

  function eventRow(ev: MyEvent) {
    const range = formatDateRange(ev.start_date, ev.end_date)
    const inDays = daysFromToday(ev.start_date)
    const when = isEventFinished(ev.start_date, ev.end_date)
      ? 'Terminado'
      : inDays == null
        ? 'Sin fecha'
        : inDays > 1
          ? `Faltan ${inDays} días`
          : inDays === 1
            ? 'Mañana'
            : inDays === 0
              ? 'Hoy'
              : 'En curso'
    return (
      <Link key={ev.id} href={`/eventos/${ev.id}`} className="eventRow">
        <EntityLogo kind="event" id={ev.id} name={ev.name} url={ev.logo_url} size="s" />
        <div style={{ minWidth: 0 }}>
          <div className="eventName">{ev.name}</div>
          <div className="eventSub">
            {ev.organizations?.name ?? 'Organización'} · {ev.roleLabel}
          </div>
        </div>
        <div className="eventWhenBlock">
          <div className="eventWhen">{range ?? '—'}</div>
          <div className="eventWhenSub">{when}</div>
        </div>
      </Link>
    )
  }

  const apps: {
    id: string
    name: string
    status: string
    detail: string
    product?: ProductId
    canUpgrade: boolean
    href?: string
  }[] = [
    {
      id: 'coachdata',
      name: 'Coach Data',
      status: pro ? (trialing ? 'Pro · prueba' : 'Pro') : 'Gratis',
      detail:
        trialing && subscription?.trial_ends_at
          ? `Prueba de Pro hasta el ${shortDate(subscription.trial_ends_at)}`
          : pro && subscription?.expires_at
            ? `Pro hasta el ${shortDate(subscription.expires_at)}`
            : 'La app de entrenadores, en el celular',
      product: 'coachdata',
      canUpgrade: !pro || trialing,
    },
    {
      id: 'analysis',
      name: 'Analysis App',
      status: 'Abrir',
      detail: 'Mapa y tira de viento de tus sesiones',
      canUpgrade: false,
      href: process.env.NEXT_PUBLIC_ANALISIS_APP_URL ?? 'https://analysis.kalai.com.ar',
    },
    {
      id: 'regattarc',
      name: 'Regatta RC',
      status: regattaRcPro ? 'Pro' : regattaRcUnavailable ? 'Sin conexión' : 'Gratis',
      detail: regattaRcUnavailable ? 'No pudimos ver tu plan ahora' : 'Para el comité de regata',
      product: 'regattarc',
      canUpgrade: !regattaRcPro && !regattaRcUnavailable,
    },
  ]

  const price = selectedProduct ? PRICES[selectedProduct][selectedCycle] : null
  const annualSaving = selectedProduct
    ? Math.round((1 - PRICES[selectedProduct].annual.ars / (PRICES[selectedProduct].monthly.ars * 12)) * 100)
    : 0

  return (
    <div className="dash">
      <header className="hero">
        <div className="logo logo-l avatar">
          <span className="logoInitials">
            {(userName || userEmail || '?')
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((w) => w[0])
              .join('')
              .toUpperCase()}
          </span>
        </div>
        <div className="heroText" style={{ flex: 1 }}>
          <h1 className="heroTitle">{firstName ? `Hola, ${firstName}` : 'Tu cuenta'}</h1>
          <div className="heroMeta">
            <span>{userEmail}</span>
            <Link className="link" href="/perfil">
              Editar perfil
            </Link>
            <button className="link" onClick={handleSignOut}>
              Cerrar sesión
            </button>
          </div>
        </div>
      </header>

      {(invitations.length > 0 || checkoutSuccessBanner) && (
        <div className="notice" style={{ borderLeftColor: 'var(--k-tint)', marginBottom: 32 }}>
          {checkoutSuccessBanner && (
            <div className="success" style={{ marginBottom: invitations.length ? 12 : 0 }}>
              ¡Gracias! Estamos confirmando tu pago con Mercado Pago. Puede tardar unos segundos en reflejarse acá.
            </div>
          )}
          {invitations.length > 0 && (
            <>
              <div className="subsectionTitle">
                {invitations.length === 1 ? 'Tenés una invitación' : `Tenés ${invitations.length} invitaciones`}
              </div>
              {invitations.map((inv) => (
                <Link key={inv.id} href={`/invite/${inv.token}`} className="memberRow">
                  <span>
                    {inv.event_id ? (inv.events?.name ?? 'Evento') : (inv.organizations?.name ?? 'Organización')}
                    <span className="subtitle">
                      {' · '}
                      {inv.event_id ? (EVENT_ROLE_LABELS[inv.role] ?? inv.role) : (ROLE_LABELS[inv.role] ?? inv.role)}
                    </span>
                  </span>
                  <span className="link">Ver invitación</span>
                </Link>
              ))}
            </>
          )}
        </div>
      )}

      <div className="split">
        <div className="panelStack">
          <TeamList />

          <section>
            <div className="listTitle">
              <div className="sectionTitle">Tus organizaciones</div>
              {!showCreateOrg && (
                <button className="button" onClick={() => setShowCreateOrg(true)}>
                  Crear organización
                </button>
              )}
            </div>

            {showCreateOrg && (
              <form
                onSubmit={handleCreateOrg}
                className="formNarrow"
                style={{ display: 'flex', flexDirection: 'column', gap: 16, margin: '8px 0 32px' }}
              >
                <div className="subtitle">
                  Club, federación, empresa o tu equipo de entrenamiento. Desde ahí creás eventos y, más adelante,
                  escuelas.
                </div>
                <div className="fieldRow">
                  <div>
                    <div className="label">Nombre</div>
                    <input className="input" value={orgName} onChange={(e) => setOrgName(e.target.value)} required />
                  </div>
                  <div>
                    <div className="label">Tipo</div>
                    <select className="select" value={orgType} onChange={(e) => setOrgType(e.target.value)}>
                      {Object.entries(ORG_TYPES).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {orgError && <div className="error">{orgError}</div>}
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <button className="button" type="submit" disabled={creatingOrg}>
                    {creatingOrg ? 'Creando…' : 'Crear organización'}
                  </button>
                  <button className="button buttonSecondary" type="button" onClick={() => setShowCreateOrg(false)}>
                    Cancelar
                  </button>
                </div>
              </form>
            )}

            {memberships.length > 0 ? (
              <div className="eventList">
                {memberships.map((m) => (
                  <Link key={m.organization_id} href={`/organizaciones/${m.organization_id}`} className="eventRow">
                    <EntityLogo
                      kind="org"
                      id={m.organization_id}
                      name={m.organizations.name}
                      url={m.organizations.logo_url}
                      size="s"
                    />
                    <div style={{ minWidth: 0 }}>
                      <div className="eventName">{m.organizations.name}</div>
                      <div className="eventSub">{ORG_TYPES[m.organizations.type] ?? m.organizations.type}</div>
                    </div>
                    <div className="eventWhenBlock">
                      <span className="badge">{ROLE_LABELS[m.role] ?? m.role}</span>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              !showCreateOrg && (
                <div className="subtitle">
                  Todavía no formás parte de ninguna organización. Creá la tuya o pedile a tu club que te invite.
                </div>
              )
            )}
          </section>

          <section>
            <div className="listTitle">
              <div className="sectionTitle">Tus eventos</div>
            </div>
            {upcoming.length > 0 ? (
              <div className="eventList">{upcoming.map(eventRow)}</div>
            ) : (
              <div className="subtitle">
                No tenés eventos próximos. Los eventos se crean desde una organización
                {memberships.some((m) => m.role === 'admin') ? ': entrá a la tuya y tocá Crear evento.' : '.'}
              </div>
            )}
            {past.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <button className="link" onClick={() => setShowPast((v) => !v)}>
                  {showPast ? 'Ocultar eventos terminados' : `Ver eventos terminados (${past.length})`}
                </button>
                {showPast && <div className="eventList">{past.map(eventRow)}</div>}
              </div>
            )}
          </section>
        </div>

        <aside className="panelStack">
          <section className="card">
            <div className="sectionTitle">Tus apps</div>
            <div>
              {apps.map((app) => (
                <div key={app.id} className="appRow">
                  <div style={{ minWidth: 0 }}>
                    <div className="appName">{app.name}</div>
                    <div className="eventSub">{app.detail}</div>
                  </div>
                  {app.href ? (
                    <a className="link" href={app.href} target="_blank" rel="noopener noreferrer">
                      Abrir
                    </a>
                  ) : (
                    <div className="appSide">
                      <span className="badge">{app.status}</span>
                      {app.canUpgrade && app.product && selectedProduct !== app.product && (
                        <button
                          className="link"
                          onClick={() => {
                            setSelectedProduct(app.product!)
                            setSelectedCycle('annual')
                            setCheckoutError(null)
                          }}
                        >
                          Pasar a Pro
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {selectedProduct && price && (
              <form onSubmit={handleCheckout} className="checkoutBox">
                <div className="rowBetween">
                  <div className="subsectionTitle">{PRODUCT_LABELS[selectedProduct]} Pro</div>
                  <button type="button" className="link" onClick={() => setSelectedProduct(null)}>
                    Cancelar
                  </button>
                </div>
                <div className="segmented" role="radiogroup">
                  {(['annual', 'monthly'] as BillingCycle[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={selectedCycle === c}
                      className={selectedCycle === c ? 'segActive' : ''}
                      onClick={() => setSelectedCycle(c)}
                    >
                      {c === 'annual' ? 'Anual' : 'Mensual'}
                    </button>
                  ))}
                </div>
                <div>
                  <div className="figure">
                    ARS {price.ars.toLocaleString('es-AR')}
                    <span className="figureUnit">{selectedCycle === 'annual' ? ' /año' : ' /mes'}</span>
                  </div>
                  <div className="subtitle">
                    ≈ USD {price.usd}
                    {selectedCycle === 'annual' ? ' por año' : ' por mes'}
                    {selectedCycle === 'annual' && annualSaving > 0 && ` · ${annualSaving}% menos que pagar mes a mes`}
                  </div>
                </div>
                {checkoutError && <div className="error">{checkoutError}</div>}
                <button className="button" type="submit" disabled={checkoutLoading}>
                  {checkoutLoading ? 'Redirigiendo…' : 'Pagar con Mercado Pago'}
                </button>
              </form>
            )}
          </section>

          <section className="card">
            <div className="sectionTitle">¿Te pasaron un link de invitación?</div>
            <form onSubmit={handleJoinByCode} style={{ display: 'flex', gap: 8 }}>
              <input
                className="input"
                placeholder="Pegá el link o el código"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
              />
              <button className="button buttonSecondary" type="submit">
                Unirme
              </button>
            </form>
            {joinError && <div className="error">{joinError}</div>}
          </section>
        </aside>
      </div>
    </div>
  )
}
