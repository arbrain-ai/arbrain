/**
 * Selector de modelos al estilo T3 Code (11 dic 2026). Lógica pura del front: la verdad (proveedores, estado, modelos,
 * esfuerzos) vive en el daemon (`GET /proveedores`); aquí solo se ordena, se busca y se decide qué cabe en la
 * conversación abierta. Estructura y decisiones tomadas de T3 Code (MIT, © 2026 T3 Tools Inc., ver LICENSE-T3CODE.txt):
 * apps/web/src/components/chat/{ModelPickerContent,ModelPickerSidebar,ComposerModelEffort}.tsx.
 * Pruebas: tests/chat/proveedores.test.ts.
 */
import { esEdicionCliente } from '@/lib/edicion'

export type Facturacion = 'suscripcion' | 'por-uso'
export interface ModeloProveedor {
  id: string
  nombre: string
  descripcion?: string
  esfuerzos: string[]
  esfuerzoDefault: string | null
  velocidades?: Array<{ id: string; nombre: string }>
  ventana?: number | null
  /** Espacio del chat donde corre (default, bro, codex, yt, deepseek…); null = aún no corre en el chat. */
  espacio: string | null
  precio?: { entrada: number | null; salida: number | null } | null
}
export interface EstadoProveedor {
  conectado: boolean
  plan?: string | null
  detalle?: string | null
  accion?: { etiqueta: string; comando?: string } | null
}
export interface Proveedor {
  id: string
  harness: string
  etiqueta: string
  cuenta: string | null
  facturacion: Facturacion
  alias: string | null
  mismaCuentaQue: string | null
  estado: EstadoProveedor
  modelos: ModeloProveedor[]
}
export interface RespuestaProveedores { consultadoEn: string; proveedores: Proveedor[] }

/** Pestaña del riel: un proveedor o los favoritos (T3: «Favorites» arriba del riel). */
export type Pestana = string | 'favoritos'
export const FAVORITOS = 'favoritos'

/** «Claude g00», «ChatGPT yt», «OpenRouter». Sin correo leído, el espacio (nunca un plan inventado). */
export function nombreProveedor(p: Pick<Proveedor, 'etiqueta' | 'alias' | 'cuenta' | 'facturacion'>): string {
  if (p.facturacion === 'por-uso') return p.etiqueta
  const marca = marcaDeCuenta(p)
  return marca ? `${p.etiqueta} ${marca}` : p.etiqueta
}

/** Lo que distingue la cuenta: su alias o su espacio. Nada si es la principal o se llama como el proveedor
 *  (Antigravity vive en el espacio `antigravity`: «Antigravity antigravity» no dice nada). */
export function marcaDeCuenta(p: Pick<Proveedor, 'etiqueta' | 'alias' | 'cuenta'>): string | null {
  if (esEdicionCliente()) return null // una cuenta por proveedor: el nombre del proveedor basta
  if (p.alias) return p.alias
  if (!p.cuenta || p.cuenta === 'default' || p.cuenta.toLowerCase() === p.etiqueta.toLowerCase()) return null
  return p.cuenta
}

/** Clave estable de una fila: proveedor + modelo (T3: modelPickerModelKey). */
export const claveModelo = (proveedorId: string, modeloId: string) => `${proveedorId}\u0000${modeloId}`

/** El proveedor de la conversación abierta: el que tiene ese espacio (cuenta propia o el de alguno de sus modelos). */
export function proveedorDelEspacio(lista: Proveedor[], espacio: string): Proveedor | null {
  return lista.find(p => p.cuenta === espacio) ?? lista.find(p => p.modelos.some(m => m.espacio === espacio)) ?? null
}

const base = (id: string) => id.replace(/\[[^\]]+\]$/, '')

/** El modelo que corre la conversación: en un espacio de un solo modelo, ese; si no, por id (con o sin [1m]). */
export function modeloDelEspacio(p: Proveedor | null, espacio: string, modeloActual: string | null | undefined): ModeloProveedor | null {
  if (!p) return null
  const delEspacio = p.modelos.filter(m => m.espacio === espacio)
  if (p.cuenta !== espacio && delEspacio.length === 1) return delEspacio[0]
  if (!modeloActual) return null
  return delEspacio.find(m => m.id === modeloActual) ?? delEspacio.find(m => base(m.id) === base(modeloActual)) ?? null
}

/** ¿Elegirlo cabe en la conversación abierta? Solo si corre en el mismo espacio: los hilos no se mueven entre
 *  arneses ni cuentas (cada uno guarda su transcript donde vive). */
export const cabeEnConversacion = (m: Pick<ModeloProveedor, 'espacio'>, espacio: string) => m.espacio === espacio

export const listoParaElegir = (p: Proveedor) => p.estado.conectado && p.modelos.some(m => m.espacio)

/** Favoritos (T3): se guardan por proveedor y modelo, en este equipo. */
export function leerFavoritos(raw: string | null): Set<string> {
  try { const v = JSON.parse(raw ?? '[]'); return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []) } catch { return new Set() }
}

export interface Fila { proveedor: Proveedor; modelo: ModeloProveedor; clave: string; favorito: boolean }

const normal = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

