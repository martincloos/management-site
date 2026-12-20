import type { PropsWithChildren } from 'react'

interface LegalPageProps {
  title: string
  updatedAt: string
}

export function LegalPage({ title, updatedAt, children }: PropsWithChildren<LegalPageProps>) {
  return (
    <main style={{ maxWidth: 680, margin: '0 auto', padding: '40px 24px 96px' }}>
      <h1 style={{ fontSize: 34, lineHeight: 1.1, margin: '0 0 8px' }}>{title}</h1>
      <p style={{ color: 'var(--k-dim)', fontSize: 15, margin: '0 0 40px' }}>Última actualización: {updatedAt}</p>
      <div className="legal-body">{children}</div>
      <style>{`
        .legal-body h2 {
          font-size: 21px;
          line-height: 1.25;
          margin: 36px 0 12px;
          padding-top: 20px;
          border-top: 1px solid var(--k-line);
        }
        .legal-body h2:first-child { border-top: none; padding-top: 0; margin-top: 0; }
        .legal-body p, .legal-body li {
          font-size: 16px;
          line-height: 1.65;
          color: var(--k-ink);
        }
        .legal-body strong { font-weight: 600; }
        .legal-body ul { padding-left: 20px; margin: 8px 0; }
        .legal-body li { margin-bottom: 6px; }
        .legal-body a { color: var(--k-tint); }
      `}</style>
    </main>
  )
}
