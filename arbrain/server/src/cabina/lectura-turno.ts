/** Proyección de lectura del Taller. No decide el cierre, la entrega ni los avisos del motor. */
import type { Lectura } from './actividad.js'
import type { Subagente } from './cuerpo.js'
import type { Turno } from './harness/index.js'
import type { Estado } from './sin-pantalla.js'
import type { Hechos } from './tablero.js'

// La marca del registro sobrevive a retomar. Solo sirve dentro de los dos
// límites del turno. La bitácora también puede confirmar la orden directamente.
export function detenidoEnTurno(t: Turno, detenidoEn?: string): boolean {
  if (t.detenido || t.salida?.detenido) return true
  const marca = Date.parse(detenidoEn ?? '')
  return t.inicio > 0 && marca >= t.inicio && marca <= (t.salida?.en ?? Date.now())
}

export function hechosDelTurno(sub: Subagente, e: Estado, procesoVivo: boolean, preguntaFinal: string | null, tachar: (s: string) => string): Hechos {
  const t = e.turno
  const pedido = !!t && detenidoEnTurno(t, sub.detenidoEn)
  const codigo = t?.salida?.codigo
  const dialogo = sub.pregunta && (!t || sub.pregunta.desde >= t.inicio) ? sub.pregunta.texto : null
  const pregunta = dialogo ?? (e.terminado && !e.error ? preguntaFinal : null)
  const detenido = pedido && e.terminado && !procesoVivo && !e.corriendo && !e.error && sub.entrega !== 'falló'
  // Durante la interrupción el CLI puede emitir su propio error. Conservarlo
  // en el detalle completo, sin atribuirle una causa a partir del texto.
  const diagnostico = detenido && t?.error ? tachar(t.error) : undefined
  // El diagnóstico sigue disponible. No convertir una interrupción explícita
  // en fallo por el código del CLI. Una pregunta vigente conserva su lugar.
  const errorDetenido = detenido && !pregunta && codigo ? `Lo detuvieron y su proceso salió con código ${codigo}` : null
  const sinConfirmar = e.detenido && !pedido && e.terminado
  const error = e.error ?? (sinConfirmar ? t?.error || (codigo ? `El proceso salió con código ${codigo}` : 'No se pudo confirmar la detención de este turno') : null)
  return {
    hayTurno: !!t, cerroTurno: !!t?.salida, procesoVivo, ultimaEscritura: e.mtime || null, creado: Date.parse(sub.creado) || 0,
    error: error ? tachar(error) : errorDetenido, detenido: pedido,
    ...(detenido && t ? { detencion: { turno: t.n, codigo: codigo ?? null, ...(diagnostico ? { diagnostico } : {}) } } : {}),
    pregunta, entregaFallo: sub.entrega === 'falló',
  }
}

// La lectura incremental puede empezar a mitad de un turno o contener varios.
// Su contador final y cada marca de inicio identifican la salida correspondiente.
export function marcarSalidas(lectura: Lectura, turnos: Turno[], detenidoEn?: string) {
  let n = lectura.turnoBase
  for (let i = lectura.pasos.length - 1; i >= 0; i--) {
    const paso = lectura.pasos[i]
    if (paso.k === 'encargo') n = paso.n - 1
    if (paso.k !== 'fin') continue
    const turno = turnos[n - 1]
    if (turno?.n === n && turno.salida?.codigo === paso.codigo && detenidoEnTurno(turno, detenidoEn)) paso.detenido = true
  }
}
