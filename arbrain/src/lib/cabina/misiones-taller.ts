import { open, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { Mision, MiembroMision } from '../../features/cabina/misiones'
import type { Trabajos } from '../../features/cabina/trabajos-modelo'

const id = z.number().int().positive()
const texto = z.string().trim().min(1).max(240)
const pieza = z.object({ nombre: texto, ruta: z.string().max(380)
  .regex(/^arbrain\/server\/workspace\/generated\/[\w./-]+\.(png|jpg|webp|mp4|html|md|pdf)$/i)
  .refine(r => !r.includes('..')) })
const miembro = z.object({
  id, creado: z.string().datetime(), rol: texto, dirigidoPor: id.optional(), lanzadoPor: id.optional(),
  evalua: id.optional(), version: texto.optional(),
  entrega: z.object({ turno: id, resumen: texto, piezas: z.array(pieza).max(12) }).optional(),
  dictamen: z.object({ turno: id, resultado: texto, motivo: texto }).optional(),
})
const ficha = z.object({ id: z.string().regex(/^[a-z0-9-]{1,96}$/), titulo: texto, objetivo: texto,
  miembros: z.array(miembro).min(1).max(100) })
const registro = z.object({ id, creado: z.string(), nombre: texto, modelo: texto.optional(), turno: id.optional(),
  cerrado: z.string().optional(), origen: z.string().nullish(),
  juicio: z.object({ veredicto: z.enum(['cumple','no-cumple','sin-dod','no-verificable']),
    razon: z.string(), turno: id.optional(), modelo: z.string().optional(), en: z.string() }).optional().catch(undefined) })

// Solo la última marca del motor. No se publica la bitácora ni se interpreta el texto del agente.
async function codigoFinal(dir: string, agente: number): Promise<number | undefined> {
  const f = await open(join(dir, 'subagentes', agente + '.jsonl'), 'r').catch(() => null)
  if (!f) return
  try {
    const { size } = await f.stat()
    const { buffer, bytesRead } = await f.read(Buffer.alloc(512), 0, 512, Math.max(0, size - 512))
    const marca = JSON.parse(buffer.toString('utf8', 0, bytesRead).trimEnd().split('\n').at(-1) ?? '')
    return marca.arbrain === 'salida' && Number.isInteger(marca.codigo) ? marca.codigo : undefined
  } catch { return undefined } finally { await f.close() }
}

/** Une el registro real y el reparto escrito por quien dirige. La foto ligera no lee bitácoras ni transmite expedientes. */
export async function adjuntarMisiones(d: Trabajos, dir: string, ligero: boolean) {
  const archivo = await readFile(join(dir, 'misiones-taller.json'), 'utf8')
  const fichas = z.array(ficha).max(100).parse(JSON.parse(archivo))
  const indice = new Map(d.terminales.filter(t => t.subagente).map(t => [t.id, t.subagente!]))
  const ids = new Set<number>()
  for (const m of fichas) {
    const locales = new Set(m.miembros.map(a => a.id))
    for (const a of m.miembros) {
      if (ids.has(a.id) || [a.evalua, a.lanzadoPor, a.dirigidoPor].some(i => i && (!locales.has(i) || i === a.id)))
        throw Error('Vínculo de misión inválido')
      ids.add(a.id)
    }
  }
  // El origen persistido de un autor cerrado puede faltar en la foto ligera.
  // Leer el registro en ese caso, nunca la salida ni los mensajes del agente.
  const faltaOrigen = fichas.some(m => m.miembros.some(a => {
    const s = indice.get(a.id)
    return s?.creado === a.creado && (a.evalua ? !indice.get(a.evalua)?.origen : !s.origen && (a.dirigidoPor || a.lanzadoPor))
  }))
  const filas = ligero && !faltaOrigen ? [] : JSON.parse(await readFile(join(dir, 'subagentes.json'), 'utf8')) as unknown[]
  const porId = new Map(filas.flatMap(x => {
    const r = registro.safeParse(x)
    return r.success && ids.has(r.data.id) ? [[r.data.id, r.data] as const] : []
  }))
  const misiones: Mision[] = []
  for (const m of fichas) {
    const reparto = new Map(m.miembros.map(a => [a.id, a]))
    const origenDe = (id: number) => {
      const vistos = new Set<number>()
      let a = reparto.get(id)
      while (a && !vistos.has(a.id)) {
        vistos.add(a.id)
        const registro = indice.get(a.id) ?? porId.get(a.id)
        if (registro && registro.creado !== a.creado) break
        if (registro?.origen) return registro.origen
        a = reparto.get(a.evalua ?? a.dirigidoPor ?? a.lanzadoPor ?? 0)
      }
    }
    for (const a of m.miembros) {
      const s = indice.get(a.id)
      if (!s || s.creado !== a.creado) continue
      const autor = a.evalua && reparto.get(a.evalua)
      if (autor) {
        const objetivo = indice.get(autor.id) ?? porId.get(autor.id)
        if (objetivo && objetivo.creado !== autor.creado) continue
        s.evaluacionDe = autor.id
        s.origen = origenDe(autor.id) ?? s.origen
        if (objetivo) s.nombreEvaluado = objetivo.nombre
      } else if (!s.origen) s.origen = origenDe(a.id)
    }
    if (ligero) continue
    const miembros: MiembroMision[] = []
    for (const a of m.miembros) {
      const r = porId.get(a.id)
      if (!r || r.creado !== a.creado) continue
      const s = indice.get(a.id)
      if (s && s.creado !== a.creado) continue
      miembros.push({ ...a, nombre: r.nombre, modelo: r.modelo, turno: r.turno, cerrado: r.cerrado,
        juicio: r.juicio, salida: r.cerrado ? await codigoFinal(dir, r.id) : undefined })
    }
    if (miembros.length) misiones.push({ ...m, miembros })
  }
  if (!ligero) d.misiones = misiones
}
