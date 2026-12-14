/**
 * Servidor del guion (fase 4, 7 dic 2026): retención de YouTube, transcripts propios, ensayos grabados y citas textuales.
 * Todo con execFile/spawn y argumentos (nunca shell), con el PATH completo de procesos.ts. Sin `server-only`: lo prueban
 * en node con carpetas de juguete. Lo consumen las rutas de /api/cabina/guion/*.
 */
import { spawn } from 'node:child_process'
import { existsSync, openSync, closeSync } from 'node:fs'
import { appendFile, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { segmentosDe, segmentosDePalabras, type Segmento } from '@/features/cabina/documento/notion/guion/alinear'
import { fechaDeRuta, fraseCon } from '@/features/cabina/documento/notion/guion/fuentes'
import { binario, correr, entornoHijo } from './procesos'

export const esIdVideo = (id: string) => /^[A-Za-z0-9_-]{11}$/.test(id)

// ── Retención ───────────────────────────────────────────────────────────────────────────────────────────────────

export interface Retencion { puntos: { ratio: number; retencion: number }[]; leidoEn: string; hasta?: string }
const retenciones = new Map<string, { hasta: number; p: Promise<Retencion | null> }>()
const TTL_RETENCION = 10 * 60_000, TTL_FALLO = 60_000

/** El script de analíticas: el de este checkout si ya trae `--curva`, si no el del repo vivo. */
export function scriptAnaliticas(repo: string): string {
  const aqui = path.join(process.cwd(), 'server/scripts/analytics/youtube_analytics_sync.py')
  return existsSync(aqui) ? aqui : path.join(repo, 'arbrain/server/scripts/analytics/youtube_analytics_sync.py')
}

/** La última línea JSON de una salida (el script puede imprimir avisos antes). */
export function ultimaJson(salida: string): unknown {
  const ls = salida.trim().split('\n').reverse()
  for (const l of ls) { const t = l.trim(); if (t.startsWith('{')) { try { return JSON.parse(t) } catch { /* sigue */ } } }
  return null
}

/** Curva completa (`youtube_analytics_sync.py --curva`), cacheada 10 min (los fallos, 1 min). null = sin dato. */
export function retencion(id: string, repo: string, ahora = Date.now()): Promise<Retencion | null> {
  if (!esIdVideo(id)) return Promise.resolve(null)
  const c = retenciones.get(id)
  if (c && c.hasta > ahora) return c.p
  const p = correr('python3', [scriptAnaliticas(repo), '--curva', id], { timeout: 90_000, env: { BUSINESS_OS_ROOT: repo } }).then(r => {
    const j = ultimaJson(r.stdout) as { puntos?: { ratio: number; retencion: number }[]; leidoEn?: string; hasta?: string; error?: string } | null
    if (r.codigo !== 0 || !j || j.error || !Array.isArray(j.puntos) || !j.puntos.length) return null
    const puntos = j.puntos.filter(x => Number.isFinite(x?.ratio) && Number.isFinite(x?.retencion)).map(x => ({ ratio: x.ratio, retencion: x.retencion }))
    return puntos.length ? { puntos, leidoEn: j.leidoEn ?? new Date().toISOString(), ...(j.hasta ? { hasta: j.hasta } : {}) } : null
  })
  if (retenciones.size > 200) retenciones.clear()
  retenciones.set(id, { hasta: ahora + TTL_RETENCION, p })
  p.then(v => { if (!v) retenciones.set(id, { hasta: ahora + TTL_FALLO, p }) })
  return p
}

// ── Transcript propio ───────────────────────────────────────────────────────────────────────────────────────────

/** Dónde viven los transcripts de los videos del canal (el primero gana). */
export const CARPETAS_TRANSCRIPT = ['negocio/remodelacion/evidencia-imperio/canal-youtube/transcripts', 'contenido/youtube/videos', 'contenido/youtube/intel']

/** Busca `*<id>*.{md,json,srt,vtt}` en las carpetas del canal. null si no hay. */
export async function transcriptPropio(id: string, repo: string): Promise<{ fuente: string; segmentos: Segmento[] } | null> {
  if (!esIdVideo(id)) return null
  for (const rel of CARPETAS_TRANSCRIPT) {
    const dir = path.join(repo, rel)
    if (!existsSync(dir)) continue
    const r = await correr('rg', ['--files', '-g', `*${id}*.md`, '-g', `*${id}*.json`, '-g', `*${id}*.srt`, '-g', `*${id}*.vtt`, '.'], { cwd: dir, timeout: 15000 })
    const archivos = r.stdout.split('\n').filter(Boolean).map(f => path.resolve(dir, f)).sort((a, b) => a.length - b.length)
    for (const f of archivos) {
      const segmentos = segmentosDe(f, await readFile(f, 'utf8').catch(() => ''))
      if (segmentos.length) return { fuente: f, segmentos }
    }
  }
  return null
}

// ── Ensayo grabado ──────────────────────────────────────────────────────────────────────────────────────────────

export const EXT_AUDIO = ['m4a', 'mp3', 'wav', 'webm', 'ogg', 'aac', 'flac', 'caf', 'mp4', 'mov']
export const MAX_ENSAYO = 200 * 1024 * 1024
export const MAX_TROZO = 20 * 1024 * 1024
const NOMBRE_ENSAYO = new RegExp(`^ensayo-\\d{8}-\\d{6}(?:-\\d+)?\\.(?:${EXT_AUDIO.join('|')})$`)
export const esNombreEnsayo = (n: string) => NOMBRE_ENSAYO.test(n)

const dos = (n: number) => String(n).padStart(2, '0')
export const sello = (d = new Date()) => `${d.getFullYear()}${dos(d.getMonth() + 1)}${dos(d.getDate())}-${dos(d.getHours())}${dos(d.getMinutes())}${dos(d.getSeconds())}`

/** Primer trozo: crea `ensayo-AAAAMMDD-HHMMSS.<ext>.parcial` sin pisar nada. Devuelve el nombre final. */
export async function abrirEnsayo(carpeta: string, ext: string, trozo: Uint8Array, ahora = new Date()): Promise<string> {
  for (let n = 1; n <= 50; n++) {
    const nombre = `ensayo-${sello(ahora)}${n > 1 ? `-${n}` : ''}.${ext}`
    if (existsSync(path.join(carpeta, nombre))) continue
    try { await writeFile(path.join(carpeta, `${nombre}.parcial`), trozo, { flag: 'wx' }); return nombre }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e }
  }
  throw new Error('No encontré un nombre libre para el ensayo.')
}

