import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { esEdicionCliente } from '@/lib/edicion'
import { RUTA_EMBUDO } from './embudo'

// Solo proyecciones de lectura. Los textos personales nunca se importan al bundle.
const texto = z.string().trim().min(1)
const fecha = z.iso.date()
const plan = z.object({
  fecha, jugador: texto, aspiracion: texto, origen: texto,
  capacidades: z.array(z.tuple([texto, texto, texto])).length(6),
  etapas: z.array(z.tuple([texto, texto, texto, texto])).length(4),
  reglas: z.array(z.tuple([texto, texto])).min(1),
  limites: z.array(texto), auditoria: texto, abierto: texto, fuenteAbierto: texto,
})
const pacto = z.object({ texto, estado: texto, fecha, fuente: texto })
const unidad = z.object({ id: texto, nombre: texto, opera: texto, meta: pacto })
const sistema = z.object({
  esquema: z.literal('arbrain.sistema-viable/v1'),
  s5: z.object({
    juego_infinito: pacto, sistema_en_foco: pacto, vehiculo: pacto,
    meta: pacto.extend({ usd_mrr: z.number().positive(), fecha_meta: fecha }),
  }),
  s1: z.array(unidad),
  s2: z.object({ reglas: z.array(pacto.extend({ fecha: fecha.optional() })) }),
  s3: z.object({ revision: pacto }),
  s4: z.object({ regla: pacto }),
})
const embudo = z.object({
  esquema: z.literal('arbrain.embudo/v1'), generado: fecha, lienzo_sistema: z.uuid().nullish(),
  etapas: z.array(z.object({ id: texto, nombre: texto })),
})
const cantidad = z.number().int().nonnegative().nullish()
const vivo = z.object({
  esquema: z.literal('arbrain.sistema-vivo/v1'), corte: z.iso.datetime({ offset: true }),
  fuentes: z.object({ vivas: z.array(texto), caidas: z.array(texto) }),
  s1: z.array(z.object({ id: texto, sensor: texto, valor: z.unknown() })),
})
const show = z.object({ semana: texto, largos_semana: cantidad, racha: cantidad, piso: cantidad })
const escuela = z.object({ semana: texto, altas: cantidad, bajas: cantidad, neto: z.number().int().nullish() })

async function leer<T>(base: string, ruta: string, esquema: z.ZodType<T>): Promise<T | null> {
  try { return esquema.parse(JSON.parse(await readFile(join(base, ruta), 'utf8'))) }
  catch { return null }
}

export async function leerDecada(base: string | null, directo: boolean) {
  if (esEdicionCliente() || directo || !base) return null
  const [propuesta, gobierno, mapa, pulso] = await Promise.all([
    leer(base, '.claude/plan/decada.json', plan),
    leer(base, '.claude/memory/project/mi-sistema-viable/sistema.json', sistema),
    leer(base, RUTA_EMBUDO, embudo),
    leer(base, '.claude/sistema-vivo.json', vivo),
  ])
  if (!propuesta) return null
  function valor(id: string) {
    const u = pulso?.s1.find(x => x.id === id)
    if (u && pulso?.fuentes.vivas.includes(u.sensor) && !pulso.fuentes.caidas.includes(u.sensor)) return u.valor
  }
  return {
    propuesta, gobierno, mapa, corte: pulso?.corte ?? null,
    show: show.safeParse(valor('show')).data ?? null,
    escuela: escuela.safeParse(valor('escuela')).data ?? null,
  }
}
export type Decada = NonNullable<Awaited<ReturnType<typeof leerDecada>>>
export type Pacto = z.infer<typeof pacto>
