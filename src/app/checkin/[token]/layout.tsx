import type { Metadata } from 'next'

// El link es personal: que no lo indexen ni viaje como referencia.
export const metadata: Metadata = {
  title: 'Tu check-in · Kalai Analytics',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

export default function CheckinLayout({ children }: { children: React.ReactNode }) {
  return children
}
