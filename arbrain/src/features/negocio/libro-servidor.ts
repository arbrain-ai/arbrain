import { mkdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { cortePolar } from './altas-video'
import { apuesta, libro, registrar, type Apuesta } from './decada'
import { instante, admitePrevias, baseDe, cohorte, congelar, evaluar, faltantesDe, prediccion, videosDe, type Previa, type VentanaYT } from './piloto'

const texto = z.string().trim().min(1).max(600)
export const escritura = z.discriminatedUnion('accion', [
  z.strictObject({ accion: z.literal('abrir'), id: z.uuid(), decision: texto, terreno: texto, prueba: texto,
    pronostico: texto, base: texto, refutacion: texto, fuente: texto, cierre: z.iso.date() }),
  z.strictObject({ accion: z.literal('cerrar'), id: z.uuid(), observado: texto, evidencia: texto, aprendizaje: texto, regla: texto.optional() }),
  z.strictObject({ accion: z.literal('importar'), fichas: libro.min(1).max(250) }),
  z.strictObject({ accion: z.literal('piloto'), datos: prediccion }),
])
type Cambio = z.infer<typeof escritura>
export class Conflicto extends Error {}

function abrir(ruta: string, readOnly: boolean) {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')!
  return new DatabaseSync(ruta, { readOnly })
}

type Videos = ReturnType<typeof videosDe>
type Lectura = { periodos?: number; videos: Videos | null; incidencia: 'relleno' | 'publicacion' | 'lectura' | null }

const cuenta = z.number().int().nonnegative()
const tres = z.tuple([cuenta, cuenta, cuenta])
const prueba = z.strictObject({
  video: z.string().regex(/^[\w-]{11}$/), desde: z.iso.date(), hasta: z.iso.date(), falta: z.iso.date(),
  rango: tres, porVideo: tres, parcial: tres, leido: z.iso.datetime({ offset: true }),
})

// Solo B0 anterior al piloto. Esta lectura no escribe ni completa días en cuartel.
export function confirmarBase(filas: VentanaYT[], evidencia: unknown, ahora: number) {
  const datos = z.array(prueba).safeParse(evidencia)
  let periodos = 0
  const videos = videosDe(filas, ahora)
  if (datos.success) for (const f of filas) {
    if (f.completa !== 0 || f.ventana !== '28d' || !f.hasta || f.hasta >= '2026-12-17') continue
    const candidatas = datos.data.filter(t => t.video === f.video_id && t.desde === f.desde && t.hasta === f.hasta)
    if (candidatas.length !== 1) continue
    const t = candidatas[0]
    if (t.falta < t.desde || t.falta > t.hasta || instante(t.leido) < Date.parse(t.hasta) + 90*86400000 ||
        instante(t.leido) > ahora || instante(t.leido) < instante(f.actualizado) ||
        t.rango.some((n,i) => n !== t.porVideo[i] || n !== t.parcial[i])) continue
    const [vistas, subs_ganados, subs_perdidos] = t.rango
    const [total] = videosDe([{ ...f, completa: 1, actualizado: t.leido, vistas, subs_ganados, subs_perdidos, retencion_30s: null }], ahora)
    const v = videos.find(v => v.video === f.video_id)
    if (!v || v.real.views_28d !== null || total?.real.views_28d == null) continue
    v.real.views_28d = total.real.views_28d
    v.real.subs_netos_por_1k_28d = total.real.subs_netos_por_1k_28d
    periodos++
  }
  return { videos, periodos }
}

function ventana(store: string, ahora: Date): Lectura {
  let db: DatabaseSync | undefined
  try {
    const ruta = join(store, 'cuartel', 'cuartel.db')
    if (!statSync(ruta, { throwIfNoEntry: false })) return { videos: null, incidencia: 'relleno' }
    db = abrir(ruta, true)
    const columnas = db.prepare('PRAGMA table_info(mis_videos_ventanas)').all()
    if (!columnas.some(c => c.name === 'duracion_s')) return { videos: null, incidencia: 'relleno' }
    const filas = db.prepare(`SELECT video_id, publicado, duracion_s, ventana, desde, hasta, completa, actualizado,
      vistas, subs_ganados, subs_perdidos, retencion_30s FROM mis_videos_ventanas WHERE ventana IN ('7d','28d')`).all()
    const archivo = join(store, 'cuartel', 'b0-periodos.json')
    let evidencia: unknown = []
    if (statSync(archivo, { throwIfNoEntry: false })) {
      try { evidencia = JSON.parse(readFileSync(archivo, 'utf8')) } catch { evidencia = [] }
    }
    return { ...confirmarBase(filas as unknown as VentanaYT[], evidencia, +ahora), incidencia: null }
  } catch (e) {
    const incidencia = e instanceof Error && e.message === 'Publicación inconsistente' ? 'publicacion' : 'lectura'
    // Diagnóstico limitado, sin rutas, videos, identidad ni contenido del diario.
    console.warn('[Década] Error de sensor', incidencia, e instanceof Error ? e.name : 'desconocido')
    return { videos: null, incidencia }
  } finally { db?.close() }
}

function leer(db: DatabaseSync, dueno: string) {
  const fichas = new Map<string, Apuesta>()
  const previas: Previa[] = []
  for (const r of db.prepare('SELECT tipo, contenido FROM registro WHERE dueno=? ORDER BY rowid').all(dueno)) {
    const valor = JSON.parse(String(r.contenido))
    if (r.tipo === 'piloto') previas.push(valor)
    else {
      const a = apuesta.parse(valor)
      fichas.set(a.id, a)
    }
  }
  return { fichas: [...fichas.values()].reverse(), previas }
}

function agregar(db: DatabaseSync, dueno: string, cambio: Cambio, ahora: Date, videos: Videos | null) {
  const { fichas } = leer(db, dueno)
  const insertar = db.prepare('INSERT INTO registro (dueno,tipo,clave,fecha,contenido) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING')
  const anotar = (tipo: string, clave: string, valor: unknown) =>
    insertar.run(dueno, tipo, clave, ahora.toISOString(), JSON.stringify(valor)).changes
  if (cambio.accion === 'importar') {
    for (const a of cambio.fichas) {
      if (Date.parse(a.resultado?.fecha ?? a.creada) > +ahora) throw new Conflicto('La copia contiene fechas futuras.')
      anotar('antes', a.id, { ...a, importada: true })
    }
    return
  }
  if (cambio.accion === 'piloto') {
    const previa = videos && congelar(cambio.datos, videos, ahora)
    if (!previa) throw new Conflicto('Falta la base comparable o la publicación ya pasó.')
    anotar('piloto', crypto.randomUUID(), previa)
    return
  }
  const { id, accion, ...campos } = cambio
  const form = new FormData()
  for (const [k, v] of Object.entries(campos)) form.set(k, v)
  const cerrar = accion === 'cerrar'
  if (cerrar && !fichas.some(f => f.id === id && !f.resultado)) throw new Conflicto('La decisión ya cambió.')
  const ficha = registrar(fichas, form, ahora, cerrar ? id : undefined, id).find(a => a.id === id)!
  if (!anotar(cerrar ? 'despues' : 'antes', id, ficha)) throw new Conflicto('Registro duplicado.')
}

// Un diario independiente de cuartel y del ledger. Solo INSERT, una transacción
// por acción y una clave por fase. Ningún cliente reemplaza el libro completo.
export async function registro(raiz: string, dueno: string, cambio?: Cambio, reloj = () => new Date()) {
  const store = join(raiz, 'arbrain/server/store')
  const carpeta = join(store, 'estrategia')
  const ruta = join(carpeta, 'decada.sqlite')
  const ahora = reloj()
  const { videos, incidencia, periodos = 0 } = ventana(store, ahora)
  let datos: ReturnType<typeof leer> = { fichas: [], previas: [] }
  if (cambio || statSync(ruta, { throwIfNoEntry: false })) {
    if (cambio) mkdirSync(carpeta, { recursive: true, mode: 0o700 })
    const db = abrir(ruta, !cambio)
    try {
      if (cambio) {
        db.exec(`PRAGMA busy_timeout=2000; BEGIN IMMEDIATE;
          CREATE TABLE IF NOT EXISTS registro(dueno TEXT NOT NULL, tipo TEXT NOT NULL, clave TEXT NOT NULL,
          fecha TEXT NOT NULL, contenido TEXT NOT NULL, UNIQUE(dueno,tipo,clave));`)
        agregar(db, dueno, cambio, reloj(), videos)
      }
      datos = leer(db, dueno)
      if (cambio) db.exec('COMMIT')
    } finally { db.close() }
  }
  // Nunca disparar una conciliación desde el panel ni exponer órdenes.
  const corte = videos && cohorte(videos).some(v => v.publicado + 28 * 86400000 <= +ahora) ? await cortePolar(raiz) : null
  const evaluacion = evaluar(videos ?? [], datos.previas, corte)
  return { ...datos, periodos, ...evaluacion, faltantes: videos ? faltantesDe(videos) : [],
    abierto: admitePrevias(videos ?? [], ahora), base: baseDe(videos ?? []), incidencia, sensor: videos !== null }
}
export type Registro = Awaited<ReturnType<typeof registro>>
