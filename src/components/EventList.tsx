'use client'

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { kalai } from '@/lib/supabase'
import { cleanText, guessFieldMap, normalizeKey, parseCsv, parseFlexibleDate, readCsvFile, splitList } from '@/lib/csv'

/**
 * Listas del evento: inscriptos (una fila por barco) y entrenadores (una fila
 * por entrenador y clase). Tabla con filtros, alta y edición de cualquier
 * campo, e importación de CSV que primero lee el archivo y muestra qué trae y
 * qué está mal. Flujo completo en KALAI-ANALYTICS.md, "Evento: listas,
 * acreditación y check-in".
 */

export type ListKind = 'entrants' | 'coaches'

interface ListField {
  key: string
  label: string
  group: string
  aliases: string[]
  type?: 'text' | 'date' | 'email' | 'tel'
  required?: boolean
  /** No es una columna de la tabla: la tripulación vive en `entrant_crew`. */
  virtual?: boolean
  /** Se ofrece la lista de valores ya cargados (club, clase). */
  suggest?: boolean
}

const ENTRANT_FIELDS: ListField[] = [
  {
    key: 'sail_number',
    label: 'Vela',
    group: 'Barco',
    aliases: ['vela', 'n vela', 'no vela', 'nro vela', 'numero de vela', 'sail', 'sail number', 'sail no'],
  },
  {
    key: 'full_name',
    label: 'Timonel',
    group: 'Barco',
    required: true,
    aliases: [
      'timonel',
      'nombre',
      'apellido y nombre',
      'nombre y apellido',
      'nombre completo',
      'navegante',
      'participante',
      'skipper',
      'helm',
    ],
  },
  {
    key: 'crew',
    label: 'Tripulante',
    group: 'Barco',
    virtual: true,
    aliases: ['tripulante', 'tripulantes', 'tripulacion', 'proel', 'crew'],
  },
  { key: 'class', label: 'Clase', group: 'Barco', suggest: true, aliases: ['clase', 'class', 'categoria'] },
  { key: 'club', label: 'Club', group: 'Barco', suggest: true, aliases: ['club', 'yacht club', 'institucion'] },
  { key: 'fleet', label: 'Flota / color', group: 'Barco', aliases: ['flotad1', 'flota d1', 'flota', 'color', 'grupo'] },
  {
    key: 'birth_date',
    label: 'Fecha de nacimiento',
    group: 'Navegante',
    type: 'date',
    aliases: ['nac', 'nacimiento', 'fecha de nacimiento', 'fecha nacimiento', 'fecha nac', 'f nac'],
  },
  { key: 'dni', label: 'DNI', group: 'Navegante', aliases: ['dni', 'documento', 'doc'] },
  { key: 'nationality', label: 'Nacionalidad', group: 'Navegante', aliases: ['pais', 'nacionalidad', 'country'] },
  {
    key: 'contact_name',
    label: 'Contacto',
    group: 'Contacto',
    aliases: ['contacto', 'responsable', 'tutor', 'padre', 'madre'],
  },
  {
    key: 'contact_phone',
    label: 'Teléfono',
    group: 'Contacto',
    type: 'tel',
    aliases: ['telefono', 'tel', 'celular', 'whatsapp', 'telefono contacto'],
  },
  {
    key: 'contact_email',
    label: 'Email',
    group: 'Contacto',
    type: 'email',
    aliases: ['email', 'mail', 'correo', 'e mail'],
  },
  {
    key: 'emergency_name',
    label: 'Contacto de emergencia',
    group: 'Emergencia',
    aliases: ['emergencia', 'contacto de emergencia', 'contacto emergencia'],
  },
  {
    key: 'emergency_phone',
    label: 'Teléfono de emergencia',
    group: 'Emergencia',
    type: 'tel',
    aliases: ['telefono emergencia', 'telefono de emergencia', 'tel emergencia'],
  },
  { key: 'medical_note', label: 'Ficha médica', group: 'Emergencia', aliases: ['ficha medica', 'medico', 'alergias'] },
  { key: 'notes', label: 'Notas', group: 'Otros', aliases: ['notas', 'observaciones', 'obs', 'comentarios'] },
]

const COACH_FIELDS: ListField[] = [
  {
    key: 'full_name',
    label: 'Nombre',
    group: 'Entrenador',
    required: true,
    aliases: ['nombre', 'apellido y nombre', 'nombre y apellido', 'nombre completo', 'entrenador', 'coach'],
  },
  { key: 'club', label: 'Club', group: 'Entrenador', suggest: true, aliases: ['club', 'institucion'] },
  {
    key: 'classes',
    label: 'Clase',
    group: 'Entrenador',
    suggest: true,
    aliases: ['clase', 'clases', 'class', 'categoria'],
  },
  { key: 'email', label: 'Email', group: 'Contacto', type: 'email', aliases: ['email', 'mail', 'correo', 'e mail'] },
  {
    key: 'phone',
    label: 'Teléfono',
    group: 'Contacto',
    type: 'tel',
    aliases: ['telefono', 'tel', 'celular', 'whatsapp'],
  },
  {
    key: 'emergency_name',
    label: 'Contacto de emergencia',
    group: 'Emergencia',
    aliases: ['emergencia', 'contacto de emergencia'],
  },
  {
    key: 'emergency_phone',
    label: 'Teléfono de emergencia',
    group: 'Emergencia',
    type: 'tel',
    aliases: ['telefono emergencia', 'telefono de emergencia'],
  },
  { key: 'medical_note', label: 'Ficha médica', group: 'Emergencia', aliases: ['ficha medica', 'medico', 'alergias'] },
  { key: 'notes', label: 'Notas', group: 'Otros', aliases: ['notas', 'observaciones', 'obs'] },
]

