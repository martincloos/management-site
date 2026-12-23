# Management site — Contexto del proyecto

Webapp de gestión de Kalai Analytics. Desde 2026-08-20, `analytics.kalai.com.ar`
es la **puerta de entrada pública única** de Kalai Analytics: `/` es una
landing pública (quiénes somos, qué hacemos, precios) con botón chico de
"Iniciar sesión" arriba a la derecha — no gatea todo el sitio al login. El
hub de cuenta (suscripciones de Coach Data y Regatta RC, organizaciones,
eventos) vive en **`/cuenta`**, atrás del login. `/terminos` y `/privacidad`
son legales unificados para los dos productos (antes vivían solo en
`app.kalai.com.ar`, el sitio de Coach Data). El diseño (blanco, simple,
profesional, moderno) fue pensado desde el principio para este crecimiento.
Ver `../KALAI-ANALYTICS.md` y `../ROADMAP.md` (Track B) para el contexto de
negocio completo.

## Antes de empezar a trabajar

Repo con historial en git. Antes de asumir en qué estado está, revisar
`git log --oneline -20` y [`CHANGELOG.md`](CHANGELOG.md).

## Sitio kalai.com.ar: actualizarlo con cada cambio (regla de Martín, 2026-12-22/23)

`kalai.com.ar` (repo `kalai-site/`, en la carpeta raíz del proyecto) ya está
completo y al día. Cada vez que se agrega, cambia o saca algo que el usuario ve
en el panel, revisar si el sitio tiene que cambiar y actualizarlo **en el mismo
trabajo**: hoy el sitio lo nombra como "próximamente" en el inicio; cuando el panel quede abierto a usuarios, hacerle su página de producto, su manual y un acceso "Mi cuenta" desde el sitio, y privacidad/términos si cambian los datos que se piden,
los permisos o los servicios de terceros. Detalle de qué mirar y las reglas de
contenido: sección "Regla: el sitio acompaña cada cambio del proyecto" del
`CLAUDE.md` raíz. Después de editar: `python3 build.py` en `kalai-site/`,
commit (con `public/`) y push; Vercel publica solo.

## Identidad — la parte no obvia de este proyecto

**No hay proyecto Supabase propio.** Este sitio habla directo con el
proyecto de **Coach Data** (`nsrsoxuoxkeimixzarzi`), donde vive el schema
`kalai` (organizations/organization_members/invitations/event_memberships)
— ver migraciones `017_kalai_core_schema.sql` y `018_invitation_preview_policy.sql`
en `coach-data/supabase/migrations/`. Login y datos de `kalai.*` pasan por
el mismo `createClient()` (`src/lib/supabase.ts`) — a diferencia de
Regatta RC (proyecto separado), acá no hace falta ningún puente de
identidad. Detalle completo de por qué Kalai core vive adentro de Coach
Data (y no en un proyecto propio) en la memoria de Claude Code
`project_kalai_core_identity_migration` del otro repo.

**No crear una tabla `kalai.profiles` ni duplicar datos de perfil** — el
nombre/email de cada persona sale de `public.profiles` de Coach Data
(mismo proyecto, join directo).

## Stack

| Capa | Tecnología |
|---|---|
| Web | Next.js 16 (App Router) + TypeScript |
| Backend / DB | Supabase del proyecto de **Coach Data** (schema `kalai`) |

Sin Tailwind, sin `kalai-ui` (ese es el design system de la app mobile) —
CSS plano en `src/app/globals.css`. Paleta: blanco/gris claro, acento
`#0d9488` (teal real de la marca Kalai).

## Comandos

```bash
pnpm install
pnpm dev
pnpm typecheck
```

## Alcance actual (MVP) vs. futuro

**Hoy**: crear/ver organización propia, invitar entrenadores por email
(link para copiar y mandar a mano — sin envío automático de mail
todavía), aceptar invitación.

**Ya no está fuera de alcance**: el módulo de check-in (`event_entrants`,
`checkin_windows`, etc. — schema `kalai` en `coach-data`, no en Regatta RC)
arrancó el 2026-08-26 y su pantalla de staff (Fase 2, ventanas) ya se
integró acá vía el paquete `kalai-checkin` (ver CHANGELOG). Sigue
bloqueado por un CSV real de inscriptos del club para las fases de import
(Fase 5).

**Explícitamente fuera de alcance por ahora** (no construir sin que el
usuario lo pida): entitlements/billing por organización, envío de mail
transaccional para invitaciones, páginas de marketing (quiénes somos/precios/fotos).

## Seguridad

Mismas reglas que el resto del workspace — ver `../Coach Pro Tracker/coach-data/CLAUDE.md`
y `../Regatta CR/regatta-cr/CLAUDE.md` para el detalle completo:

- Toda tabla nueva con RLS habilitado desde la misma migración que la crea.
- Escrituras sensibles vía RPC `security definer`, no policies de INSERT
  abiertas cuando el actor todavía no es miembro (ej. `kalai.accept_invitation`).
- Todo cambio de schema/RLS/función se anota en `CHANGELOG.md` **del repo
  de Coach Data** (ahí vive el schema `kalai`), no acá.
