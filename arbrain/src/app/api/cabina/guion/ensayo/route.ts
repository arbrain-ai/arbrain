import path from 'node:path'
import { planningOwner, planningError, checkMutationOrigin } from '@/lib/planning/server'
import { ErrorDocumento, raices, resolverEnDisco } from '@/lib/cabina/documento-server'
import { destinoPermitido, soloLectura } from '@/features/cabina/documento/ruta'
import { abrirEnsayo, cerrarEnsayo, esNombreEnsayo, estadoEnsayo, EXT_AUDIO, MAX_ENSAYO, MAX_TROZO, seguirEnsayo } from '@/lib/cabina/guion-servidor'
import { rutaSensibleDirecto } from '@/lib/modo-directo/reglas'
import { directoPrendido, respuestaOculta } from '@/lib/modo-directo/servidor'
import { tr } from '@/shared/i18n'

// Ensayo grabado del guion (fase 4, 7 dic 2026). El audio se guarda junto al guion como `ensayo-AAAAMMDD-HHMMSS.<ext>`
// y se transcribe en segundo plano con stt_verbatim.py, siempre por `pesado voz --`; al terminar queda `<audio>.json`.
//
// Subida por trozos (el proxy de Next corta en silencio los cuerpos de más de 25 MB, next.config.ts): cuerpo crudo
// (application/octet-stream) de hasta 20 MB por petición, 200 MB en total.
//   POST ?ruta=<guion.md>&ext=m4a[&fin=1]                       primer trozo → { subida, recibidos }
//   POST ?ruta=<guion.md>&subida=<nombre>&offset=<bytes>[&fin=1] siguientes (un reintento del mismo trozo no duplica)
//   con fin=1 → { audio, estado: 'transcribiendo' }. Un audio de ≤ 20 MB va en una sola petición con fin=1.
//   GET ?audio=<ruta del ensayo> → { estado: 'transcribiendo' | 'listo' | 'error' | 'sin transcripcion', segmentos? }

export const runtime = 'nodejs'
const NO_CACHE = { 'Cache-Control': 'no-store' }

function fallo(error: unknown) {
  if (error instanceof ErrorDocumento) return Response.json({ error: error.message }, { status: error.status, headers: NO_CACHE })
  return planningError(error)
}

export async function POST(request: Request) {
  try {
    await planningOwner()
    checkMutationOrigin(request)
    const q = new URL(request.url).searchParams
    const ruta = q.get('ruta')
    if (!ruta) throw new ErrorDocumento(tr('Falta ruta.'))
    const doc = await resolverEnDisco(ruta)
    if ((rutaSensibleDirecto(ruta) || rutaSensibleDirecto(doc.real)) && await directoPrendido()) return respuestaOculta('Ese archivo')
    if (doc.tipo !== 'md') throw new ErrorDocumento(tr('El ensayo se guarda junto a un guion .md.'), 403)
    if (soloLectura(doc.real)) throw new ErrorDocumento(tr('Vive en un disco externo: se muestra, pero no se edita desde el panel.'), 403)
    const largo = Number(request.headers.get('content-length') ?? NaN)
    if (Number.isFinite(largo) && largo > MAX_TROZO) throw new ErrorDocumento(tr('Cada trozo del ensayo va de hasta 20 MB.'), 413)
    const trozo = new Uint8Array(await request.arrayBuffer())
    if (!trozo.byteLength) throw new ErrorDocumento(tr('El trozo llegó vacío.'))
    if (trozo.byteLength > MAX_TROZO) throw new ErrorDocumento(tr('Cada trozo del ensayo va de hasta 20 MB.'), 413)
    const carpeta = path.dirname(doc.real)
    const subida = q.get('subida')
    let nombre: string, recibidos: number
    if (!subida) {
      const ext = (q.get('ext') ?? '').toLowerCase().replace(/^\./, '')
      if (!EXT_AUDIO.includes(ext)) throw new ErrorDocumento(tr('Formato de audio no admitido.'), 415)
      const veto = destinoPermitido(path.join(carpeta, `ensayo.${ext}`), raices())
      if (veto) throw new ErrorDocumento(veto, 403)
      nombre = await abrirEnsayo(carpeta, ext, trozo)
      recibidos = trozo.byteLength
    } else {
      if (!esNombreEnsayo(subida)) throw new ErrorDocumento(tr('Subida desconocida.'), 400)
      const offset = Number(q.get('offset'))
      if (!Number.isInteger(offset) || offset < 0 || offset > MAX_ENSAYO) throw new ErrorDocumento(tr('Falta offset.'))
      const r = await seguirEnsayo(carpeta, subida, offset, trozo)
      if ('error' in r) return Response.json({ error: tr(r.error), recibidos: r.recibidos ?? null }, { status: 409, headers: NO_CACHE })
      nombre = subida
      recibidos = r.recibidos
    }
    if (q.get('fin') !== '1') return Response.json({ subida: nombre, recibidos }, { headers: NO_CACHE })
    const { audio } = await cerrarEnsayo(carpeta, nombre, raices().repo)
    return Response.json({ audio, recibidos, estado: 'transcribiendo' }, { headers: NO_CACHE })
  } catch (error) { return fallo(error) }
}

export async function GET(request: Request) {
  try {
    await planningOwner()
    const pedida = new URL(request.url).searchParams.get('audio')
    if (!pedida) throw new ErrorDocumento(tr('Falta audio.'))
    const doc = await resolverEnDisco(pedida)
    if ((rutaSensibleDirecto(pedida) || rutaSensibleDirecto(doc.real)) && await directoPrendido()) return respuestaOculta('Ese archivo')
    if (!esNombreEnsayo(path.basename(doc.real))) throw new ErrorDocumento(tr('Eso no es un ensayo grabado.'))
    return Response.json({ audio: doc.real, ...await estadoEnsayo(doc.real) }, { headers: NO_CACHE })
  } catch (error) { return fallo(error) }
}