/**
 * Búsqueda en todos los proveedores (T3: rankModelPickerSearch). Cada palabra debe aparecer en el nombre, el id o el
 * proveedor; gana lo que empieza igual, luego los favoritos. «astra yt» → GPT-6.3 Astra de ChatGPT yt.
 */
export function puntaje(f: Fila, consulta: string): number | null {
  const palabras = normal(consulta).split(/\s+/).filter(Boolean)
  if (!palabras.length) return 0
  const nombre = normal(f.modelo.nombre), id = normal(f.modelo.id), prov = normal(nombreProveedor(f.proveedor))
  let total = 0
  for (const w of palabras) {
    if (nombre.startsWith(w) || id.startsWith(w)) total += 30
    else if (nombre.split(/[\s.-]+/).some(t => t.startsWith(w))) total += 20
    else if (nombre.includes(w) || id.includes(w)) total += 10
    else if (prov.split(/\s+/).some(t => t.startsWith(w))) total += 6
    else return null
  }
  return total + (f.favorito ? 3 : 0)
}

/** Lo que muestra la lista: la pestaña elegida o, con texto, todo lo que coincide (sin riel, como T3). */
export function filasVisibles(lista: Proveedor[], pestana: Pestana, consulta: string, favoritos: Set<string>): Fila[] {
  const todas: Fila[] = lista.filter(listoParaElegir).flatMap(p => p.modelos.filter(m => m.espacio).map(m => {
    const clave = claveModelo(p.id, m.id)
    return { proveedor: p, modelo: m, clave, favorito: favoritos.has(clave) }
  }))
  if (consulta.trim()) {
    return todas.map((f, i) => ({ f, i, s: puntaje(f, consulta) })).filter(x => x.s !== null)
      .sort((a, b) => (b.s! - a.s!) || (a.i - b.i)).map(x => x.f)
  }
  if (pestana === FAVORITOS) return todas.filter(f => f.favorito)
  const propias = todas.filter(f => f.proveedor.id === pestana)
  // Los favoritos del proveedor arriba (T3: groupFavorites), el resto en el orden de su fuente.
  return [...propias.filter(f => f.favorito), ...propias.filter(f => !f.favorito)]
}

/** Pestaña con la que abre: la del proveedor activo; Favoritos solo si hay alguno elegible y no hay conversación. */
export function pestanaInicial(lista: Proveedor[], espacio: string, favoritos: Set<string>, conversacionConMensajes: boolean): Pestana {
  const activo = proveedorDelEspacio(lista, espacio)
  if (!conversacionConMensajes && filasVisibles(lista, FAVORITOS, '', favoritos).length > 0) return FAVORITOS
  return activo?.id ?? lista.find(listoParaElegir)?.id ?? FAVORITOS
}

/** Siguiente / anterior pestaña elegible (T3: adjacentModelPickerProvider, con vuelta). */
export function pestanaVecina(lista: Proveedor[], actual: Pestana, paso: 1 | -1): Pestana {
  const orden: Pestana[] = [FAVORITOS, ...lista.filter(listoParaElegir).map(p => p.id)]
  const i = orden.indexOf(actual)
  return orden[i < 0 ? (paso === 1 ? 0 : orden.length - 1) : (i + paso + orden.length) % orden.length]
}

/** «1M», «400K»: la ventana anunciada; null sin dato (nunca un valor por defecto inventado). */
export function ventanaCorta(n: number | null | undefined): string | null {
  if (!n || n <= 0) return null
  if (n >= 1_000_000) return `${Number((n / 1_000_000).toFixed(n % 1_000_000 ? 2 : 0))}M`
  return `${Math.round(n / 1000)}K`
}

/** El esfuerzo que corre: el elegido si el modelo lo anuncia; si no, el default del modelo. */
export function esfuerzoEfectivo(m: Pick<ModeloProveedor, 'esfuerzos' | 'esfuerzoDefault'> | null, elegido: string | null | undefined): string | null {
  if (!m) return elegido ?? null
  if (elegido && m.esfuerzos.includes(elegido)) return elegido
  return m.esfuerzoDefault
}

/** ¿Este espacio tiene varios modelos (su proveedor es la cuenta misma) y por eso se recuerda cuál se usó? */
export function recuerdaModelo(lista: Proveedor[] | null, espacio: string): boolean {
  return !!lista?.some(p => p.cuenta === espacio && p.facturacion === 'suscripcion' && p.modelos.length > 0)
}

/**
 * Dónde nace una conversación nueva (T3: «Remembered defaults»): el espacio del último uso si su proveedor está
 * conectado y ese espacio sigue en su lista. El modelo y el esfuerzo los aplica el daemon al crear la conversación
 * (preferencia del motor). null = no hay con qué decidir aquí: decide la lógica anterior (modelo-inicial.ts).
 * Sin filtro nunca se recuerda.
 */
export function espacioDeInicio(lista: Proveedor[] | null, uso: { motor: string | null } | null): string | null {
  const espacio = uso?.motor
  if (!lista || !espacio || espacio === 'abliterated') return null
  const p = proveedorDelEspacio(lista, espacio)
  if (!p || !listoParaElegir(p)) return null
  return p.modelos.some(m => m.espacio === espacio) ? espacio : null
}