/** Trozo siguiente: solo si `offset` es lo que ya hay (reintentos idempotentes) y sin pasar del tope. Devuelve bytes recibidos. */
export async function seguirEnsayo(carpeta: string, nombre: string, offset: number, trozo: Uint8Array): Promise<{ recibidos: number } | { error: string; recibidos?: number }> {
  const parcial = path.join(carpeta, `${nombre}.parcial`)
  const info = await stat(parcial).catch(() => null)
  if (!info) return { error: 'No hay una subida abierta con ese nombre.' }
  if (offset + trozo.byteLength === info.size) return { recibidos: info.size }       // reintento del mismo trozo
  if (offset !== info.size) return { error: 'El trozo no sigue a lo recibido.', recibidos: info.size }
  if (info.size + trozo.byteLength > MAX_ENSAYO) return { error: 'El ensayo pesa más de 200 MB.', recibidos: info.size }
  await appendFile(parcial, trozo)
  return { recibidos: info.size + trozo.byteLength }
}

/** Ruta del estado y del transcript de un ensayo. */
export const archivosEnsayo = (audio: string) => ({ estado: `${audio}.estado.json`, json: `${audio}.json` })

export interface EstadoEnsayo { estado: 'transcribiendo' | 'listo' | 'error' | 'sin transcripcion'; inicio?: string; segmentos?: Segmento[]; error?: string }

/** El script de transcripción (stt_verbatim.py de edicion-de-video). */
export const scriptStt = (repo: string) => path.join(repo, '.claude/skills/edicion-de-video/scripts/stt_verbatim.py')

/**
 * Cierra la subida y lanza la transcripción en segundo plano, SIEMPRE por la fila del trabajo pesado
 * (`pesado voz -- python3 stt_verbatim.py <audio> -o <audio>.json`). No espera: el estado se lee con `estadoEnsayo`.
 * `lanzar` se puede sustituir en pruebas.
 */
