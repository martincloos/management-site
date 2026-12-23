'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { BrandMark } from './Brand'

/** Encabezado de las pantallas internas. La landing tiene el suyo, sobre azul. */
export function SiteHeader() {
  if (usePathname() === '/') return null
  return (
    <header className="siteHeader">
      <div className="siteHeaderInner">
        <Link href="/cuenta" className="brandMark">
          <BrandMark />
        </Link>
      </div>
    </header>
  )
}
