/**
 * Llave segura (24 nov 2026; referente: `request_secret` de T3 Code, donde el agente recibe una referencia y nunca el
 * valor). Antes el alumno pegaba su llave de Stripe o Supabase en el chat y quedaba en la conversación, la memoria, el
 * journal y los registros. Ahora Levy llama `pedir_llave` y el chat pinta una tarjeta con un campo oculto:
 *
 *   1. La herramienta (proceso MCP de la Cabina) valida nombre y archivo y deja un PEDIDO en la base del daemon
 *      (tabla `llaves_pedidas`): nombre, etiqueta, para y archivo. Nunca hay columna para el valor.
 *   2. La tarjeta manda el valor a la web → daemon (`POST /llave-segura/guardar`, solo la app: secreto de decidir en la
 *      original, de confirmar en cliente). El daemon lo escribe en ese .env del proyecto (0600, archivo temporal y
 *      rename) y marca el pedido `guardada`. El valor no se anota en ningún lado.
 *   3. La herramienta, que esperaba el cambio de estado, le devuelve a Levy «Guardada en NOMBRE». Solo el nombre.
 *
 * Rutas: relativas al proyecto (la carpeta de trabajo del chat), sin `..`, sin absolutas, con nombre `.env` o `.env.*`, y
 * el daemon vuelve a comprobar con la ruta real (enlaces simbólicos incluidos) antes de escribir.
 */
