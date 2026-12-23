// Parser de CSV chico y a mano — sin dependencia nueva, el formato real
// (ver "Inscriptos Optimist Timo.csv" del club) es plano, sin celdas con
// saltos de línea. Soporta comillas y detecta ',' vs ';' vs tab por el header.
function detectDelimiter(headerLine: string): string {
  const counts = [',', ';', '\t'].map((d) => [d, headerLine.split(d).length - 1] as const)
  counts.sort((a, b) => b[1] - a[1])
  return counts[0][1] > 0 ? counts[0][0] : ','
}

function parseLine(line: string, delimiter: string): string[] {
  const cells: string[] = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        cur += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === delimiter) {
      cells.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  cells.push(cur)
  return cells.map(cleanText)
}

/** Recorta y colapsa espacios internos ("CBRIO-CPNLB " → "CBRIO-CPNLB"). */
export function cleanText(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

/**
 * Lee el archivo como texto. Las planillas exportadas de Excel en Windows
 * suelen venir en Windows-1252 (Latin-1), no en UTF-8: el CSV real del club
 * es así. Se prueba UTF-8 estricto y, si no es válido, Windows-1252, para
 * que "Martín" no llegue como "Mart�n".
 */
export async function readCsvFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    return new TextDecoder('windows-1252').decode(buf)
  }
}

/**
 * Devuelve encabezados y filas, sin las columnas que vienen vacías de punta a
 * punta (Excel suele dejar ";;;;;" al final) ni las filas vacías.
 */
export function parseCsv(text: string): { headers: string[]; rows: string[][] } {
  const cleaned = text.replace(/^\uFEFF/, '')
  const lines = cleaned.split(/\r\n|\n|\r/).filter((l) => l.replace(/[;,\t\s"]/g, '').length > 0)
  if (lines.length === 0) return { headers: [], rows: [] }
  const delimiter = detectDelimiter(lines[0])
  const rawHeaders = parseLine(lines[0], delimiter)
  const rawRows = lines.slice(1).map((l) => parseLine(l, delimiter))
  const width = Math.max(rawHeaders.length, ...rawRows.map((r) => r.length))
  const keep: number[] = []
  for (let i = 0; i < width; i++) {
    if ((rawHeaders[i] ?? '') !== '' || rawRows.some((r) => (r[i] ?? '') !== '')) keep.push(i)
  }
  return {
    headers: keep.map((i) => rawHeaders[i] ?? ''),
    rows: rawRows.map((r) => keep.map((i) => r[i] ?? '')),
  }
}

export function normalizeKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function guessFieldMap(headers: string[], aliasesByField: Record<string, string[]>): Record<number, string> {
  const map: Record<number, string> = {}
  const used = new Set<string>()
  headers.forEach((h, i) => {
    const n = normalizeKey(h)
    if (!n) return
    for (const [field, aliases] of Object.entries(aliasesByField)) {
      if (used.has(field)) continue
      if (aliases.some((a) => normalizeKey(a) === n)) {
        map[i] = field
        used.add(field)
        return
      }
    }
  })
  return map
}

/**
 * Fechas de planillas: AAAA-MM-DD, D/M/AAAA, D-M-AAAA, D.M.AAAA y D/M/AA (un
 * año de dos cifras mayor al actual se toma como 19xx). Cualquier otra cosa
 * devuelve null: mejor una fecha vacía y marcada que una equivocada.
 */
export function parseFlexibleDate(raw: string): string | null {
  const s = raw.trim()
  if (!s) return null
  let y: number, m: number, d: number
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/)
  if (iso) {
    ;[y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])]
  } else if (dmy) {
    ;[d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])]
    if (dmy[3].length === 2) {
      const yy = new Date().getFullYear() % 100
      y += y > yy ? 1900 : 2000
    }
  } else {
    return null
  }
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null
  if (y < 1900 || y > new Date().getFullYear()) return null
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** "420, Optimist" / "420 y 29er" / "420/29er" → ["420", "Optimist"]. */
export function splitList(raw: string): string[] {
  return raw
    .split(/\s*(?:,|\/|;|\+|\by\b)\s*/i)
    .map(cleanText)
    .filter(Boolean)
}
