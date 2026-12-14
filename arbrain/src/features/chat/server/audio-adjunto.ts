/**
 * Servidor de las notas de voz adjuntas al chat (11 dic 2026; contrato en lib/audio-adjunto.ts).
 *
 * Cada subida vive en su carpeta (`<dir>/<id>/`): `original.<ext>` se arma con las partes en orden, `estado.json` dice
 * en qué va. Al llegar la última parte se encola el trabajo (uno a la vez por proceso: dos audios no ponen dos ffmpeg
 * ni dos ráfagas a Groq a la vez): ffprobe mide la duración, ffmpeg lo pasa a MP3 mono 16 kHz en trozos de 10 min y
 * cada trozo se transcribe con `transcribir` (el MISMO camino del dictado, lo inyecta la ruta). El estado queda en
 * disco: si el teléfono bloquea la pantalla a la mitad, al volver pregunta y encuentra el texto. Las carpetas de más
 * de dos días se borran solas.
 *
 * Si el proceso se reinicia a media transcripción (la app se actualiza en reposo, el servidor cae), el audio sigue en
 * disco hasta terminar: la siguiente pregunta por el estado ve que nadie la corre y la retoma desde el principio.
 *
 * Sin ffmpeg (una instalación sin él): el archivo va entero si pesa menos de 24 MB y el motor conoce su formato.
 * Sin `server-only` a propósito: se prueba en Node con ffmpeg real y un transcriptor falso.
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { appendFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { esEdicionCliente } from '@/lib/edicion'
import { dirDatosWeb } from '@/lib/rutas-instalacion'
import {
  ID_SUBIDA_VALIDO, MAX_BYTES_AUDIO, MAX_SEGUNDOS_AUDIO, SEGUNDOS_TROZO, TAM_PARTE,
  esArchivoDeAudio, extensionDeAudio, formatoDuracion, partesDe, type EstadoAudio,
} from '../lib/audio-adjunto'

const ejecutar = promisify(execFile)

/** Transcribe un trozo de audio. Lanza un Error con mensaje para la persona si falla. */
export type Transcriptor = (audio: Blob, nombre: string, signal: AbortSignal) => Promise<{ text: string; provider?: string | null }>

interface EstadoInterno extends EstadoAudio { recibidas: number; total: number; ext: string; creado: string }

export class ErrorSubida extends Error {
  constructor(mensaje: string, readonly status = 400) { super(mensaje); this.name = 'ErrorSubida' }
}

const BINARIOS = (nombre: string) => [`/opt/homebrew/bin/${nombre}`, `/usr/local/bin/${nombre}`, `/usr/bin/${nombre}`].find(p => existsSync(p)) ?? null
export const herramientas = () => ({ ffmpeg: BINARIOS('ffmpeg'), ffprobe: BINARIOS('ffprobe') })

/** Dónde viven las subidas. Cliente: dentro de sus datos; aquí, el temporal del sistema (no es memoria, se borra). */
export function dirAudios(env: NodeJS.ProcessEnv = process.env): string {
  if (env.ARBRAIN_AUDIOS_DIR) return env.ARBRAIN_AUDIOS_DIR
  return esEdicionCliente(env) ? path.join(dirDatosWeb(env), 'audios') : path.join(tmpdir(), 'arbrain-audios')
}

/** Argumentos de ffmpeg para los trozos. Pura, para el test: sin shell, la ruta del audio va como argumento. */
export function argsTrozos(entrada: string, patronSalida: string, segundosTrozo = SEGUNDOS_TROZO): string[] {
  return ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-i', entrada, '-vn', '-ac', '1', '-ar', '16000',
    '-c:a', 'libmp3lame', '-b:a', '32k', '-f', 'segment', '-segment_time', String(segundosTrozo), '-reset_timestamps', '1', patronSalida]
}

/** Tipo MIME que el motor de voz entiende, para mandar el original sin pasar por ffmpeg. */
const MIME_DIRECTO: Record<string, string> = { m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', webm: 'audio/webm', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac' }
const MAX_DIRECTO = 24 * 1024 * 1024

const carpeta = (id: string, dir = dirAudios()) => path.join(dir, id)
const archivoEstado = (id: string, dir?: string) => path.join(carpeta(id, dir), 'estado.json')

async function leer(id: string, dir?: string): Promise<EstadoInterno | null> {
  try { return JSON.parse(await readFile(archivoEstado(id, dir), 'utf8')) as EstadoInterno } catch { return null }
}
async function guardar(id: string, e: EstadoInterno, dir?: string) {
  const destino = archivoEstado(id, dir), tmp = `${destino}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`
  await writeFile(tmp, JSON.stringify(e), { mode: 0o600 })
  await rename(tmp, destino)
}

/** Lo que ve el navegador (sin rutas ni contadores internos). */
export function estadoPublico(e: EstadoInterno): EstadoAudio {
  const { estado, nombre, bytes, segundos, trozos, hechos, texto, motor, error } = e
  return { estado, nombre, bytes, segundos, trozos, hechos, texto, motor, error }
}

