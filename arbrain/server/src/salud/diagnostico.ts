/**
 * Salud del servidor por causa raíz (23 nov 2026). El dueño, tras una noche con el chat mudo y 11 líneas de alerta:
 * «hay múltiples errores que no sé qué pedo… prefiero que tú te encargues». Regla: metas hacia abajo, excepciones
 * hacia arriba. A la persona le sube UNA causa con UN botón, y solo si nadie más puede arreglarla; lo que es
 * consecuencia de esa causa (el 503 del daemon, las rutinas que fallaron sin sesión) no se lista aparte, y lo que el
 * agente resuelve solo se cuenta en una línea.
 *
 * Entrada: la sesión de Claude Code medida en vivo y los problemas que dejó el centinela
 * (`store/health_sentinel_state.json`, escrito por scripts/analytics/health_sentinel.py). Sin E/S: puro y probado.
 */

import { agente } from '../dueno.js'
import { tr, trn } from '../i18n/tr.js'

export type Quien = 'dueno' | 'agente'
export type Accion = 'login_claude'

export interface Causa {
  id: string
  quien: Quien
  titulo: string
  detalle: string
  accion?: Accion
}

export interface Diagnostico {
  /** bien = nada que hacer; agente = hay cosas pero se arreglan solas; dueno = algo necesita su toque. */
  estado: 'bien' | 'agente' | 'dueno'
  causas: Causa[]
  /** Cuántos síntomas del centinela quedaron explicados por una causa (no se muestran uno por uno). */
  sintomas: number
  revisadoEn: string | null
}

export interface EntradaDiagnostico {
  /** true/false medido con `claude auth status`; null si no se pudo medir. */
  claudeSesion: boolean | null
  problemas: string[]
  revisadoEn?: string | null
}

const SIN_SESION = /claude code sin sesi[oó]n/i
const DAEMON = /^daemon[: ]/i
const CRON_FALLO = /^cron (\S+): (ultima corrida registrada fallo|.*vencida)/i
const CHAT_TRABADO = /^chat de levy trabado/i
const SOFTWARE = /^software: /i
const LAUNCHD = /^(com\.[\w.-]+): exit/i

export function diagnosticar(e: EntradaDiagnostico, nombreAgente: string = agente()): Diagnostico {
  const ag = nombreAgente
  const problemas = e.problemas.filter(p => typeof p === 'string' && p.trim())
  // La sesión medida en vivo manda sobre la foto del centinela (que puede tener hasta una hora).
  const sinSesion = e.claudeSesion === false || (e.claudeSesion === null && problemas.some(p => SIN_SESION.test(p)))
  const causas: Causa[] = []
  let sintomas = 0

  const crons = problemas.map(p => CRON_FALLO.exec(p)?.[1]).filter((x): x is string => !!x)
  const daemon = problemas.filter(p => DAEMON.test(p))
  const chat = problemas.filter(p => CHAT_TRABADO.test(p))

  if (sinSesion) {
    causas.push({
      id: 'claude-sin-sesion',
      quien: 'dueno',
      titulo: tr('Tu sesión de Claude se cerró'),
      detalle: tr('{ag} no puede pensar sin ella: el chat no contesta y las rutinas fallan. Entra de nuevo con tu cuenta y lo demás se arregla solo.', { ag }),
      accion: 'login_claude',
    })
    // Consecuencias de no tener sesión: se cuentan, no se listan.
    sintomas += crons.length + daemon.length + chat.length + problemas.filter(p => SIN_SESION.test(p)).length
  } else {
    if (daemon.length) {
      causas.push({ id: 'daemon', quien: 'agente', titulo: tr('El servidor no respondía'), detalle: tr('Se reinicia solo; si sigue así, {ag} lo revisa.', { ag }) })
      sintomas += daemon.length
    }
    if (chat.length) {
      causas.push({ id: 'chat-trabado', quien: 'agente', titulo: tr('Un mensaje se quedó atorado'), detalle: tr('Al reiniciar el servidor se libera; tu mensaje sigue guardado.') })
      sintomas += chat.length
    }
    if (crons.length) {
      causas.push({
        id: 'rutinas',
        quien: 'agente',
        titulo: trn(crons.length, '1 rutina falló', '{n} rutinas fallaron'),
        detalle: tr('Vuelven a correr en su próximo turno; {ag} revisa las que sigan fallando.', { ag }),
      })
      sintomas += crons.length
    }
  }

  const servicios = problemas.map(p => LAUNCHD.exec(p)?.[1]).filter((x): x is string => !!x)
  if (servicios.length) {
    causas.push({ id: 'servicios', quien: 'agente', titulo: trn(servicios.length, '1 servicio se detuvo', '{n} servicios se detuvieron'), detalle: tr('Tareas de mantenimiento; no afectan tu chat.') })
    sintomas += servicios.length
  }
  if (problemas.some(p => SOFTWARE.test(p))) {
    causas.push({ id: 'software', quien: 'agente', titulo: tr('Cambios sin guardar en tus apps'), detalle: tr('Solo informativo; no afecta nada.') })
    sintomas += 1
  }
  const conocidos = (p: string) => SIN_SESION.test(p) || DAEMON.test(p) || CRON_FALLO.test(p) || CHAT_TRABADO.test(p) || SOFTWARE.test(p) || LAUNCHD.test(p)
  const otros = problemas.filter(p => !conocidos(p))
  if (otros.length) {
    causas.push({ id: 'otros', quien: 'agente', titulo: trn(otros.length, '1 detalle más', '{n} detalles más'), detalle: tr('{ag} los revisa; no necesitan nada de ti.', { ag }) })
    sintomas += otros.length
  }

  const estado = causas.some(c => c.quien === 'dueno') ? 'dueno' : causas.length ? 'agente' : 'bien'
  causas.sort((a, b) => (a.quien === b.quien ? 0 : a.quien === 'dueno' ? -1 : 1))
  return { estado, causas, sintomas, revisadoEn: e.revisadoEn ?? null }
}
