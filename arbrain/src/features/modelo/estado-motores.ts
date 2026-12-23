/**
 * Estado de los motores para Configuración → Modelo y motores (2 oct 2026). Lógica pura (sin React ni red) para
 * probarla con `tsx --test`. Decisión del autor (2 oct): sin GPT. Motores: Claude (Claude Code SDK)
 * y Codex SOLO como arnés de DeepSeek por OpenRouter. GPT no se ofrece.
 *
 * El registro del daemon (`GET /modelos/registro`) dice por qué una ruta no está disponible; aquí se traduce a
 * pasos verificables en español, sin depender del texto de `motivo`, que es para logs.
 */

import { tr, trMarca } from '@/shared/i18n'

export interface RutaPublica { id: string; nombre: string; modelId: string; cuenta: string; proveedorId: string; disponible: boolean; motivo: string | null; estado: string }
export interface ProveedorPublico { id: string; nombre: string; auth: { kind: string; variable?: string; presente?: boolean; cuentas?: string[] } }
export interface Registro { motorApi: boolean; rutas: RutaPublica[]; proveedores: ProveedorPublico[] }

/** `viejo`: el servidor del chat no publica el registro (404), corre una versión anterior. */
export type EstadoRegistro = 'cargando' | 'ok' | 'viejo' | 'error'

/** Espacios del chat de la suscripción de OpenAI: ya no se ofrecen. */
export const CUENTAS_GPT = ['codex', 'yt'] as const
export const esCuentaGpt = (motor: string | null | undefined): boolean => !!motor && (CUENTAS_GPT as readonly string[]).includes(motor)

export interface Paso { ok: boolean | null; texto: string }
export interface EstadoMotor {
  arnes: 'claude' | 'codex'
  id: string
  titulo: string
  detalle: string
  /** Se puede elegir para las conversaciones nuevas. */
  disponible: boolean
  /** Una línea: «Activo», «Bloqueado», «Comprobando…». */
  etiqueta: string
  /** Qué se comprobó, en orden. Vacío cuando no hay nada que explicar. */
  pasos: Paso[]
  /** Qué falta hacer y quién, cuando está bloqueado. */
  queFalta: string | null
}

export const MOTOR_CLAUDE: EstadoMotor = {
  id: 'default',
  arnes: 'claude',
  titulo: 'Claude',
  detalle: trMarca('Tu suscripción Max · Claude Code SDK'),
  disponible: true,
  etiqueta: trMarca('Activo'),
  pasos: [],
  queFalta: null,
}

const REINICIO = trMarca('Lo hace Levy, junto con el reinicio del servidor del chat (com.claudeclaw.app).')

/** Cada ruta por API del registro (hoy, DeepSeek por OpenRouter con Codex como arnés). */
export function motoresPorApi(registro: Registro | null, estado: EstadoRegistro): EstadoMotor[] {
  if (estado === 'cargando') {
    return [{ id: 'deepseek', arnes: 'codex', titulo: 'DeepSeek', detalle: trMarca('OpenRouter · Codex como arnés'), disponible: false, etiqueta: trMarca('Comprobando…'), pasos: [], queFalta: null }]
  }
  if (estado !== 'ok' || !registro) {
    const viejo = estado === 'viejo'
    return [{
      id: 'deepseek', arnes: 'codex',
      titulo: 'DeepSeek',
      detalle: trMarca('OpenRouter · Codex como arnés'),
      disponible: false,
      etiqueta: trMarca('Bloqueado'),
      pasos: [{ ok: false, texto: viejo ? tr('El servidor del chat corre una versión anterior: todavía no publica el registro de motores.') : tr('No hubo respuesta del servidor del chat al pedir el registro de motores.') }],
      queFalta: viejo ? tr('Falta que el servidor del chat tome la versión nueva. {reinicio}', { reinicio: tr(REINICIO) }) : tr('Revisar que el servidor del chat esté en línea.'),
    }]
  }
  return registro.rutas.map((r) => {
    const p = registro.proveedores.find((x) => x.id === r.proveedorId)
    const variable = p?.auth.variable ?? tr('la llave')
    const llave = p?.auth.kind !== 'api-key' ? true : p.auth.presente === true
    const activa = r.estado !== 'desactivada'
    const pasos: Paso[] = [
      { ok: true, texto: tr('El servidor del chat publica el registro de motores.') },
      { ok: llave, texto: llave ? tr('La llave {variable} está en arbrain/server/.env.', { variable }) : tr('Falta la llave {variable} en arbrain/server/.env del Studio.', { variable }) },
      { ok: registro.motorApi, texto: registro.motorApi ? tr('El motor por API está encendido (ARBRAIN_MOTOR_API=1).') : tr('El motor por API está apagado: falta ARBRAIN_MOTOR_API=1 en arbrain/server/.env.') },
      { ok: activa, texto: activa ? tr('La ruta está activa ({estado}).', { estado: r.estado === 'experimental' ? tr('experimental') : r.estado }) : tr('La ruta está desactivada en el registro.') },
    ]
    const disponible = r.disponible && llave && registro.motorApi && activa
    const queFalta = disponible ? null
      : !llave ? tr('Falta poner {variable} en arbrain/server/.env del Studio. {reinicio}', { variable, reinicio: tr(REINICIO) })
      : !registro.motorApi ? tr('Falta encender el interruptor ARBRAIN_MOTOR_API=1 en arbrain/server/.env del Studio. {reinicio}', { reinicio: tr(REINICIO) })
      : !activa ? tr('La ruta está desactivada en el registro de modelos del daemon.')
      : r.motivo ?? tr('El servidor la marca como no disponible.')
    return {
      id: r.cuenta, arnes: 'codex',
      titulo: r.nombre,
      detalle: tr('{proveedor} · Codex como arnés · se paga por uso', { proveedor: p?.nombre ?? r.proveedorId }),
      disponible,
      etiqueta: disponible ? (r.estado === 'experimental' ? trMarca('Activo · experimental') : trMarca('Activo')) : trMarca('Bloqueado'),
      pasos,
      queFalta,
    }
  })
}

/** Opciones para «Conversaciones nuevas»: Como está, Claude, las rutas por API y, SOLO si la preferencia guardada
 *  todavía apunta a GPT, esa fila marcada como sin suscripción para poder salir de ella. */
export function opcionesNuevas(motores: EstadoMotor[], guardado: string | null): Array<{ id: string | null; titulo: string; detalle: string; disponible: boolean; aviso: string | null }> {
  const filas: Array<{ id: string | null; titulo: string; detalle: string; disponible: boolean; aviso: string | null }> = [
    { id: null, titulo: trMarca('Como está'), detalle: trMarca('Sin preferencia: la conversación nueva nace en el espacio activo, con su modelo y esfuerzo de siempre.'), disponible: true, aviso: null },
    ...motores.map((m) => ({ id: m.id, titulo: m.titulo, detalle: m.detalle, disponible: m.disponible, aviso: m.disponible ? null : m.etiqueta === 'Comprobando…' ? null : trMarca('Bloqueado: el motor de arriba dice qué falta.') })),
  ]
  if (esCuentaGpt(guardado)) {
    filas.push({ id: guardado, titulo: trMarca('GPT (guardado antes)'), detalle: trMarca('OpenAI ya no tiene suscripción: elige Claude o DeepSeek y guarda.'), disponible: false, aviso: trMarca('Sin suscripción de OpenAI.') })
  }
  return filas
}
