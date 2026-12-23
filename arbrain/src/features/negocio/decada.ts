import { z } from 'zod'
import type { RespuestaConsulta } from '../bi/modelo'

export const fechaMX = (ahora = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora)

export function fechaCorta(iso: string) {
  return new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Mexico_City' })
    .format(new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso))
}

// BI devuelve historia extra. Mostrar solo el último día cerrado de cada serie,
// sin sumar personas repetidas ni rellenar un cierre nulo con el día anterior.
export function cierre(r: RespuestaConsulta | undefined, id: string) {
  if (!r?.ok || r.consulta !== id || r.simulado || r.datos.forma !== 'serie' || !z.iso.date().safeParse(r.hasta).success) return null
  const valor = r.datos.puntos.find(p => p.fecha === r.hasta)?.valor
  return { fecha: r.hasta!, valor: typeof valor === 'number' && Number.isFinite(valor) ? valor : null, aviso: r.aviso }
}

const texto = z.string().trim().min(1).max(600)
export const apuesta = z.object({
  importada: z.literal(true).optional(), terreno: texto.optional(), prueba: texto.optional(),
  id: z.uuid(), creada: z.iso.datetime(), decision: texto, pronostico: texto, base: texto,
  fuente: texto, refutacion: texto, cierre: z.iso.date(),
  resultado: z.object({ fecha: z.iso.datetime(), observado: texto, evidencia: texto, aprendizaje: texto, regla: texto.optional() }).optional(),
}).refine(a => a.cierre >= fechaMX(new Date(a.creada)) &&
  (!a.resultado || (Date.parse(a.resultado.fecha) >= Date.parse(a.creada) && fechaMX(new Date(a.resultado.fecha)) >= a.cierre)))

export type Apuesta = z.infer<typeof apuesta>
export const libro = z.array(apuesta)
export const LLAVE_LIBRO = 'estrategia:decada:v1'

export function registrar(anteriores: Apuesta[], datos: FormData, ahora: Date, id?: string, clave?: string): Apuesta[] {
  const fecha = ahora.toISOString()
  if (!id) {
    const nueva = apuesta.parse({
      id: clave ?? crypto.randomUUID(),
      ...(datos.has('terreno') ? { terreno: datos.get('terreno'), prueba: datos.get('prueba') } : {}),
      creada: fecha, decision: datos.get('decision'), pronostico: datos.get('pronostico'),
      base: datos.get('base'), fuente: datos.get('fuente'), refutacion: datos.get('refutacion'), cierre: datos.get('cierre'),
    })
    return [nueva, ...anteriores]
  }
  const ficha = anteriores.find(a => a.id === id)
  if (!ficha || ficha.resultado) throw new Error('La apuesta ya cambió.')
  const resuelta = apuesta.parse({ ...ficha, resultado: {
    fecha, ...(datos.has('regla') ? { regla: datos.get('regla') } : {}),
    observado: datos.get('observado'), evidencia: datos.get('evidencia'), aprendizaje: datos.get('aprendizaje'),
  } })
  return anteriores.map(a => a.id === id ? resuelta : a)
}
