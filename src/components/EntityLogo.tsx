'use client'

import { useRef, useState } from 'react'
import { supabase, kalai } from '@/lib/supabase'

const MAX_BYTES = 2 * 1024 * 1024
const ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml'

function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean)
  return (words.length >= 2 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase()
}

interface Props {
  kind: 'org' | 'event'
  id: string
  name: string
  url: string | null
  size?: 'l' | 's'
  canEdit?: boolean
  onChange?: (url: string) => void
}

/**
 * Logo de una organización o de un evento, como una foto de perfil. Sin
 * logo muestra las iniciales. Quien puede editar lo cambia tocándolo: la
 * imagen va al bucket público `kalai-logos` (migración 057 de Coach Data)
 * y la URL queda en `logo_url`.
 */
export function EntityLogo({ kind, id, name, url, size = 'l', canEdit = false, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function upload(file: File) {
    setError(null)
    if (file.size > MAX_BYTES) {
      setError('La imagen pesa más de 2 MB. Probá con una más chica.')
      return
    }
    setBusy(true)
    const ext = (file.name.split('.').pop() || 'png').toLowerCase()
    const path = `${kind}/${id}/logo-${Date.now()}.${ext}`
    const { error: upErr } = await supabase.storage.from('kalai-logos').upload(path, file, {
      contentType: file.type,
      cacheControl: '31536000',
    })
    if (upErr) {
      setBusy(false)
      setError('No se pudo subir la imagen. Probá de nuevo.')
      return
    }
    const publicUrl = supabase.storage.from('kalai-logos').getPublicUrl(path).data.publicUrl
    const { error: dbErr } = await kalai
      .from(kind === 'org' ? 'organizations' : 'events')
      .update({ logo_url: publicUrl })
      .eq('id', id)
    setBusy(false)
    if (dbErr) {
      setError('La imagen se subió pero no se pudo guardar. Probá de nuevo.')
      return
    }
    onChange?.(publicUrl)
  }

  const content = url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt={`Logo de ${name}`} />
  ) : (
    <span className="logoInitials">{initials(name)}</span>
  )

  if (!canEdit) {
    return <div className={`logo logo-${size}`}>{content}</div>
  }

  return (
    <div className="logoWrap">
      <button
        type="button"
        className={`logo logo-${size} logoEditable`}
        onClick={() => input.current?.click()}
        disabled={busy}
        aria-label={url ? 'Cambiar logo' : 'Agregar logo'}
      >
        {content}
        <span className="logoHint">{busy ? 'Subiendo…' : url ? 'Cambiar' : 'Agregar logo'}</span>
      </button>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) upload(file)
        }}
      />
      {error && <div className="error logoError">{error}</div>}
    </div>
  )
}