import { randomBytes } from 'node:crypto'
import { chmodSync, closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import type Database from 'better-sqlite3'

/** VARIABLE_EN_MAYUSCULAS: empieza con letra, solo A-Z, 0-9 y _, hasta 64. */
export const NOMBRE_LLAVE = /^[A-Z][A-Z0-9_]{1,63}$/
/** `.env`, `.env.local`, `app/.env.production`… El nombre del archivo debe empezar con `.env`. */
const ARCHIVO_ENV = /^\.env(\.[A-Za-z0-9_-]{1,32})?$/
export const VALOR_MAX = 8000
export const ESPERA_MS_DEFAULT = 15 * 60_000

export type EstadoLlave = 'pendiente' | 'sin_esperar' | 'guardada' | 'cancelada'
export interface PedidoLlave {
  id: string; owner: string; account: string; conversationId: string
  nombre: string; etiqueta: string; para: string; archivo: string
  estado: EstadoLlave; aviso: string | null; creada: number; resuelta: number | null
}
export interface EntradaLlave { nombre: string; etiqueta: string; para: string; archivo: string }
export interface ScopeLlave { owner: string; account: string; conversationId: string }

export class LlaveInvalida extends Error {}

const linea = (v: unknown, campo: string, max: number): string => {
  if (typeof v !== 'string' || !v.trim()) throw new LlaveInvalida(`pedir_llave necesita ${campo}.`)
  const t = v.replace(/\s+/g, ' ').trim()
  if (t.length > max) throw new LlaveInvalida(`${campo}: hasta ${max} caracteres.`)
  return t
}

/** Normaliza y valida un archivo relativo al proyecto (sin tocar el disco). Default `.env`. */
export function archivoRelativo(v: unknown): string {
  if (v === undefined || v === null || v === '') return '.env'
  if (typeof v !== 'string') throw new LlaveInvalida('archivo debe ser una ruta relativa al proyecto, p. ej. ".env" o "mi-app/.env.local".')
  const crudo = v.trim().replace(/\\/g, '/')
  if (!crudo || isAbsolute(crudo) || /^[A-Za-z]:/.test(crudo) || crudo.startsWith('~')) throw new LlaveInvalida('archivo debe ser relativo al proyecto (nada de rutas absolutas ni ~).')
  const partes = crudo.split('/').filter(p => p && p !== '.')
  if (partes.some(p => p === '..')) throw new LlaveInvalida('archivo no puede salir del proyecto (..).')
  if (!partes.length || !ARCHIVO_ENV.test(partes[partes.length - 1])) throw new LlaveInvalida('archivo debe llamarse .env o .env.<algo> (p. ej. .env.local).')
  if (partes.length > 8) throw new LlaveInvalida('archivo: demasiadas carpetas.')
  return partes.join('/')
}

/** Lo que manda Levy, validado. */
export function parsePedido(o: Record<string, unknown>): EntradaLlave {
  const nombre = typeof o.nombre === 'string' ? o.nombre.trim() : ''
  if (!NOMBRE_LLAVE.test(nombre)) throw new LlaveInvalida('nombre debe ser VARIABLE_EN_MAYUSCULAS (letras A-Z, números y _; empieza con letra), p. ej. STRIPE_SECRET_KEY.')
  return { nombre, etiqueta: linea(o.etiqueta, 'etiqueta', 80), para: linea(o.para, 'para (una línea: para qué la usarás)', 200), archivo: archivoRelativo(o.archivo) }
}

/** Ruta absoluta y real del .env dentro del proyecto, o error. Comprueba enlaces simbólicos de la parte que ya existe. */
export function rutaDentroDelProyecto(proyecto: string, archivo: string): string {
  const rel = archivoRelativo(archivo)
  let raiz: string
  try { raiz = realpathSync(proyecto) } catch { throw new LlaveInvalida('La carpeta del proyecto no existe.') }
  const destino = resolve(raiz, rel)
  const dentro = (p: string) => { const r = relative(raiz, p); return !!r && !r.startsWith('..') && !isAbsolute(r) }
  if (!dentro(destino)) throw new LlaveInvalida('archivo queda fuera del proyecto.')
  // La carpeta existente más profunda, con su ruta real: un enlace simbólico no saca la llave del proyecto.
  let c = dirname(destino)
  while (!existsSync(c)) c = dirname(c)
  const real = realpathSync(c)
  if (real !== raiz && !dentro(real)) throw new LlaveInvalida('archivo queda fuera del proyecto (enlace simbólico).')
  if (existsSync(destino) && lstatSync(destino).isSymbolicLink()) throw new LlaveInvalida('archivo es un enlace simbólico; no escribo llaves a través de enlaces.')
  return join(real, relative(c, destino))
}

/** El valor en formato .env: tal cual si es seguro, si no entre comillas dobles con escapes. */
export function lineaEnv(nombre: string, valor: string): string {
  return /^[A-Za-z0-9_\-./+=:@~,]+$/.test(valor) ? `${nombre}=${valor}` : `${nombre}="${valor.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$')}"`
}

export function validarValor(valor: unknown): string {
  if (typeof valor !== 'string') throw new LlaveInvalida('Falta el valor.')
  const v = valor.trim()
  if (!v) throw new LlaveInvalida('Falta el valor.')
  if (/[\r\n\0]/.test(v)) throw new LlaveInvalida('La llave debe ir en una sola línea.')
  if (v.length > VALOR_MAX) throw new LlaveInvalida(`La llave es demasiado larga (hasta ${VALOR_MAX} caracteres).`)
  return v
}

/**
 * Escribe (o reemplaza) NOMBRE=valor en el .env con permisos 0600: archivo temporal 0600 en la misma carpeta y rename,
 * así nunca existe un instante con la llave legible por otros. Crea las carpetas que falten dentro del proyecto.
 */
export function escribirEnEnv(ruta: string, nombre: string, valor: string): void {
  mkdirSync(dirname(ruta), { recursive: true, mode: 0o700 })
  const previo = existsSync(ruta) ? readFileSync(ruta, 'utf8') : ''
  const nueva = lineaEnv(nombre, valor)
  const patron = new RegExp(`^(export\\s+)?${nombre}\\s*=.*$`)
  let puesta = false
  const lineas = previo ? previo.replace(/\n$/, '').split('\n').map(l => { if (patron.test(l)) { if (puesta) return null; puesta = true; return nueva } return l }).filter((l): l is string => l !== null) : []
  if (!puesta) lineas.push(nueva)
  const tmp = join(dirname(ruta), `.${basename(ruta)}.${randomBytes(6).toString('hex')}.tmp`)
  const fd = openSync(tmp, 'wx', 0o600)
  try { writeSync(fd, lineas.join('\n') + '\n'); fsyncSync(fd) } finally { closeSync(fd) }
  try { chmodSync(tmp, 0o600); renameSync(tmp, ruta) } catch (e) { try { unlinkSync(tmp) } catch { /* ya no está */ } throw e }
  chmodSync(ruta, 0o600)
}

/** ¿git ignora ese archivo? null si el proyecto no es un repo git (o git no está). */
export function gitLoIgnora(proyecto: string, ruta: string): boolean | null {
  try {
    const dentro = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: proyecto, encoding: 'utf8', timeout: 3000 })
    if (dentro.status !== 0 || dentro.stdout.trim() !== 'true') return null
    const r = spawnSync('git', ['check-ignore', '-q', '--', ruta], { cwd: proyecto, timeout: 3000 })
    return r.status === 0 ? true : r.status === 1 ? false : null
  } catch { return null }
}