const CONFIG = {
  entrants: {
    table: 'event_entrants',
    fields: ENTRANT_FIELDS,
    classKey: 'class',
    noun: ['barco', 'barcos'],
    columns: ['sail_number', 'full_name', 'club', 'class', 'birth_date', 'contact_phone'],
    grid: '90px minmax(200px, 2fr) minmax(120px, 1fr) minmax(90px, 0.8fr) 110px minmax(120px, 1fr)',
    empty: 'Todavía no hay inscriptos. Subí el CSV del club o cargalos de a uno.',
  },
  coaches: {
    table: 'event_coaches',
    fields: COACH_FIELDS,
    classKey: 'classes',
    noun: ['entrenador', 'entrenadores'],
    columns: ['full_name', 'club', 'classes', 'email', 'phone', 'account'],
    grid: 'minmax(200px, 2fr) minmax(120px, 1fr) minmax(90px, 0.8fr) minmax(180px, 1.4fr) minmax(120px, 1fr) 110px',
    empty: 'Todavía no hay entrenadores. Subí una lista o cargalos de a uno.',
  },
} as const

type Row = { id: string; [key: string]: string | null }
type Rec = Record<string, string>

const IGNORE = '__ignore__'

/** "OPTICLINIC / LISOT" y "OPTICLINIC/LISOT" son el mismo club: se unifican los separadores. */
function cleanClub(v: string) {
  return cleanText(v).replace(/\s*([/-])\s*/g, '$1')
}

function problemsOf(kind: ListKind, r: Row): string[] {
  const p: string[] = []
  if (kind === 'entrants') {
    if (!r.sail_number) p.push('Sin vela')
    if (!r.class) p.push('Sin clase')
    if (!r.club) p.push('Sin club')
  } else {
    if (!r.classes) p.push('Sin clase')
    if (!r.club) p.push('Sin club')
    if (!r.email) p.push('Sin email')
  }
  return p
}

function boatKey(cls: string | null | undefined, sail: string | null | undefined) {
  return `${normalizeKey(cls ?? '')}|${normalizeKey(sail ?? '')}`
}

function nameKey(cls: string | null | undefined, name: string | null | undefined) {
  return `${normalizeKey(cls ?? '')}|${normalizeKey(name ?? '')}`
}

function coachKey(name: string | null | undefined, cls: string | null | undefined, club: string | null | undefined) {
  return `${normalizeKey(name ?? '')}|${normalizeKey(cls ?? '')}|${normalizeKey(club ?? '')}`
}

