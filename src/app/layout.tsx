import type { Metadata, Viewport } from 'next'
import { Barlow, Barlow_Condensed } from 'next/font/google'
import { SiteHeader } from '@/components/SiteHeader'
import './globals.css'

export const metadata: Metadata = {
  title: 'Kalai Analytics',
  description: 'Apps de vela para entrenadores, clubes y eventos: Coach Data, Analysis App y Regatta RC.',
}

export const viewport: Viewport = { themeColor: '#17508a' }

// Tipografía Kalai (DESIGN.md): Barlow para texto, Barlow Condensed para números.
const barlow = Barlow({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-barlow' })
const barlowCondensed = Barlow_Condensed({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-barlow-condensed' })

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${barlow.variable} ${barlowCondensed.variable}`}>
      <body>
        <SiteHeader />
        {children}
      </body>
    </html>
  )
}
