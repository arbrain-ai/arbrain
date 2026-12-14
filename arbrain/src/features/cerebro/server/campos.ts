// «Ver tu cerebro › Campos» (6 dic 2026), lado servidor. Lee los campos del conocimiento (`.claude/memory/user/
// campos-del-conocimiento.json`, SOLO lectura), las memorias del grafo de siempre y engancha cada memoria a 1–2 campos con
// el clasificador de features/cerebro/campos/clasificar.ts.
//
// El archivo generado NO vive en el cerebro ni en el JSON de campos: es caché derivada de esta máquina, en la carpeta de
// configuración de Arbrain (`~/.config/arbrain/cerebro/campos-clasificacion.json`; en la edición del alumno, su
// ARBRAIN_CONFIG_DIR). Incremental por huella: al cargar solo se clasifica lo nuevo o cambiado; se escribe solo si algo
// cambió (archivo temporal + rename). Borrarlo solo cuesta reclasificar (≈0.3 s con 570 memorias).
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { buildGraph, resolveRoot } from './graph'
import { dirConfigArbrain } from '@/lib/rutas-instalacion'
import { leerArchivo, reclasificar, METODO } from '../campos/clasificar'
import { RAMAS_BASE, type CampoVista, type RamaVista, type RespuestaCampos } from '../campos/modelo'

export const RUTA_CAMPOS_JSON = '.claude/memory/user/campos-del-conocimiento.json'

export function archivoClasificacion(env: Record<string, string | undefined> = process.env): string {
  return env.ARBRAIN_CAMPOS_CLASIFICACION?.trim() || path.join(dirConfigArbrain(env), 'cerebro', 'campos-clasificacion.json')
}

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const txt = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim() : null)

/** Lee el JSON de campos con tolerancia (mismo criterio que sistema-nervioso/campos.ts) y sus ramas del árbol. */
export function leerCamposVista(x: unknown): { campos: CampoVista[]; ramas: RamaVista[]; errores: string[] } {
  const errores: string[] = []
  if (!obj(x) || !Array.isArray(x.campos)) return { campos: [], ramas: [], errores: ['campos-del-conocimiento.json no trae «campos».'] }
  const vistos = new Set<string>()
  const campos: CampoVista[] = []
  for (const c of x.campos) {
    const id = obj(c) ? txt(c.id) : null, nombre = obj(c) ? txt(c.nombre) : null
    if (!obj(c) || !id || !nombre) { errores.push('Un campo sin «id» o «nombre».'); continue }
    if (vistos.has(id)) { errores.push(`«${id}» está repetido.`); continue }
    vistos.add(id)
    campos.push({
      id, nombre,
      rama: typeof c.rama === 'number' && c.rama >= 1 && c.rama <= 5 ? c.rama : 5,
      estado: c.estado === 'estudia' || c.estado === 'en-levy' || c.estado === 'podado' ? c.estado : 'en-levy',
      nota: txt(c.nota) ?? '',
      firma: c.firma === 'dicho' ? 'dicho' : 'lectura',
    })
  }
  const crudas = obj(x.arbol) && Array.isArray(x.arbol.ramas) ? x.arbol.ramas : []
  const ramas: RamaVista[] = RAMAS_BASE.map((base) => {
    const r = crudas.find((q) => obj(q) && q.n === base.n)
    return obj(r) ? { n: base.n, disciplina: txt(r.disciplina) ?? base.disciplina, pregunta: txt(r.pregunta) ?? base.pregunta, familia: txt(r.familia) ?? base.familia } : base
  })
  return { campos, ramas, errores }
}

const sha1 = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 16)

export async function camposDelCerebro(force = false): Promise<RespuestaCampos> {
  const vacio = (razon: string, errores: string[] = []): RespuestaCampos => ({ ok: false, razon, campos: [], ramas: [], asignacion: {}, metodo: METODO, errores })
  const root = resolveRoot()
  if (!root) return vacio('memory_unavailable')
  let crudo: unknown
  try { crudo = JSON.parse(await readFile(path.join(root, RUTA_CAMPOS_JSON), 'utf8')) } catch { return vacio('sin_campos', [`Falta ${RUTA_CAMPOS_JSON}.`]) }
  const { campos, ramas, errores } = leerCamposVista(crudo)
  if (!campos.length) return vacio('sin_campos', errores)

  const graph = await buildGraph(force, ['memoria'])
  const memoriasNodos = graph.nodes.filter((n) => n.type === 'user' || n.type === 'project' || n.type === 'feedback' || n.type === 'reference')
  const memoryRoot = path.join(root, '.claude')
  const entradas = (await Promise.all(memoriasNodos.map(async (n) => {
    try {
      const contenido = await readFile(path.join(memoryRoot, n.id), 'utf8')
      return { id: n.id, titulo: n.title, descripcion: n.description, contenido }
    } catch { return null }
  }))).filter((e): e is NonNullable<typeof e> => !!e)

  const ruta = archivoClasificacion()
  let previo = {}
  try { previo = leerArchivo(JSON.parse(await readFile(ruta, 'utf8'))) } catch { /* primera vez o archivo roto: se reclasifica */ }
  const { archivo, resumen, cambio } = reclasificar(previo, entradas, campos, sha1)
  if (cambio) {
    try {
      await mkdir(path.dirname(ruta), { recursive: true })
      const tmp = `${ruta}.${process.pid}.tmp`
      await writeFile(tmp, JSON.stringify(archivo, null, 1) + '\n', 'utf8')
      await rename(tmp, ruta)
    } catch (e) {
      errores.push(`No pude guardar la clasificación (${e instanceof Error ? e.message : 'error'}); se recalcula al abrir.`)
    }
  }
  const asignacion: RespuestaCampos['asignacion'] = {}
  for (const [id, e] of Object.entries(archivo.memorias)) asignacion[id] = e.porDefecto ? { campos: e.campos, porDefecto: true } : { campos: e.campos }
  return { ok: true, campos, ramas, asignacion, metodo: archivo.metodo, resumen, errores }
}
