import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { requireChatPrincipal, chatAccessResponse } from '@/lib/chat-access'
import { resolverRuta, TIPOS_MUNDO } from '@/lib/mundo/datos'

// El modelo del mundo (2 dic 2026, obra docs/builds/2026-12-02-modelo-del-mundo): los datos abiertos del planeta
// (relieve, costas, ríos, lagos, fronteras de hoy e históricas, ciudades, glifos) viven FUERA de git, en el disco del
// Studio, y se sirven de aquí tal cual:
//   GET /api/mundo/<ruta relativa dentro de DIR_MUNDO>     p. ej. /api/mundo/manifiesto.json, /api/mundo/dem/3/4/2.png
// DIR_MUNDO = ARBRAIN_MUNDO_DIR o ~/.local/share/arbrain/mundo. Lo llena arbrain/scripts/mundo/ (reproducible).
// Solo lectura, solo extensiones de datos, nunca sale de la carpeta. Contrato: docs/builds/2026-12-02-modelo-del-mundo/CONTRATO.md.

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const NOCACHE = { 'Cache-Control': 'no-store' }

// La sesión se verifica una vez y se recuerda 60 s por cookie: un globo pide cientos de teselas por vuelo.
const verificadas = new Map<string, number>()
async function exigirSesion(request: Request): Promise<Response | null> {
  const cookie = request.headers.get('cookie') ?? ''
  const llave = cookie ? createHash('sha256').update(cookie).digest('hex') : ''
  if (llave && (verificadas.get(llave) ?? 0) > Date.now()) return null
  try { await requireChatPrincipal() } catch (error) { return chatAccessResponse(error) }
  if (llave) { if (verificadas.size > 64) verificadas.clear(); verificadas.set(llave, Date.now() + 60_000) }
  return null
}

export async function GET(request: Request, { params }: { params: Promise<{ ruta: string[] }> }) {
  const no = await exigirSesion(request)
  if (no) return no
  const { ruta } = await params
  const archivo = resolverRuta((ruta ?? []).map(p => decodeURIComponent(p)))
  if (!archivo) return Response.json({ error: 'Ruta inválida.' }, { status: 400, headers: NOCACHE })
  try {
    const info = await stat(archivo)
    if (!info.isFile()) throw new Error('no es archivo')
    const etag = `"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`
    if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: { ETag: etag } })
    const bytes = await readFile(archivo)
    const ext = path.extname(archivo).toLowerCase()
    // El manifiesto se revalida siempre (cambia al regenerar); lo demás es inmutable dentro de su versión.
    const cache = ext === '.json' && path.basename(archivo) === 'manifiesto.json' ? 'private, no-cache' : 'private, max-age=604800'
    return new Response(new Uint8Array(bytes), {
      headers: { 'Content-Type': TIPOS_MUNDO[ext], 'Cache-Control': cache, ETag: etag, 'X-Content-Type-Options': 'nosniff', 'Content-Length': String(bytes.length) },
    })
  } catch {
    // Una tesela que no existe (mar abierto en un nivel profundo, nivel no descargado) es 404 normal: MapLibre lo tolera.
    return new Response(null, { status: 404, headers: NOCACHE })
  }
}
