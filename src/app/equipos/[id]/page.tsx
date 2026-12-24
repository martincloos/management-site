'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { supabase, kalai } from '@/lib/supabase'
import { Tabs, useHashTab } from '@/components/Tabs'
import Students from '@/components/team/Students'
import Calendar from '@/components/team/Calendar'
import Coaches from '@/components/team/Coaches'
import Plan from '@/components/team/Plan'
import Gear from '@/components/team/Gear'
import type { Team } from '@/lib/team'

const TAB_IDS = ['calendario', 'plan', 'alumnos', 'material', 'entrenadores']

export default function TeamPage() {
  const router = useRouter()
  const { id } = useParams<{ id: string }>()
  const [team, setTeam] = useState<Team | null | undefined>(undefined)
  const [userId, setUserId] = useState<string | null>(null)
  const [orgAdmin, setOrgAdmin] = useState(false)
  const [tab, setTab] = useHashTab(TAB_IDS, 'calendario')

  useEffect(() => {
    async function load() {
      const { data } = await supabase.auth.getSession()
      const user = data.session?.user
      if (!user) return router.replace(`/login?next=/equipos/${id}`)
      setUserId(user.id)
      const { data: teams } = await kalai.rpc('my_teams')
      const found = (teams as Team[] | null)?.find((t) => t.id === id) ?? null
      setTeam(found)
      if (!found) return
      const { data: membership } = await kalai
        .from('organization_members')
        .select('role')
        .eq('organization_id', found.organization_id)
        .eq('user_id', user.id)
        .maybeSingle()
      setOrgAdmin(membership?.role === 'admin')
    }
    void load()
  }, [id, router])

  if (team === undefined) return <div className="dash"><div className="subtitle">Cargando…</div></div>
  if (!team || !userId)
    return (
      <div className="dash">
        <div className="subtitle">Ese equipo no existe o no sos parte.</div>
        <Link className="link" href="/cuenta">Volver a mi cuenta</Link>
      </div>
    )

  return (
    <div className="dash">
      <div className="crumbs">
        <Link href="/cuenta">Mi cuenta</Link>
        <span>/</span>
        {orgAdmin ? <Link href={`/organizaciones/${team.organization_id}#equipos`}>{team.organization_name}</Link> : <span>{team.organization_name}</span>}
        <span>/</span>
        <span>{team.name}</span>
      </div>
      <header className="hero">
        <div className="heroText">
          {!team.is_personal && <div className="heroKicker">{team.organization_name}</div>}
          <h1 className="heroTitle">{team.name}</h1>
        </div>
      </header>
      <Tabs
        tabs={[
          { id: 'calendario', label: 'Calendario' },
          { id: 'plan', label: 'Plan' },
          { id: 'alumnos', label: 'Alumnos' },
          { id: 'material', label: 'Material' },
          { id: 'entrenadores', label: 'Entrenadores' },
        ]}
        active={tab}
        onChange={setTab}
      />
      <div className="tabPanel">
        {tab === 'calendario' && <Calendar schoolId={team.id} />}
        {tab === 'plan' && <Plan schoolId={team.id} />}
        {tab === 'alumnos' && <Students schoolId={team.id} />}
        {tab === 'material' && <Gear schoolId={team.id} />}
        {tab === 'entrenadores' && <Coaches schoolId={team.id} userId={userId} canRemove={orgAdmin} />}
      </div>
    </div>
  )
}
