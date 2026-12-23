const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function parts(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return { y, m, d }
}

/**
 * Rango de fechas de un evento, corto y en castellano:
 * "15–17 sep 2026", "30 sep – 2 oct 2026", "28 dic 2026 – 3 ene 2027".
 * Las fechas vienen como 'YYYY-MM-DD' (columna date): se arman a mano para
 * no pasar por zonas horarias.
 */
export function formatDateRange(start: string | null, end: string | null): string | null {
  if (!start && !end) return null
  const a = parts((start ?? end)!)
  const b = parts((end ?? start)!)
  if (a.y === b.y && a.m === b.m && a.d === b.d) return `${a.d} ${MONTHS[a.m - 1]} ${a.y}`
  if (a.y === b.y && a.m === b.m) return `${a.d}–${b.d} ${MONTHS[a.m - 1]} ${a.y}`
  if (a.y === b.y) return `${a.d} ${MONTHS[a.m - 1]} – ${b.d} ${MONTHS[b.m - 1]} ${a.y}`
  return `${a.d} ${MONTHS[a.m - 1]} ${a.y} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`
}

/** Días que faltan hasta una fecha 'YYYY-MM-DD' (negativo si ya pasó). */
export function daysFromToday(iso: string | null): number | null {
  if (!iso) return null
  const { y, m, d } = parts(iso)
  const target = Date.UTC(y, m - 1, d)
  const now = new Date()
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((target - today) / 86_400_000)
}