/** Los pedidos de llave en la base del daemon. Sin columna para el valor, a propósito. */
export class LlavesPedidas {
  constructor(private db: Database.Database, private clock: () => number = Date.now) {
    db.pragma('busy_timeout = 5000')
    db.exec(`
      CREATE TABLE IF NOT EXISTS llaves_pedidas (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL, account TEXT NOT NULL, conversation_id TEXT NOT NULL,
        nombre TEXT NOT NULL, etiqueta TEXT NOT NULL, para TEXT NOT NULL, archivo TEXT NOT NULL,
        estado TEXT NOT NULL CHECK(estado IN ('pendiente','sin_esperar','guardada','cancelada')),
        aviso TEXT, creada INTEGER NOT NULL, resuelta INTEGER
      );
      CREATE INDEX IF NOT EXISTS llaves_pedidas_conv ON llaves_pedidas(conversation_id, nombre, estado);
    `)
  }

  private fila(r: Record<string, unknown> | undefined): PedidoLlave | null {
    if (!r) return null
    return { id: String(r.id), owner: String(r.owner), account: String(r.account), conversationId: String(r.conversation_id), nombre: String(r.nombre), etiqueta: String(r.etiqueta), para: String(r.para), archivo: String(r.archivo), estado: r.estado as EstadoLlave, aviso: r.aviso == null ? null : String(r.aviso), creada: Number(r.creada), resuelta: r.resuelta == null ? null : Number(r.resuelta) }
  }

  get(id: string): PedidoLlave | null { return this.fila(this.db.prepare('SELECT * FROM llaves_pedidas WHERE id = ?').get(id) as Record<string, unknown> | undefined) }

  /** El pedido abierto de esa llave en esa conversación (el más reciente). */
  abierto(conversationId: string, nombre: string): PedidoLlave | null {
    return this.fila(this.db.prepare(`SELECT * FROM llaves_pedidas WHERE conversation_id = ? AND nombre = ? AND estado IN ('pendiente','sin_esperar') ORDER BY creada DESC LIMIT 1`).get(conversationId, nombre) as Record<string, unknown> | undefined)
  }

  /** Deja el pedido; si ya había uno abierto de esa llave en esta conversación, lo reutiliza (volver a esperar). */
  pedir(scope: ScopeLlave, e: EntradaLlave): PedidoLlave {
    for (const v of [scope.owner, scope.account, scope.conversationId]) if (typeof v !== 'string' || !v.trim()) throw new LlaveInvalida('pedir_llave solo existe dentro de una conversación del chat de Arbrain.')
    const previo = this.abierto(scope.conversationId, e.nombre)
    if (previo) {
      this.db.prepare(`UPDATE llaves_pedidas SET etiqueta = ?, para = ?, archivo = ?, estado = 'pendiente' WHERE id = ?`).run(e.etiqueta, e.para, e.archivo, previo.id)
      return this.get(previo.id)!
    }
    const abiertos = (this.db.prepare(`SELECT COUNT(*) AS n FROM llaves_pedidas WHERE conversation_id = ? AND estado IN ('pendiente','sin_esperar')`).get(scope.conversationId) as { n: number }).n
    if (abiertos >= 10) throw new LlaveInvalida('Esta conversación ya tiene 10 llaves pedidas sin responder.')
    const id = `ll_${randomBytes(8).toString('hex')}`
    this.db.prepare(`INSERT INTO llaves_pedidas (id, owner, account, conversation_id, nombre, etiqueta, para, archivo, estado, creada) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pendiente', ?)`)
      .run(id, scope.owner, scope.account, scope.conversationId, e.nombre, e.etiqueta, e.para, e.archivo, this.clock())
    return this.get(id)!
  }

  /** La herramienta dejó de esperar: el pedido sigue abierto y, si se guarda después, el daemon avisa a la conversación. */
  soltar(id: string): void { this.db.prepare(`UPDATE llaves_pedidas SET estado = 'sin_esperar' WHERE id = ? AND estado = 'pendiente'`).run(id) }

  cerrar(id: string, estado: 'guardada' | 'cancelada', aviso?: string): void {
    this.db.prepare('UPDATE llaves_pedidas SET estado = ?, aviso = ?, resuelta = ? WHERE id = ?').run(estado, aviso ?? null, this.clock(), id)
  }
}

/** Texto que recibe Levy según cómo terminó el pedido. Solo el nombre, nunca el valor. */
export function textoParaLevy(p: PedidoLlave, quien: string): { text: string; error?: boolean } {
  if (p.estado === 'guardada') return { text: `Guardada en ${p.nombre} (${p.archivo}, solo lectura para su dueño). No conoces el valor ni lo necesitas: tu código lo lee de ${p.nombre}. No le pidas que te la muestre.${p.aviso ? ` Ojo: ${p.aviso}` : ''}` }
  if (p.estado === 'cancelada') return { text: `No la guardó: ${quien} prefirió no dar ${p.nombre} ahora. Sigue sin ella o pregúntale después; nunca le pidas pegarla en el chat.`, error: true }
  return { text: `Sigue esperando ${p.nombre}: la tarjeta sigue abierta en el chat. Termina tu respuesta; cuando la guarde, te aviso aquí.`, error: true }
}

