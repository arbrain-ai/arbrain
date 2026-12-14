/**
 * Lo puro de la hoja de instalación del teléfono (27 nov 2026; docs/builds/telefono-sin-friccion-2026-11-27/REPORTE.md).
 * Daniel: «además habilitar las notificaciones de una vez asap». La hoja ya no termina en la pantalla de inicio: el
 * siguiente paso, en el mismo flujo, es «Activar avisos» con un toque y una notificación de prueba.
 *
 *   - Teléfono en el navegador, sin instalar → fase «instalar» (los pasos de siempre).
 *   - Android: al aceptar «Instalar», la misma hoja pasa a «avisos» (el permiso es del sitio: vale también para la app).
 *   - iPhone: Apple solo deja pedir el permiso desde el ícono (iOS 16.4+, Safari no tiene PushManager); al abrir «Tu
 *     Arbrain» desde la pantalla de inicio por primera vez, la hoja aparece ya en «avisos».
 *   - Sin la computadora (127.0.0.1), sin teléfono, o «Ahora no» de esa fase → nada.
 * Sin React ni window (tests/servidor/hoja-avisos.test.ts).
 */
import type { Plataforma } from './conectar-ui'

export type FaseHoja = 'instalar' | 'avisos' | 'listo'

export const CLAVE_INSTALAR = 'arbrain:hoja-instalar:vista'
/** Otra llave: en iPhone la app de la pantalla de inicio no comparte almacenamiento con Safari. */
export const CLAVE_AVISOS = 'arbrain:hoja-avisos:vista'

export function faseInicial(e: { local: boolean; instalada: boolean; plataforma: Plataforma; vistaInstalar: boolean; vistaAvisos: boolean }): FaseHoja | null {
  if (e.local || e.plataforma === 'otro') return null
  if (e.instalada) return e.vistaAvisos ? null : 'avisos'
  return e.vistaInstalar ? null : 'instalar'
}

/**
 * ¿La fase «avisos» tiene algo que ofrecer? Solo si un toque los activa ('listo'). Ya activos, bloqueados, sin llaves
 * o sin soporte: la hoja no se enseña (Ajustes › Notificaciones explica cada caso).
 */
export const avisosPorOfrecer = (estado: string) => estado === 'listo'

/** Un toque: permiso + suscripción y, si quedó, la prueba. `activar` debe pedir el permiso antes de cualquier await (iOS). */
export async function activarYProbar(deps: {
  activar: () => Promise<boolean>
  probar: () => Promise<{ ok: boolean; mensaje: string }>
}): Promise<{ fase: 'listo'; prueba: { ok: boolean; mensaje: string } } | { fase: 'avisos' }> {
  if (!(await deps.activar())) return { fase: 'avisos' }
  return { fase: 'listo', prueba: await deps.probar() }
}