/**
 * Estado de una subida. Con `transcribir`, una transcripción que ningún trabajo de este proceso está corriendo (el
 * proceso anterior murió a la mitad) se vuelve a encolar.
 */
export async function leerEstado(id: string, dir?: string, transcribir?: Transcriptor): Promise<EstadoAudio | null> {
  if (!ID_SUBIDA_VALIDO.test(id)) return null
  const e = await leer(id, dir)
  if (e?.estado === 'transcribiendo' && transcribir && !compartido().activos.has(id)) lanzar(id, transcribir, dir)
  return e ? estadoPublico(e) : null
}

async function limpiarViejas(dir: string, ahora = Date.now()) {
  const DOS_DIAS = 2 * 24 * 3600_000
  for (const n of await readdir(dir).catch(() => [] as string[])) {
    const ruta = path.join(dir, n)
    const s = await stat(ruta).catch(() => null)
    if (s?.isDirectory() && ahora - s.mtimeMs > DOS_DIAS) await rm(ruta, { recursive: true, force: true }).catch(() => {})
  }
}

// Una parte a la vez por subida (un reintento del teléfono no se cruza con la parte que aún se escribe).
const candados = new Map<string, Promise<unknown>>()
function enCandado<T>(id: string, f: () => Promise<T>): Promise<T> {
  const previo = candados.get(id) ?? Promise.resolve()
  const sigue = previo.catch(() => {}).then(f)
  candados.set(id, sigue)
  void sigue.finally(() => { if (candados.get(id) === sigue) candados.delete(id) }).catch(() => {})
  return sigue
}

export interface Parte { id: string; parte: number; total: number; bytes: number; nombre: string; tipo?: string }

/**
 * Guarda una parte. Idempotente: una parte que ya llegó (el teléfono reintenta porque perdió la respuesta) se
 * confirma sin volver a escribirse. Con la última, arranca la transcripción.
 */
export async function recibirParte(p: Parte, cuerpo: Uint8Array, transcribir: Transcriptor, dir = dirAudios()): Promise<EstadoAudio> {
  if (!ID_SUBIDA_VALIDO.test(p.id)) throw new ErrorSubida('Identificador de subida inválido.')
  const nombre = path.basename(p.nombre || '').slice(0, 200) || 'audio'
  if (!esArchivoDeAudio({ name: nombre, type: p.tipo })) throw new ErrorSubida(`«${nombre}» no es un audio que pueda transcribir.`, 415)
  if (!Number.isSafeInteger(p.bytes) || p.bytes <= 0 || p.bytes > MAX_BYTES_AUDIO) throw new ErrorSubida('El audio está vacío o pesa más de 400 MB.', 413)
  if (!Number.isSafeInteger(p.total) || p.total !== partesDe(p.bytes)) throw new ErrorSubida('Número de partes inválido.')
  if (!Number.isSafeInteger(p.parte) || p.parte < 0 || p.parte >= p.total) throw new ErrorSubida('Parte inválida.')
  if (cuerpo.byteLength === 0 || cuerpo.byteLength > TAM_PARTE) throw new ErrorSubida('Parte vacía o demasiado grande.', 413)
  return enCandado(p.id, async () => {
    let e = await leer(p.id, dir)
    if (p.parte === 0 && !e) {
      await mkdir(dir, { recursive: true, mode: 0o700 })
      void limpiarViejas(dir)
      await mkdir(carpeta(p.id, dir), { mode: 0o700 })
      const ext = extensionDeAudio(nombre) || 'audio'
      e = { estado: 'subiendo', nombre, bytes: p.bytes, recibidas: 0, total: p.total, ext, creado: new Date().toISOString() }
      await guardar(p.id, e, dir)
    }
    if (!e) throw new ErrorSubida('La subida no existe o expiró. Vuelve a adjuntar el audio.', 404)
    if (e.bytes !== p.bytes || e.total !== p.total) throw new ErrorSubida('La parte no corresponde a esta subida.', 409)
    if (p.parte < e.recibidas) return estadoPublico(e) // repetida: ya está
    if (p.parte > e.recibidas) throw new ErrorSubida(`Falta la parte ${e.recibidas + 1} antes de esta.`, 409)
    const original = path.join(carpeta(p.id, dir), `original.${e.ext}`)
    await appendFile(original, cuerpo, { mode: 0o600 })
    e.recibidas++
    if (e.recibidas === e.total) {
      const tam = (await stat(original)).size
      if (tam !== e.bytes) { e.estado = 'error'; e.error = 'El audio llegó incompleto. Vuelve a adjuntarlo.'; await guardar(p.id, e, dir); return estadoPublico(e) }
      e.estado = 'transcribiendo'; e.hechos = 0
      await guardar(p.id, e, dir)
      lanzar(p.id, transcribir, dir)
    } else await guardar(p.id, e, dir)
    return estadoPublico(e)
  })
}