function fmtDate(iso: string | null) {
  if (!iso) return ''
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

function friendlyError(kind: ListKind, message: string, code?: string, rec?: Rec, rows?: Row[] | null) {
  if (code === '23505' && kind === 'entrants') {
    const other = rows?.find((r) => boatKey(r.class, r.sail_number) === boatKey(rec?.class, rec?.sail_number))
    return (
      `Ya hay otro barco de ${rec?.class ?? 'esa clase'} con la vela ${rec?.sail_number ?? ''}` +
      (other ? ` (${other.full_name}, ${other.club ?? 'sin club'})` : '') +
      '. Revisá el número.'
    )
  }
  return message
}

interface Props {
  kind: ListKind
  eventId: string
  userId: string
  canEdit: boolean
  locked: boolean
  onCountChange?: (count: number) => void
}

export default function EventList({ kind, eventId, userId, canEdit, locked, onCountChange }: Props) {
  const cfg = CONFIG[kind]
  const fields = cfg.fields as readonly ListField[]
  const editable = canEdit && !locked

  const [rows, setRows] = useState<Row[] | null>(null)
  const [search, setSearch] = useState('')
  const [clubFilter, setClubFilter] = useState('')
  const [classFilter, setClassFilter] = useState('')
  const [problemsOnly, setProblemsOnly] = useState(false)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<Rec>({})
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  const [importOpen, setImportOpen] = useState(false)

  const load = useCallback(async () => {
    if (kind === 'entrants') {
      const { data } = await kalai
        .from('event_entrants')
        .select('*, entrant_crew(full_name, position)')
        .eq('event_id', eventId)
        .order('created_at', { ascending: true })
      const mapped = ((data ?? []) as (Row & { entrant_crew: { full_name: string; position: number }[] | null })[]).map(
        ({ entrant_crew, ...r }) => ({
          ...r,
          crew:
            (entrant_crew ?? [])
              .filter((c) => c.position > 0)
              .sort((a, b) => a.position - b.position)
              .map((c) => c.full_name)
              .join(', ') || null,
        }),
      )
      setRows(mapped as Row[])
      onCountChange?.(mapped.length)
    } else {
      const { data } = await kalai
        .from('event_coaches')
        .select('*')
        .eq('event_id', eventId)
        .order('created_at', { ascending: true })
      setRows((data ?? []) as Row[])
      onCountChange?.((data ?? []).length)
    }
  }, [kind, eventId, onCountChange])

  useEffect(() => {
    // load() es async: los setState ocurren después del await, no en el cuerpo del efecto.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  const clubs = useMemo(() => distinct(rows, 'club'), [rows])
  const classes = useMemo(() => distinct(rows, cfg.classKey), [rows, cfg.classKey])

  const withProblems = useMemo(() => (rows ?? []).filter((r) => problemsOf(kind, r).length > 0).length, [rows, kind])

  const filtered = useMemo(() => {
    if (!rows) return []
    const q = normalizeKey(search)
    const list = rows.filter((r) => {
      if (clubFilter && normalizeKey(r.club ?? '') !== clubFilter) return false
      if (classFilter && normalizeKey(r[cfg.classKey] ?? '') !== classFilter) return false
      if (problemsOnly && withProblems > 0 && problemsOf(kind, r).length === 0) return false
      if (q && !fields.some((f) => normalizeKey(r[f.key] ?? '').includes(q))) return false
      return true
    })
    // Orden de trabajo del acreditador: clase, club, vela/nombre.
    return list.sort(
      (a, b) =>
        (a[cfg.classKey] ?? '~').localeCompare(b[cfg.classKey] ?? '~') ||
        (a.club ?? '~').localeCompare(b.club ?? '~') ||
        (kind === 'entrants'
          ? (a.sail_number ?? '~').localeCompare(b.sail_number ?? '~', undefined, { numeric: true })
          : (a.full_name ?? '').localeCompare(b.full_name ?? '')),
    )
  }, [rows, search, clubFilter, classFilter, problemsOnly, withProblems, fields, cfg.classKey, kind])

  function openEditor(row: Row | null) {
    setEditError(null)
    setImportOpen(false)
    if (!row) {
      setEditingId('new')
      setDraft({
        club: clubFilter ? (clubs.find((c) => normalizeKey(c) === clubFilter) ?? '') : '',
        [cfg.classKey]: classFilter ? (classes.find((c) => normalizeKey(c) === classFilter) ?? '') : '',
      })
      return
    }
    if (editingId === row.id) {
      setEditingId(null)
      return
    }
    const d: Rec = {}
    for (const f of fields) d[f.key] = row[f.key] ?? ''
    setDraft(d)
    setEditingId(row.id)
  }

  async function syncCrew(entrantId: string, helm: string, crewRaw: string) {
    await kalai.from('entrant_crew').delete().eq('entrant_id', entrantId)
    const names = [helm, ...splitList(crewRaw)].filter(Boolean)
    if (names.length) {
      await kalai
        .from('entrant_crew')
        .insert(names.map((full_name, position) => ({ entrant_id: entrantId, full_name, position })))
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setEditError(null)
    const rec: Rec = {}
    for (const f of fields)
      rec[f.key] = f.key === 'club' ? cleanClub(draft[f.key] ?? '') : cleanText(draft[f.key] ?? '')
    const missing = fields.find((f) => f.required && !rec[f.key])
    if (missing) return setEditError(`Falta ${missing.label.toLowerCase()}.`)
    const badDate = fields.find((f) => f.type === 'date' && rec[f.key] && !parseFlexibleDate(rec[f.key]))
    if (badDate) return setEditError(`La ${badDate.label.toLowerCase()} no es una fecha válida.`)

    const payload: Record<string, string | null> = {}
    for (const f of fields) {
      if (f.virtual) continue
      payload[f.key] = rec[f.key] ? (f.type === 'date' ? parseFlexibleDate(rec[f.key]) : rec[f.key]) : null
    }

    setSaving(true)
    let error: { message: string; code?: string } | null = null
    if (kind === 'coaches') {
      // Una clase por fila: "420, Optimist" son dos filas del mismo entrenador.
      const [first, ...more] = splitList(rec.classes || '')
      payload.classes = first ?? null
      if (editingId === 'new') {
        ;({ error } = await kalai
          .from('event_coaches')
          .insert(
            [first, ...more]
              .filter((c, i) => i === 0 || c)
              .map((c) => ({ ...payload, classes: c ?? null, event_id: eventId, created_by: userId })),
          ))
      } else {
        ;({ error } = await kalai.from('event_coaches').update(payload).eq('id', editingId!))
        if (!error && more.length) {
          ;({ error } = await kalai
            .from('event_coaches')
            .insert(more.map((c) => ({ ...payload, classes: c, event_id: eventId, created_by: userId }))))
        }
      }
    } else if (editingId === 'new') {
      const res = await kalai
        .from('event_entrants')
        .insert({ ...payload, event_id: eventId, created_by: userId })
        .select('id')
        .single()
      error = res.error
      if (!error && res.data) await syncCrew(res.data.id, rec.full_name, rec.crew)
    } else {
      ;({ error } = await kalai.from('event_entrants').update(payload).eq('id', editingId!))
      const before = rows?.find((r) => r.id === editingId)
      if (!error && (before?.full_name !== rec.full_name || (before?.crew ?? '') !== rec.crew)) {
        await syncCrew(editingId!, rec.full_name, rec.crew)
      }
    }
    setSaving(false)
    if (error) return setEditError(friendlyError(kind, error.message, error.code, rec, rows))
    setEditingId(null)
    await load()
  }

  async function handleDelete() {
    if (!editingId || editingId === 'new') return
    const r = rows?.find((x) => x.id === editingId)
    const what = kind === 'entrants' ? `el barco ${r?.sail_number ?? ''} (${r?.full_name})` : `a ${r?.full_name}`
    if (!window.confirm(`¿Sacar ${what} de la lista? No se puede deshacer.`)) return
    const { error } = await kalai.from(cfg.table).delete().eq('id', editingId)
    if (error) return setEditError(error.message)
    setEditingId(null)
    await load()
  }

  function cell(r: Row, key: string) {
    if (key === 'account')
      return r.user_id ? <span className="badge">Con cuenta</span> : <span className="cellDim">—</span>
    if (key === 'birth_date') return fmtDate(r.birth_date)
    if (key === 'full_name' && kind === 'entrants') {
      return (
        <>
          <span className="cellStrong">{r.full_name}</span>
          {r.crew && <span className="cellSub">{r.crew}</span>}
        </>
      )
    }
    if (key === 'full_name') return <span className="cellStrong">{r.full_name}</span>
    if (key === 'sail_number')
      return r.sail_number ? (
        <span className="cellNum">{r.sail_number}</span>
      ) : (
        <span className="cellWarn">Sin vela</span>
      )
    const v = r[key]
    return v ? (
      v
    ) : key === 'club' || key === cfg.classKey || (kind === 'coaches' && key === 'email') ? (
      <span className="cellWarn">Falta</span>
    ) : (
      ''
    )
  }

  const labelOf = (key: string) =>
    key === 'account' ? 'Cuenta Kalai' : (fields.find((f) => f.key === key)?.label ?? key)
  const groups = Array.from(new Set(fields.map((f) => f.group)))

  const editor = (
    <form className="rowEditor" onSubmit={handleSave}>
      {groups.map((g) => (
        <fieldset key={g} className="editorGroup">
          <legend>{g}</legend>
          <div className="editorGrid">
            {fields
              .filter((f) => f.group === g)
              .map((f) => (
                <label key={f.key} className={f.key === 'notes' || f.key === 'medical_note' ? 'editorWide' : undefined}>
                  <span className="label">
                    {kind === 'coaches' && f.key === 'classes' ? 'Clase (si son varias, separalas con coma)' : f.label}
                    {f.required ? ' *' : ''}
                  </span>
                  <input
                    className="input"
                    type={f.type === 'date' ? 'date' : f.type === 'email' ? 'email' : f.type === 'tel' ? 'tel' : 'text'}
                    value={draft[f.key] ?? ''}
                    list={f.suggest ? `${kind}-${f.key}-options` : undefined}
                    disabled={!editable}
                    onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                  />
                </label>
              ))}
          </div>
        </fieldset>
      ))}
      <datalist id={`${kind}-club-options`}>
        {clubs.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <datalist id={`${kind}-${cfg.classKey}-options`}>
        {classes.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      {editingId !== 'new' && rows?.find((r) => r.id === editingId)?.updated_at && (
        <div className="subtitle">
          Última modificación: {new Date(rows.find((r) => r.id === editingId)!.updated_at!).toLocaleString('es-AR')}
        </div>
      )}
      {editError && <div className="error">{editError}</div>}
      {editable && (
        <div className="editorActions">
          <button className="button" type="submit" disabled={saving}>
            {saving ? 'Guardando…' : editingId === 'new' ? 'Agregar' : 'Guardar cambios'}
          </button>
          <button className="button buttonSecondary" type="button" onClick={() => setEditingId(null)}>
            Cancelar
          </button>
          {editingId !== 'new' && (
            <button className="link linkDanger" type="button" onClick={handleDelete}>
              Sacar de la lista
            </button>
          )}
        </div>
      )}
    </form>
  )

  return (
    <div className="listPanel">
      <div className="listTitle">
        <div>
          <div className="sectionTitle">{kind === 'entrants' ? 'Inscriptos' : 'Entrenadores'}</div>
          {rows && (
            <div className="subtitle">
              {rows.length} {rows.length === 1 ? cfg.noun[0] : cfg.noun[1]}
              {kind === 'entrants' &&
                clubs.length > 0 &&
                ` · ${clubs.length} clubes · ${classes.length} ${classes.length === 1 ? 'clase' : 'clases'}`}
            </div>
          )}
        </div>
        {editable && (
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <button
              className="button buttonSecondary"
              onClick={() => {
                setImportOpen((v) => !v)
                setEditingId(null)
              }}
            >
              {importOpen ? 'Cerrar importación' : 'Importar CSV'}
            </button>
            <button className="button" onClick={() => openEditor(null)}>
              Agregar {cfg.noun[0]}
            </button>
          </div>
        )}
      </div>

      {locked && (
        <div className="notice">
          El evento está bloqueado hasta registrar el pago: la lista se puede ver pero no editar.
        </div>
      )}

      {importOpen && editable && (
        <ImportWizard
          kind={kind}
          eventId={eventId}
          userId={userId}
          existing={rows ?? []}
          knownClasses={classes}
          onDone={async () => {
            await load()
          }}
          onClose={() => setImportOpen(false)}
        />
      )}

      {editingId === 'new' && editor}

      {rows === null ? (
        <div className="subtitle">Cargando…</div>
      ) : rows.length === 0 ? (
        !importOpen && editingId !== 'new' && <div className="subtitle">{cfg.empty}</div>
      ) : (
        <>
          <div className="listFilters">
            <input
              className="input"
              placeholder="Buscar nombre, vela, DNI…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select className="select" value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
              <option value="">Todas las clases</option>
              {classes.map((c) => (
                <option key={c} value={normalizeKey(c)}>
                  {c}
                </option>
              ))}
            </select>
            <select className="select" value={clubFilter} onChange={(e) => setClubFilter(e.target.value)}>
              <option value="">Todos los clubes</option>
              {clubs.map((c) => (
                <option key={c} value={normalizeKey(c)}>
                  {c}
                </option>
              ))}
            </select>
            {withProblems > 0 && (
              <button
                className={problemsOnly && withProblems > 0 ? 'chip chipActive' : 'chip'}
                onClick={() => setProblemsOnly((v) => !v)}
              >
                Para revisar ({withProblems})
              </button>
            )}
          </div>
          <div className="subtitle">
            {filtered.length === rows.length ? `${rows.length} en la lista` : `${filtered.length} de ${rows.length}`}
            {editable && ' · tocá una fila para corregirla'}
          </div>

          <div className="dataTable" role="table">
            <div className="dataHead" role="row" style={{ gridTemplateColumns: cfg.grid }}>
              {cfg.columns.map((c) => (
                <div key={c} role="columnheader">
                  {labelOf(c)}
                </div>
              ))}
            </div>
            {filtered.map((r) => (
              <Fragment key={r.id}>
                <button
                  type="button"
                  role="row"
                  className={editingId === r.id ? 'dataRow dataRowOpen' : 'dataRow'}
                  style={{ gridTemplateColumns: cfg.grid }}
                  onClick={() => openEditor(r)}
                >
                  {cfg.columns.map((c) => (
                    <div key={c} role="cell" data-label={labelOf(c)}>
                      {cell(r, c)}
                    </div>
                  ))}
                </button>
                {editingId === r.id && editor}
              </Fragment>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function distinct(rows: Row[] | null, key: string): string[] {
  const seen = new Map<string, string>()
  for (const r of rows ?? []) {
    const v = r[key]
    if (v && !seen.has(normalizeKey(v))) seen.set(normalizeKey(v), v)
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
}

// ─── Importación ────────────────────────────────────────────────────────

interface Plan {
  inserts: Rec[]
  updates: { id: string; rec: Rec; helm: string; crew: string; label: string }[]
  unchanged: number
  skippedNoName: number[]
  badDates: { line: number; name: string; value: string }[]
  noSail: { line: number; name: string }[]
  dupInFile: { line: number; name: string; sail: string; other: string }[]
  sailDiffers: { line: number; name: string; csv: string; list: string | null }[]
  splitCoaches: number
}

function ImportWizard({
  kind,
  eventId,
  userId,
  existing,
  knownClasses,
  onDone,
  onClose,
}: {
  kind: ListKind
  eventId: string
  userId: string
  existing: Row[]
  knownClasses: string[]
  onDone: () => Promise<void>
  onClose: () => void
}) {
  const cfg = CONFIG[kind]
  const fields = cfg.fields as readonly ListField[]
  const [fileName, setFileName] = useState<string | null>(null)
  const [headers, setHeaders] = useState<string[]>([])
  const [csvRows, setCsvRows] = useState<string[][]>([])
  const [map, setMap] = useState<Record<number, string>>({})
  const [fixedClass, setFixedClass] = useState('')
  const [fixedClub, setFixedClub] = useState('')
  const [step, setStep] = useState<'file' | 'map' | 'review' | 'done'>('file')
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function handleFile(file: File) {
    setError(null)
    const text = await readCsvFile(file)
    const parsed = parseCsv(text)
    if (parsed.headers.length === 0 || parsed.rows.length === 0) {
      setError('El archivo está vacío o no se pudo leer como CSV.')
      return
    }
    const aliases: Record<string, string[]> = {}
    for (const f of fields) aliases[f.key] = [...f.aliases, f.label]
    setFileName(file.name)
    setHeaders(parsed.headers)
    setCsvRows(parsed.rows)
    setMap(guessFieldMap(parsed.headers, aliases))
    setStep('map')
  }

  const mapped = Object.entries(map).filter(([, k]) => k !== IGNORE)
  const hasClassColumn = mapped.some(([, k]) => k === cfg.classKey)
  const hasClubColumn = mapped.some(([, k]) => k === 'club')
  const nameMapped = mapped.some(([, k]) => k === 'full_name')

  const plan: Plan | null = useMemo(() => {
    if (step !== 'review') return null
    const p: Plan = {
      inserts: [],
      updates: [],
      skippedNoName: [],
      badDates: [],
      noSail: [],
      dupInFile: [],
      sailDiffers: [],
      unchanged: 0,
      splitCoaches: 0,
    }
    const notesCols = mapped.filter(([, k]) => k === 'notes').length
    const existingBySail = new Map(
      existing.filter((r) => r.sail_number).map((r) => [boatKey(r.class, r.sail_number), r]),
    )
    const existingByName = new Map(existing.map((r) => [nameKey(r.class, r.full_name), r]))
    const takenInFile = new Map<string, string>()
    // Solo se manda lo que cambia: volver a subir el mismo archivo no toca nada.
    const addUpdate = (prev: Row, rec: Rec) => {
      // Si en la acreditación se eligió uno de los dos clubes, volver a subir
      // el archivo no lo deshace.
      if (rec.club && prev.club_original && normalizeKey(rec.club) === normalizeKey(prev.club_original)) delete rec.club
      const changed: Rec = {}
      for (const [k, v] of Object.entries(rec)) if ((prev[k] ?? '') !== v) changed[k] = v
      if (Object.keys(changed).length === 0) p.unchanged++
      else
        p.updates.push({
          id: prev.id,
          rec: changed,
          helm: rec.full_name ?? prev.full_name ?? '',
          crew: rec.crew ?? prev.crew ?? '',
          label: rec.full_name ?? '',
        })
    }
    const existingCoaches = new Map(existing.map((r) => [coachKey(r.full_name, r.classes, r.club), r]))
    const seen = new Set<string>()

    csvRows.forEach((row, i) => {
      const line = i + 2
      const rec: Rec = {}
      const notes: string[] = []
      for (const [colStr, key] of mapped) {
        const col = Number(colStr)
        const v = key === 'club' ? cleanClub(row[col] ?? '') : cleanText(row[col] ?? '')
        if (!v) continue
        const field = fields.find((f) => f.key === key)
        if (key === 'notes') {
          notes.push(notesCols > 1 ? `${headers[col]}: ${v}` : v)
        } else if (field?.type === 'date') {
          const d = parseFlexibleDate(v)
          if (d) rec[key] = d
          else {
            p.badDates.push({ line, name: '', value: v })
            notes.push(`${headers[col] || field.label}: ${v}`)
          }
        } else {
          rec[key] = v
        }
      }
      if (!rec[cfg.classKey] && fixedClass.trim()) rec[cfg.classKey] = cleanText(fixedClass)
      if (!rec.club && fixedClub.trim()) rec.club = cleanClub(fixedClub)
      if (!rec.full_name) {
        p.skippedNoName.push(line)
        return
      }
      if (p.badDates.length && p.badDates[p.badDates.length - 1].line === line)
        p.badDates[p.badDates.length - 1].name = rec.full_name

      if (kind === 'entrants') {
        // El barco ya cargado se reconoce por clase + nombre, no por la vela:
        // si el acreditador corrigió una vela, volver a subir el CSV no puede
        // pisarle el nombre a otro barco que tenga la vela vieja.
        const prev = existingByName.get(nameKey(rec.class, rec.full_name))
        const sailKey = rec.sail_number ? boatKey(rec.class, rec.sail_number) : null
        if (prev) {
          if (sailKey && prev.sail_number && normalizeKey(prev.sail_number) !== normalizeKey(rec.sail_number)) {
            p.sailDiffers.push({ line, name: rec.full_name, csv: rec.sail_number, list: prev.sail_number })
            delete rec.sail_number
          } else if (sailKey && !prev.sail_number) {
            const owner = existingBySail.get(sailKey)
            if (takenInFile.has(sailKey) || (owner && owner.id !== prev.id)) {
              p.dupInFile.push({
                line,
                name: rec.full_name,
                sail: rec.sail_number,
                other: owner?.full_name ?? takenInFile.get(sailKey) ?? '',
              })
              delete rec.sail_number
            }
          }
          if (rec.sail_number) takenInFile.set(boatKey(rec.class, rec.sail_number), rec.full_name)
          if (notes.length && !prev.notes) rec.notes = notes.join(' · ')
          addUpdate(prev, rec)
          return
        }
        if (!sailKey) {
          p.noSail.push({ line, name: rec.full_name })
        } else {
          const owner = existingBySail.get(sailKey)
          if (takenInFile.has(sailKey) || owner) {
            // No se pierde a nadie: entra sin vela y queda para revisar.
            p.dupInFile.push({
              line,
              name: rec.full_name,
              sail: rec.sail_number,
              other: owner?.full_name ?? takenInFile.get(sailKey) ?? '',
            })
            notes.push(`Vela repetida: ${rec.sail_number}`)
            delete rec.sail_number
          } else {
            takenInFile.set(sailKey, rec.full_name)
          }
        }
        if (notes.length) rec.notes = notes.join(' · ')
        p.inserts.push(rec)
      } else {
        if (notes.length) rec.notes = notes.join(' · ')
        const list = splitList(rec.classes ?? '')
        if (list.length > 1) p.splitCoaches += list.length - 1
        for (const cls of list.length ? list : ['']) {
          const r: Rec = { ...rec, classes: cls }
          if (!cls) delete r.classes
          const key = coachKey(r.full_name, r.classes, r.club)
          if (seen.has(key)) continue
          seen.add(key)
          const prev = existingCoaches.get(key)
          if (prev) addUpdate(prev, r)
          else p.inserts.push(r)
        }
      }
    })
    return p
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, csvRows, map, fixedClass, fixedClub, existing])

  function goReview() {
    setError(null)
    if (!nameMapped) return setError('Elegí qué columna tiene el nombre.')
    if (!hasClassColumn && !fixedClass.trim()) {
      return setError('El archivo no tiene columna de clase: elegí la clase de todo el archivo.')
    }
    setStep('review')
  }

  async function runImport() {
    if (!plan) return
    setRunning(true)
    setError(null)
    const strip = (r: Rec) => {
      const { crew: _crew, ...rest } = r
      void _crew
      return rest
    }
    try {
      let done = 0
      const chunk = 200
      for (let i = 0; i < plan.inserts.length; i += chunk) {
        const part = plan.inserts.slice(i, i + chunk)
        setProgress(`Cargando ${Math.min(i + chunk, plan.inserts.length)} de ${plan.inserts.length}…`)
        const { data, error } = await kalai
          .from(cfg.table)
          .insert(part.map((r) => ({ ...strip(r), event_id: eventId, created_by: userId })))
          .select('id')
        if (error) throw new Error(`Se cargaron ${done}; después falló: ${error.message}`)
        if (kind === 'entrants' && data) {
          const crewRows = data.flatMap((row, j) =>
            [part[j].full_name, ...splitList(part[j].crew ?? '')].map((full_name, position) => ({
              entrant_id: row.id as string,
              full_name,
              position,
            })),
          )
          if (crewRows.length) {
            const { error: crewError } = await kalai.from('entrant_crew').insert(crewRows)
            if (crewError) throw new Error(`Se cargaron los barcos pero no la tripulación: ${crewError.message}`)
          }
        }
        done += part.length
      }
      let updated = 0
      const batch = 10
      for (let i = 0; i < plan.updates.length; i += batch) {
        setProgress(`Actualizando ${Math.min(i + batch, plan.updates.length)} de ${plan.updates.length}…`)
        await Promise.all(
          plan.updates.slice(i, i + batch).map(async (u) => {
            const fields = strip(u.rec)
            if (Object.keys(fields).length) {
              const { error } = await kalai.from(cfg.table).update(fields).eq('id', u.id)
              if (error) throw new Error(`Falló al actualizar ${u.label}: ${error.message}`)
            }
            if (kind === 'entrants' && (u.rec.crew !== undefined || u.rec.full_name !== undefined)) {
              await kalai.from('entrant_crew').delete().eq('entrant_id', u.id)
              await kalai.from('entrant_crew').insert(
                [u.helm, ...splitList(u.crew)].map((full_name, position) => ({
                  entrant_id: u.id,
                  full_name,
                  position,
                })),
              )
            }
            updated++
          }),
        )
      }
      setResult(
        `Listo: ${done} ${done === 1 ? 'nuevo' : 'nuevos'}` +
          (updated ? ` y ${updated} ${updated === 1 ? 'actualizado' : 'actualizados'}` : '') +
          '.',
      )
      setStep('done')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setRunning(false)
      setProgress(null)
      await onDone()
    }
  }

  const samples = (col: number) =>
    csvRows
      .map((r) => r[col])
      .filter(Boolean)
      .slice(0, 3)
      .join(' · ')

  return (
    <div className="importBox">
      <div className="rowBetween">
        <div className="subsectionTitle">
          Importar {kind === 'entrants' ? 'inscriptos' : 'entrenadores'}
          {fileName && <span className="subtitle"> · {fileName}</span>}
        </div>
        <button className="link" onClick={onClose}>
          Cerrar
        </button>
      </div>

      {step === 'file' && (
        <>
          <div className="subtitle">
            Subí el CSV (en Excel: Guardar como → CSV). Antes de cargar nada te mostramos qué columnas encontramos y qué
            hay que revisar. Si un {cfg.noun[0]} ya está en la lista, se actualiza en vez de duplicarse.
          </div>
          <label className="fileDrop">
            <input
              type="file"
              accept=".csv,text/csv,.txt"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleFile(f)
              }}
            />
            <span>Elegir archivo CSV</span>
          </label>
        </>
      )}

      {step === 'map' && (
        <>
          <div className="subtitle">
            Encontramos {csvRows.length} filas y {headers.length} columnas. Revisá a qué dato corresponde cada columna;
            las que no sirven, dejalas en “No importar”.
          </div>
          <div className="mapTable">
            {headers.map((h, i) => (
              <div key={i} className="mapRow">
                <div className="mapCol">
                  <div className="cellStrong">{h || `Columna ${i + 1}`}</div>
                  <div className="cellSub">{samples(i) || 'vacía'}</div>
                </div>
                <select
                  className="select"
                  value={map[i] ?? IGNORE}
                  onChange={(e) => setMap((m) => ({ ...m, [i]: e.target.value }))}
                >
                  <option value={IGNORE}>No importar</option>
                  {fields.map((f) => (
                    <option
                      key={f.key}
                      value={f.key}
                      disabled={
                        f.key !== 'notes' && Object.entries(map).some(([c, k]) => k === f.key && Number(c) !== i)
                      }
                    >
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {(!hasClassColumn || !hasClubColumn) && (
            <div className="fieldRow">
              {!hasClassColumn && (
                <label>
                  <span className="label">El archivo no trae la clase. ¿De qué clase es todo el archivo? *</span>
                  <input
                    className="input"
                    list="import-class-options"
                    value={fixedClass}
                    placeholder="Optimist, 420, ILCA 6…"
                    onChange={(e) => setFixedClass(e.target.value)}
                  />
                  <datalist id="import-class-options">
                    {knownClasses.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </label>
              )}
              {!hasClubColumn && (
                <label>
                  <span className="label">No trae el club. ¿Son todos del mismo club? (opcional)</span>
                  <input className="input" value={fixedClub} onChange={(e) => setFixedClub(e.target.value)} />
                </label>
              )}
            </div>
          )}

          {error && <div className="error">{error}</div>}
          <div className="editorActions">
            <button className="button" onClick={goReview}>
              Revisar antes de importar
            </button>
            <button className="button buttonSecondary" onClick={() => setStep('file')}>
              Elegir otro archivo
            </button>
          </div>
        </>
      )}

      {step === 'review' && plan && (
        <>
          <div className="stats">
            <div className="stat">
              <div className="statValue">{plan.inserts.length}</div>
              <div className="statLabel">Nuevos</div>
            </div>
            <div className="stat">
              <div className="statValue">{plan.updates.length}</div>
              <div className="statLabel">
                Ya estaban, con cambios{plan.unchanged ? ` (${plan.unchanged} sin cambios)` : ''}
              </div>
            </div>
            <div className="stat">
              <div className="statValue">
                {kind === 'entrants' ? plan.noSail.length + plan.dupInFile.length : plan.splitCoaches}
              </div>
              <div className="statLabel">
                {kind === 'entrants' ? 'Sin vela o repetida' : 'Filas extra por varias clases'}
              </div>
            </div>
            <div className="stat">
              <div className="statValue">
                {plan.badDates.length + plan.skippedNoName.length + plan.sailDiffers.length}
              </div>
              <div className="statLabel">Otros avisos</div>
            </div>
          </div>

          <div className="reviewList">
            {plan.dupInFile.length > 0 && (
              <ReviewItem
                title={plan.dupInFile.length === 1 ? '1 vela repetida' : `${plan.dupInFile.length} velas repetidas`}
                detail="Entran sin vela, con la vela del archivo en Notas, para que la corrijas después."
                items={plan.dupInFile.map(
                  (d) => `Fila ${d.line}: ${d.name}, vela ${d.sail}` + (d.other ? ` (ya la tiene ${d.other})` : ''),
                )}
              />
            )}
            {plan.sailDiffers.length > 0 && (
              <ReviewItem
                title={
                  plan.sailDiffers.length === 1
                    ? '1 vela distinta a la de la lista'
                    : `${plan.sailDiffers.length} velas distintas a las de la lista`
                }
                detail="Se deja la vela que ya está en la lista (puede que la hayan corregido). Si la del archivo es la buena, cambiala a mano."
                items={plan.sailDiffers.map((d) => `Fila ${d.line}: ${d.name}: archivo ${d.csv}, lista ${d.list}`)}
              />
            )}
            {plan.noSail.length > 0 && (
              <ReviewItem
                title={`${plan.noSail.length} sin número de vela`}
                detail="Entran igual y quedan marcados para revisar."
                items={plan.noSail.map((d) => `Fila ${d.line}: ${d.name}`)}
              />
            )}
            {plan.badDates.length > 0 && (
              <ReviewItem
                title={
                  plan.badDates.length === 1
                    ? '1 fecha que no se entiende'
                    : `${plan.badDates.length} fechas que no se entienden`
                }
                detail="Quedan vacías y el valor original va a Notas."
                items={plan.badDates.map((d) => `Fila ${d.line}: ${d.name} (“${d.value}”)`)}
              />
            )}
            {plan.skippedNoName.length > 0 && (
              <ReviewItem
                title={
                  plan.skippedNoName.length === 1
                    ? '1 fila sin nombre'
                    : `${plan.skippedNoName.length} filas sin nombre`
                }
                detail="No se importan."
                items={plan.skippedNoName.map((l) => `Fila ${l}`)}
              />
            )}
            {plan.dupInFile.length +
              plan.sailDiffers.length +
              plan.noSail.length +
              plan.badDates.length +
              plan.skippedNoName.length ===
              0 && <div className="success">No encontramos nada raro en el archivo.</div>}
          </div>

          {plan.inserts.length > 0 && (
            <>
              <div className="subtitle">Así van a quedar los primeros nuevos:</div>
              <div className="dataTable">
                <div className="dataHead" style={{ gridTemplateColumns: cfg.grid }}>
                  {cfg.columns.map((c) => (
                    <div key={c}>{c === 'account' ? 'Cuenta Kalai' : fields.find((f) => f.key === c)?.label}</div>
                  ))}
                </div>
                {plan.inserts.slice(0, 6).map((r, i) => (
                  <div key={i} className="dataRow dataRowStatic" style={{ gridTemplateColumns: cfg.grid }}>
                    {cfg.columns.map((c) => (
                      <div key={c} data-label={c}>
                        {c === 'birth_date'
                          ? fmtDate(r[c] ?? null)
                          : c === 'full_name' && r.crew
                            ? `${r.full_name} / ${r.crew}`
                            : (r[c] ?? '')}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </>
          )}

          {error && <div className="error">{error}</div>}
          {progress && <div className="subtitle">{progress}</div>}
          <div className="editorActions">
            <button
              className="button"
              onClick={runImport}
              disabled={running || plan.inserts.length + plan.updates.length === 0}
            >
              {running
                ? 'Importando…'
                : plan.inserts.length + plan.updates.length === 0
                  ? 'No hay nada nuevo'
                  : `Importar ${plan.inserts.length + plan.updates.length}`}
            </button>
            <button className="button buttonSecondary" onClick={() => setStep('map')} disabled={running}>
              Volver a las columnas
            </button>
          </div>
        </>
      )}

      {step === 'done' && (
        <>
          <div className="success">{result}</div>
          {error && <div className="error">{error}</div>}
          <div className="editorActions">
            <button className="button" onClick={onClose}>
              Ver la lista
            </button>
            <button
              className="button buttonSecondary"
              onClick={() => {
                setStep('file')
                setFileName(null)
                setResult(null)
              }}
            >
              Importar otro archivo
            </button>
          </div>
        </>
      )}
    </div>
  )
}

function ReviewItem({ title, detail, items }: { title: string; detail: string; items: string[] }) {
  return (
    <details className="reviewItem">
      <summary>
        <span className="cellStrong">{title}</span>
        <span className="cellSub">{detail}</span>
      </summary>
      <ul>
        {items.slice(0, 50).map((t) => (
          <li key={t}>{t}</li>
        ))}
        {items.length > 50 && <li>…y {items.length - 50} más</li>}
      </ul>
    </details>
  )
}
