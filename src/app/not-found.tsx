import Link from 'next/link'

// 404 propia en castellano (DESIGN.md): antes salía la de Next, en inglés.
export default function NotFound() {
  return (
    <div className="page pageNarrow">
      <div>
        <div className="title">Esta página no existe</div>
        <div className="subtitle" style={{ marginTop: 8 }}>
          Puede que el link esté incompleto o que la invitación ya no esté vigente.
        </div>
      </div>
      <Link href="/" className="button" style={{ textAlign: 'center', textDecoration: 'none' }}>
        Ir al inicio
      </Link>
      <Link href="/cuenta" className="link">
        Ir a mi cuenta
      </Link>
    </div>
  )
}