// En globalThis: el desarrollo recarga el módulo y no debe olvidar qué corre ni abrir otra fila.
const g = globalThis as typeof globalThis & { __arbrainAudios?: { activos: Set<string>; fila: Promise<unknown> } }
const compartido = () => (g.__arbrainAudios ??= { activos: new Set<string>(), fila: Promise.resolve() })
function lanzar(id: string, transcribir: Transcriptor, dir?: string) {
  const c = compartido()
  c.activos.add(id)
  c.fila = c.fila.catch(() => {}).then(() => procesar(id, transcribir, dir)).catch(() => {}).finally(() => c.activos.delete(id))
}

async function duracion(ffprobe: string | null, archivo: string): Promise<number | null> {
  if (!ffprobe) return null
  try {
    const { stdout } = await ejecutar(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', archivo], { timeout: 60_000 })
    const s = Number.parseFloat(stdout.trim())
    return Number.isFinite(s) && s > 0 ? s : null
  } catch { return null }
}

/** Corre la transcripción de una subida completa. Exportada para el test (que la espera sin la fila). */
export async function procesar(id: string, transcribir: Transcriptor, dir = dirAudios(), bins = herramientas()): Promise<EstadoAudio> {
  const e = await leer(id, dir)
  if (!e) throw new ErrorSubida('La subida no existe.', 404)
  const base = carpeta(id, dir), original = path.join(base, `original.${e.ext}`)
  if (!existsSync(original)) { e.estado = 'error'; e.error = 'Se perdió el audio a media transcripción. Vuelve a adjuntarlo.'; await guardar(id, e, dir); return estadoPublico(e) }
  e.hechos = 0; e.trozos = 0
  // El audio y sus trozos no se guardan: el texto queda en estado.json (y se borra a los dos días). Se borran ANTES de
  // escribir el final, así quien lee «listo» ya no encuentra el audio.
  const limpiar = async () => {
    await rm(path.join(base, 'trozos'), { recursive: true, force: true }).catch(() => {})
    await rm(original, { force: true }).catch(() => {})
  }
  const fallar = async (mensaje: string) => { await limpiar(); e.estado = 'error'; e.error = mensaje; await guardar(id, e, dir); return estadoPublico(e) }
  const ac = new AbortController(), reloj = setTimeout(() => ac.abort(), 45 * 60_000)
  reloj.unref?.() // el reloj no mantiene vivo el proceso
  try {
    e.segundos = await duracion(bins.ffprobe, original)
    if (e.segundos && e.segundos > MAX_SEGUNDOS_AUDIO) return await fallar(`El audio dura ${formatoDuracion(e.segundos)}; el máximo es 4 horas. Pártelo antes de subirlo.`)
    let trozos: { archivo: string; tipo: string; nombre: string }[]
    if (bins.ffmpeg) {
      const dirTrozos = path.join(base, 'trozos')
      await rm(dirTrozos, { recursive: true, force: true }) // de un intento que murió a la mitad
      await mkdir(dirTrozos, { recursive: true })
      try {
        await ejecutar(bins.ffmpeg, argsTrozos(original, path.join(dirTrozos, 'trozo-%03d.mp3')), { timeout: 15 * 60_000 })
      } catch { return await fallar('No pude leer ese audio (¿el archivo está completo y es de voz?).') }
      trozos = (await readdir(dirTrozos)).filter(n => n.endsWith('.mp3')).sort().map(n => ({ archivo: path.join(dirTrozos, n), tipo: 'audio/mpeg', nombre: n }))
    } else {
      const tipo = MIME_DIRECTO[e.ext]
      if (!tipo || e.bytes > MAX_DIRECTO) return await fallar('Este equipo no tiene ffmpeg para partir el audio: súbelo en m4a, mp3, wav, webm u ogg de menos de 24 MB.')
      trozos = [{ archivo: original, tipo, nombre: `audio.${e.ext}` }]
    }
    if (!trozos.length) return await fallar('El audio no tiene sonido que transcribir.')
    e.trozos = trozos.length; e.hechos = 0
    await guardar(id, e, dir)
    const textos: string[] = []
    for (const t of trozos) {
      const audio = new Blob([new Uint8Array(await readFile(t.archivo))], { type: t.tipo })
      let r: { text: string; provider?: string | null } | null = null, ultimo: unknown = null
      for (let intento = 0; intento < 3 && !r; intento++) {
        try { r = await transcribir(audio, t.nombre, ac.signal) } catch (error) { ultimo = error; if (intento < 2) await new Promise(res => setTimeout(res, 2000 * (intento + 1))) }
      }
      if (!r) return await fallar(`No se pudo transcribir el trozo ${e.hechos + 1} de ${trozos.length}: ${ultimo instanceof Error ? ultimo.message : 'error del motor de voz'}`)
      if (r.text.trim()) textos.push(r.text.trim())
      e.motor = r.provider ?? e.motor ?? null
      e.hechos++
      await guardar(id, e, dir)
    }
    await limpiar()
    e.estado = 'listo'; e.texto = textos.join('\n\n')
    await guardar(id, e, dir)
    return estadoPublico(e)
  } catch (error) {
    return await fallar(error instanceof Error ? error.message : 'No se pudo transcribir el audio.')
  } finally {
    clearTimeout(reloj)
    await limpiar()
  }
}
