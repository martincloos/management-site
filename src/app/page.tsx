'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { BrandMark, Sail } from '@/components/Brand'
import { supabase } from '@/lib/supabase'
import sesion from '@/assets/coach-data-sesion.jpg'
import medir from '@/assets/coach-data-medir.jpg'
import mapa from '@/assets/coach-data-mapa.jpg'
import analysis from '@/assets/analysis-app-mapa.jpg'
import s from './landing.module.css'

const APP_STORE_URL = 'https://apps.apple.com/app/id6844803277'
const ANALYSIS_URL = process.env.NEXT_PUBLIC_ANALISIS_APP_URL ?? 'https://analysis.kalai.com.ar'

export default function LandingPage() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => setSignedIn(!!session))
  }, [])

  const accountHref = signedIn ? '/cuenta' : '/login'

  return (
    <>
      <div className={s.hero}>
        <header className={s.header}>
          <Link href="/" className="brandMark">
            <BrandMark />
          </Link>
          <Link href={accountHref} className={s.headerLink}>
            {signedIn ? 'Mi cuenta' : 'Iniciar sesión'}
          </Link>
        </header>

        <div className={s.heroInner}>
          <div className={s.heroText}>
            <h1>Medí el viento en el agua. Entendé la regata en tierra.</h1>
            <p>
              Las apps de Kalai acompañan al entrenador de vela desde que sale en el gomón hasta la charla con los
              chicos.
            </p>
            <a href={APP_STORE_URL} className={s.heroButton}>
              Descargar Coach Data
            </a>
            <div className={s.heroNote}>Gratis en el App Store. Android, próximamente.</div>
          </div>
          <div className={s.heroArt}>
            <Sail className={s.heroSail} />
            <Image
              src={sesion}
              alt="Coach Data en una sesión de 420: viento 148 grados, 11.4 nudos, y la corriente"
              className={s.heroPhone}
              sizes="(max-width: 860px) 250px, 330px"
              preload
            />
          </div>
        </div>
      </div>

      <main>
        <section className={s.coach}>
          <div>
            <h2>Coach Data, en el gomón</h2>
            <p className={s.lead}>
              Lo que pasa en el agua se olvida. Medilo en el momento y tenelo a mano para la próxima largada.
            </p>
            <dl className={s.list}>
              <div>
                <dt>Viento</dt>
                <dd>Con la brújula, con la cámara o a mano. Ves enseguida si rola o bornea.</dd>
              </div>
              <div>
                <dt>Corriente</dt>
                <dd>Medila en distintos puntos de la cancha.</dd>
              </div>
              <div>
                <dt>Recorrido</dt>
                <dd>Boyas y laylines en el mapa, y qué lado paga en cada pierna.</dd>
              </div>
              <div>
                <dt>Largadas</dt>
                <dd>Un timer por flota, varios a la vez.</dd>
              </div>
              <div>
                <dt>En equipo</dt>
                <dd>Varios entrenadores en la misma sesión, con las mediciones de todos en vivo.</dd>
              </div>
            </dl>
          </div>
          <div className={s.phones}>
            <Image src={medir} alt="Medición de viento a mano en Coach Data" sizes="(max-width: 860px) 45vw, 260px" />
            <Image src={mapa} alt="Boyas y laylines en el mapa de Coach Data" sizes="(max-width: 860px) 45vw, 260px" />
          </div>
        </section>

        <section className={s.analysis}>
          <div className={s.analysisInner}>
            <div className={s.analysisText}>
              <h2>Analysis App, en el club</h2>
              <div>
                <p className={s.lead}>
                  La misma sesión, en el iPad o en la computadora. Elegís la regata, ves cómo cambió el viento y les
                  mostrás a los chicos qué lado pagó.
                </p>
                <a href={ANALYSIS_URL} className={s.textLink}>
                  Abrir Analysis App
                </a>
              </div>
            </div>
            <Image
              src={analysis}
              alt="Analysis App: la cancha con laylines, el lado que pagó y la línea de tiempo del viento"
              className={s.analysisShot}
              sizes="(max-width: 860px) 92vw, 720px"
            />
          </div>
        </section>

        <section className={s.others}>
          <div className={s.other}>
            <h2>Clubes y eventos</h2>
            <p>
              Entrenadores, inscriptos, acreditación y check-in de los barcos, desde un mismo panel y con un responsable
              para cada cosa.
            </p>
            <Link href={accountHref} className={s.textLink}>
              {signedIn ? 'Ir a mi cuenta' : 'Crear una cuenta'}
            </Link>
          </div>
          <div className={s.other}>
            <h2>Regatta RC</h2>
            <p>
              La app para oficiales de regata: calculá el recorrido, guiá el fondeo de cada boya y llevá la secuencia de
              largada.
            </p>
            <a href="mailto:info@kalai.com.ar" className={s.textLink}>
              Escribinos
            </a>
          </div>
        </section>
      </main>

      <footer className={s.footer}>
        <div className={s.footerInner}>
          <span>© {new Date().getFullYear()} Kalai Analytics</span>
          <nav className={s.footerLinks}>
            <Link href="/soporte">Soporte</Link>
            <Link href="/terminos">Términos y condiciones</Link>
            <Link href="/privacidad">Política de privacidad</Link>
            <Link href="/eliminar-cuenta">Eliminar mi cuenta</Link>
            <a href="mailto:info@kalai.com.ar">info@kalai.com.ar</a>
          </nav>
        </div>
      </footer>
    </>
  )
}
