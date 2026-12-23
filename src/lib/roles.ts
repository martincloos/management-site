// Roles y permisos — modelo del 2026-12-23 (KALAI-ANALYTICS.md,
// "Organizaciones, escuelas y eventos"; migración 056 de Coach Data).

// Organización: admin maneja todo; staff trabaja en lo que se le habilite.
export const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  staff: 'Staff',
}

export const INVITABLE_ROLES = ['staff', 'admin']

// Evento (migración 060 de Coach Data). Los admins de la organización y quien
// creó el evento son administradores generales sin que haga falta invitarlos.
// Los entrenadores no se invitan acá: entran por Acreditación y trabajan desde
// Coach Data; su membresía no da acceso al panel.
export const EVENT_ROLE_LABELS: Record<string, string> = {
  admin: 'Administrador general',
  secretario: 'Secretario',
  acreditador: 'Acreditador',
  juez: 'Juez',
  or: 'Oficial de Regata',
  entrenador: 'Entrenador',
}

export const EVENT_INVITABLE_ROLES = ['admin', 'secretario', 'acreditador', 'juez', 'or']

export type EventSection = 'checkin' | 'acreditacion' | 'inscriptos' | 'entrenadores' | 'cambios'

interface EventAccess {
  detail: string
  /** Secciones de Administración que ve. */
  sections: EventSection[]
  /** Secciones que además puede modificar. La base hace cumplir lo mismo. */
  edits: EventSection[]
  /** Pestañas Jueces y Notice board (todavía sin armar). */
  jueces: boolean
  notice: boolean
}

const ALL: EventSection[] = ['checkin', 'acreditacion', 'inscriptos', 'entrenadores', 'cambios']

export const EVENT_ACCESS: Record<string, EventAccess> = {
  admin: {
    detail: 'Todo, igual que quien creó el evento.',
    sections: ALL,
    edits: ALL,
    jueces: true,
    notice: true,
  },
  secretario: {
    detail: 'Toda la Administración: check-in, acreditación, inscriptos y entrenadores.',
    sections: ALL,
    edits: ALL,
    jueces: false,
    notice: false,
  },
  acreditador: {
    detail: 'Acreditación, inscriptos y entrenadores. Sin check-in.',
    sections: ['acreditacion', 'inscriptos', 'entrenadores'],
    edits: ['acreditacion', 'inscriptos', 'entrenadores'],
    jueces: false,
    notice: false,
  },
  juez: {
    detail: 'Consulta inscriptos y entrenadores. Jueces y Notice board.',
    sections: ['inscriptos', 'entrenadores'],
    edits: [],
    jueces: true,
    notice: true,
  },
  or: {
    detail: 'Consulta inscriptos y entrenadores. Notice board.',
    sections: ['inscriptos', 'entrenadores'],
    edits: [],
    jueces: false,
    notice: true,
  },
}
