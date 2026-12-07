import type { Metadata } from 'next'
import { LegalPage } from '@/components/LegalPage'

export const metadata: Metadata = {
  title: 'Soporte — Kalai Analytics',
  description: 'Ayuda y contacto para Coach Data, Regatta RC y Kalai Analytics.',
}

export default function SoportePage() {
  return (
    <LegalPage title="Soporte" updatedAt="7 de diciembre de 2026">
      <h2>Contacto</h2>
      <p>
        ¿Encontraste un error, tenés una idea o una duda sobre Coach Data, Regatta RC o este sitio? Escribinos a{' '}
        <a href="mailto:info@kalai.com.ar">info@kalai.com.ar</a> y te respondemos lo antes posible.
      </p>
      <p>Si nos contás un problema, ayuda mucho que incluyas qué teléfono usás y qué estabas haciendo cuando pasó.</p>

      <h2>Tu cuenta</h2>
      <ul>
        <li>
          Podés editar tu nombre y tu foto desde la pestaña <strong>Perfil</strong> de Coach Data.
        </li>
        <li>
          Podés eliminar tu cuenta desde Coach Data (<strong>Perfil</strong> → tocá tu nombre →{' '}
          <strong>Eliminar cuenta</strong>) o desde <a href="/eliminar-cuenta">esta página</a>. Se borran tu
          cuenta, tus sesiones y tus mediciones, y no se puede deshacer.
        </li>
      </ul>

      <h2>Privacidad</h2>
      <p>
        Qué datos guardamos y para qué está explicado en la <a href="/privacidad">política de privacidad</a>.
      </p>
    </LegalPage>
  )
}
