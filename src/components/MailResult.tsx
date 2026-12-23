'use client'

import { useState } from 'react'
import type { MailOutcome } from '@/lib/sendMail.client'

/** Confirma el envío; si no salió, deja el link a mano para mandarlo. */
export default function MailResult({ result }: { result: MailOutcome }) {
  const [copied, setCopied] = useState(false)
  if (result.sent) return <div className="success">Mail enviado a {result.email}.</div>
  const mailto = `mailto:${encodeURIComponent(result.email)}?subject=${encodeURIComponent(result.subject)}&body=${encodeURIComponent(result.text)}`
  return (
    <div className="notice">
      <div className="cellStrong">
        {result.error ?? 'El envío automático todavía no está configurado.'} Mandale este link a {result.email}:
      </div>
      <div className="code">{result.link}</div>
      <div className="editorActions">
        <button
          className="button buttonSecondary"
          type="button"
          onClick={() => navigator.clipboard.writeText(result.link).then(() => setCopied(true))}
        >
          {copied ? 'Copiado' : 'Copiar link'}
        </button>
        <a className="link" href={mailto}>
          Abrir en mi correo
        </a>
      </div>
    </div>
  )
}
