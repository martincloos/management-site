// Roles y permisos — modelo del 2026-12-23 (KALAI-ANALYTICS.md,
// "Organizaciones, escuelas y eventos"; migración 056 de Coach Data).

// Organización: admin maneja todo; staff trabaja en lo que se le habilite.
export const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  staff: 'Staff',
}

export const INVITABLE_ROLES = ['staff', 'admin']

// Evento: el admin principal es el admin de la organización (no se invita
// por evento). Staff trabaja en las secciones que tenga habilitadas;
// entrenador declara el check-in de sus barcos desde Coach Data.
export const EVENT_ROLE_LABELS: Record<string, string> = {
  staff: 'Staff',
  entrenador: 'Entrenador',
  or: 'Oficial de Regata',
}

export const EVENT_INVITABLE_ROLES = ['staff', 'entrenador', 'or']

export type EventPermission = 'inscriptos' | 'acreditacion' | 'checkin'

export const EVENT_PERMISSIONS: EventPermission[] = ['inscriptos', 'acreditacion', 'checkin']

export const EVENT_PERMISSION_LABELS: Record<EventPermission, string> = {
  inscriptos: 'Inscriptos',
  acreditacion: 'Acreditación',
  checkin: 'Check-in',
}