export async function cerrarEnsayo(carpeta: string, nombre: string, repo: string, lanzar: (bin: string, args: string[], log: string) => number | undefined = lanzarSuelto): Promise<{ audio: string }> {
  const audio = path.join(carpeta, nombre)
  await rename(path.join(carpeta, `${nombre}.parcial`), audio)
  const { estado, json } = archivosEnsayo(audio)
  const log = path.join(tmpdir(), `arbrain-ensayo-${nombre}.log`)
  const args = ['voz', '--etiqueta', 'ensayo', '--', binario('python3'), scriptStt(repo), audio, '-o', json, '--sin-vocabulario-sflow']
  const pid = lanzar(binario('pesado'), args, log)
  await writeFile(estado, JSON.stringify({ estado: 'transcribiendo', pid: pid ?? null, inicio: new Date().toISOString() }))
  return { audio }
}

function lanzarSuelto(bin: string, args: string[], log: string): number | undefined {
  const fd = openSync(log, 'a')
  try {
    const hijo = spawn(bin, args, { detached: true, stdio: ['ignore', fd, fd], env: entornoHijo() })
    const audio = args[args.indexOf('-o') - 1]
    hijo.on('exit', codigo => { void marcarFin(audio, codigo ?? -1) })
    hijo.on('error', () => { void marcarFin(audio, -1) })
    hijo.unref()
    return hijo.pid
  } finally { closeSync(fd) }
}

async function marcarFin(audio: string, codigo: number) {
  const { estado } = archivosEnsayo(audio)
  const previo = JSON.parse(await readFile(estado, 'utf8').catch(() => '{}')) as Record<string, unknown>
  await writeFile(estado, JSON.stringify({ ...previo, estado: codigo === 0 ? 'listo' : 'error', codigo, fin: new Date().toISOString() })).catch(() => {})
}

const vivo = (pid: unknown) => { if (typeof pid !== 'number' || pid <= 0) return false; try { process.kill(pid, 0); return true } catch { return false } }

/** Estado de un ensayo: transcribiendo (el proceso vive), listo (con segmentos), error o sin transcripción. */
export async function estadoEnsayo(audio: string): Promise<EstadoEnsayo> {
  const { estado, json } = archivosEnsayo(audio)
  const marca = JSON.parse(await readFile(estado, 'utf8').catch(() => 'null')) as { estado?: string; pid?: number; inicio?: string } | null
  if (marca?.estado === 'transcribiendo' && vivo(marca.pid)) return { estado: 'transcribiendo', inicio: marca.inicio }
  const d = JSON.parse(await readFile(json, 'utf8').catch(() => 'null')) as { words?: { text: string; start: number; end: number }[] } | null
  if (d && Array.isArray(d.words) && d.words.length) return { estado: 'listo', ...(marca?.inicio ? { inicio: marca.inicio } : {}), segmentos: segmentosDePalabras(d.words) }
  if (marca) return { estado: 'error', inicio: marca.inicio, error: 'La transcripción no terminó.' }
  return { estado: 'sin transcripcion' }
}

// ── Citas textuales ─────────────────────────────────────────────────────────────────────────────────────────────

export interface Cita { texto: string; fuente: string; fecha: string | null }
export const CARPETAS_CITA = ['.claude/diario', '.claude/memory/estrella']

/** Busca `q` textual (sin distinguir mayúsculas) en el diario y las estrellas. Máx. `max`, las más recientes primero. */
export async function buscarCitas(q: string, repo: string, max = 10): Promise<Cita[]> {
  const dirs = CARPETAS_CITA.filter(d => existsSync(path.join(repo, d)))
  if (!dirs.length || !q.trim()) return []
  const r = await correr('rg', ['--json', '-i', '--fixed-strings', '-g', '*.md', '-m', '3', '--max-columns', '2000', '-e', q, ...dirs], { cwd: repo, timeout: 15000, maxBuffer: 16_000_000 })
  const out: Cita[] = []
  const vistas = new Set<string>()
  for (const l of r.stdout.split('\n')) {
    if (!l.startsWith('{"type":"match"')) continue
    try {
      const j = JSON.parse(l) as { data: { path: { text?: string }; lines: { text?: string }; line_number: number } }
      const rel = j.data.path.text, linea = j.data.lines.text
      if (!rel || linea == null) continue
      const texto = fraseCon(linea.replace(/\r?\n$/, ''), q)
      if (!texto || vistas.has(texto)) continue
      vistas.add(texto)
      out.push({ texto, fuente: `${rel.replace(/^\.\//, '')}#${j.data.line_number}`, fecha: fechaDeRuta(rel) })
    } catch { /* línea parcial */ }
  }
  return out.sort((a, b) => (b.fecha ?? '').localeCompare(a.fecha ?? '')).slice(0, max)
}
