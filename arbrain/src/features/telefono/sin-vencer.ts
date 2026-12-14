/**
 * Teléfono sin fricción (27 nov 2026; docs/builds/telefono-sin-friccion-2026-11-27/REPORTE.md). Lo puro de las dos cosas
 * que antes hacían que el teléfono «se cayera» solo: la llave de Tailscale de cada equipo (vence a los 180 días si no se
 * desactiva) y el regreso tras «Cerrar sesión en todos». Sin React (tests/servidor/sin-vencer.test.ts).
 */
import { localeIntl, tr } from '@/shared/i18n'

/** Lo que lee el supervisor de `tailscale status --json` (scripts/servidor/telefono.mjs › vencimientoLlaves). */
export interface LlavesTailscale {
  computadora: string | null
  telefonos: Array<{ nombre: string; os: string; vence: string | null }>
}

/** Panel de máquinas de Tailscale: ahí está «Disable key expiry» en el menú ⋯ de cada equipo. */
export const PANEL_MAQUINAS = 'https://login.tailscale.com/admin/machines'

export type TonoLlave = 'ok' | 'vence' | 'pronto'

/** Una llave: `null` = no vence (ya desactivaron el vencimiento). «pronto» si le quedan menos de 30 días. */
export function estadoLlave(vence: string | null, ahora = new Date()): { tono: TonoLlave; texto: string } {
  if (!vence) return { tono: 'ok', texto: tr('No caduca') }
  const d = new Date(vence)
  if (Number.isNaN(d.getTime())) return { tono: 'ok', texto: tr('No caduca') }
  const fecha = d.toLocaleDateString(localeIntl(), { day: 'numeric', month: 'short', year: 'numeric' })
  if (d.getTime() <= ahora.getTime()) return { tono: 'pronto', texto: tr('Caducó el {fecha}', { fecha }) }
  const dias = Math.ceil((d.getTime() - ahora.getTime()) / 86_400_000)
  return { tono: dias <= 30 ? 'pronto' : 'vence', texto: tr('Caduca el {fecha}', { fecha }) }
}

/** ¿Queda algún equipo (esta computadora o un teléfono de la persona) con la llave por vencer? */
export function faltaDesactivar(l: LlavesTailscale | null | undefined): boolean {
  if (!l) return false
  return !!l.computadora || l.telefonos.some((t) => !!t.vence)
}

/** Tras «Cerrar sesión en todos»: el pase de un solo uso para volver a entrar en ESTA computadora sin contraseña. */
export const urlRegreso = (pase: unknown): string | null => (typeof pase === 'string' && /^[0-9a-f]{64}$/.test(pase) ? `/api/desktop/entrar?pase=${pase}` : null)
