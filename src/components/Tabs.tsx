'use client'

import { useCallback, useEffect, useState } from 'react'

export interface TabDef {
  id: string
  label: string
  /** Sección que todavía no existe: se ve, pero apagada. */
  soon?: boolean
}

/**
 * Pestaña activa guardada en el `#` de la URL, así un link o recargar la
 * página vuelve a la misma pestaña.
 */
export function useHashTab(ids: string[], fallback: string) {
  const [tab, setTab] = useState(fallback)
  const key = ids.join(',')

  useEffect(() => {
    const read = () => {
      const h = window.location.hash.replace('#', '')
      setTab(key.split(',').includes(h) ? h : fallback)
    }
    read()
    window.addEventListener('hashchange', read)
    return () => window.removeEventListener('hashchange', read)
  }, [key, fallback])

  const select = useCallback((id: string) => {
    setTab(id)
    history.replaceState(null, '', `#${id}`)
  }, [])

  return [tab, select] as const
}

/** Pestañas con subrayado (DESIGN.md): en celular se deslizan de costado. */
export function Tabs({ tabs, active, onChange }: { tabs: TabDef[]; active: string; onChange: (id: string) => void }) {
  return (
    <nav className="tabs" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={active === t.id}
          className={`tab${active === t.id ? ' tabActive' : ''}${t.soon ? ' tabSoon' : ''}`}
          onClick={() => onChange(t.id)}
        >
          {t.label}
        </button>
      ))}
    </nav>
  )
}

/** Sección que todavía no está construida: qué va a tener. */
export function Soon({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="soonPanel">
      <div className="rowBetween">
        <div className="sectionTitle">{title}</div>
        <span className="badge">Próximamente</span>
      </div>
      <ul className="soonList">
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  )
}