/** Espera de la herramienta (proceso MCP): vuelve cuando el pedido se cierra o se acaba el tiempo. */
export async function esperarPedido(store: LlavesPedidas, id: string, esperaMs: number, pausaMs = 400): Promise<PedidoLlave> {
  const limite = Date.now() + esperaMs
  let p = store.get(id)!
  while ((p.estado === 'pendiente') && Date.now() < limite) {
    await new Promise(r => setTimeout(r, pausaMs))
    p = store.get(id) ?? p
  }
  if (p.estado === 'pendiente') { store.soltar(id); p = store.get(id) ?? p }
  return p
}

export interface DepsRutaLlave {
  store: () => LlavesPedidas
  proyecto: string
  /** Solo la app: el pase de agente y los tokens sin secreto no guardan ni cancelan. */
  esApp: boolean
  /** Si la herramienta ya no esperaba, el daemon le avisa a la conversación (despertador de tipo confirmación). */
  avisar?: (scope: ScopeLlave, texto: string) => void
}

/**
 * `POST /llave-segura/guardar {conversacion, nombre, valor}` · `POST /llave-segura/cancelar {conversacion, nombre}`.
 * La respuesta nunca lleva el valor; nada de aquí lo registra.
 */
export function atenderLlaveSegura(metodo: string, ruta: string, cuerpo: Record<string, unknown>, deps: DepsRutaLlave): { status: number; cuerpo: Record<string, unknown> } | null {
  if (ruta !== '/llave-segura/guardar' && ruta !== '/llave-segura/cancelar') return null
  if (metodo !== 'POST') return { status: 405, cuerpo: { error: 'Solo POST.' } }
  if (!deps.esApp) return { status: 403, cuerpo: { error: 'Solo la app puede guardar una llave.' } }
  const conversacion = typeof cuerpo.conversacion === 'string' ? cuerpo.conversacion : ''
  const nombre = typeof cuerpo.nombre === 'string' ? cuerpo.nombre : ''
  if (!conversacion || !NOMBRE_LLAVE.test(nombre)) return { status: 400, cuerpo: { error: 'Pedido de llave inválido.' } }
  const store = deps.store()
  const p = store.abierto(conversacion, nombre)
  if (!p) return { status: 404, cuerpo: { error: 'Esa llave ya no está pedida en esta conversación.' } }
  const scope = { owner: p.owner, account: p.account, conversationId: p.conversationId }
  if (ruta === '/llave-segura/cancelar') {
    store.cerrar(p.id, 'cancelada')
    if (p.estado === 'sin_esperar') deps.avisar?.(scope, `La persona prefirió no dar la llave ${p.nombre} por ahora (tarjeta «Ahora no»). Sigue sin ella.`)
    return { status: 200, cuerpo: { ok: true, estado: 'cancelada', nombre: p.nombre } }
  }
  try {
    const valor = validarValor(cuerpo.valor)
    const destino = rutaDentroDelProyecto(deps.proyecto, p.archivo)
    escribirEnEnv(destino, p.nombre, valor)
    const ignora = gitLoIgnora(deps.proyecto, destino)
    const aviso = ignora === false ? `${p.archivo} no está en .gitignore: agrégalo antes de guardar cambios con git, o la llave viajaría con el código.` : undefined
    store.cerrar(p.id, 'guardada', aviso)
    if (p.estado === 'sin_esperar') deps.avisar?.(scope, `La persona guardó la llave ${p.nombre} en ${p.archivo} desde la tarjeta segura (tú no ves el valor; tu código la lee de ${p.nombre}). Sigue con lo que la necesitaba.${aviso ? ` Ojo: ${aviso}` : ''}`)
    return { status: 200, cuerpo: { ok: true, estado: 'guardada', nombre: p.nombre, archivo: p.archivo } }
  } catch (e) {
    // El mensaje de error nunca incluye el valor: solo textos fijos de LlaveInvalida o del sistema de archivos (rutas).
    return { status: e instanceof LlaveInvalida ? 400 : 500, cuerpo: { error: e instanceof LlaveInvalida ? e.message : 'No pude escribir el archivo de la llave.' } }
  }
}
