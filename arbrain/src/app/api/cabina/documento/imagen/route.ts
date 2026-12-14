import path from 'node:path'
import { writeFile } from 'node:fs/promises'
import { planningOwner, planningError, checkMutationOrigin } from '@/lib/planning/server'
import { ErrorDocumento, raices, resolverEnDisco } from '@/lib/cabina/documento-server'
import { destinoPermitido, soloLectura } from '@/features/cabina/documento/ruta'
import { rutaSensibleDirecto } from '@/lib/modo-directo/reglas'
import { directoPrendido, respuestaOculta } from '@/lib/modo-directo/servidor'
import { tr } from '@/shared/i18n'

// Pegar o arrastrar una imagen en el editor de .md (7 dic 2026): se guarda junto al .md como `pegada-AAAAMMDD-HHMMSS.ext`
// (sin pisar nada) y el editor escribe la ruta relativa. Mismas guardas que el PUT del documento: dueño, origen,
// modo directo, solo .md editable fuera de discos externos y dentro de lo que el visor permite.

export const runtime = 'nodejs'
const NO_CACHE = { 'Cache-Control': 'no-store' }
const MAX_BYTES = 15 * 1024 * 1024
const TIPOS: Record<string, { ext: string; firma: (b: Buffer) => boolean }> = {
  'image/png': { ext: 'png', firma: b => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/jpeg': { ext: 'jpg', firma: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/webp': { ext: 'webp', firma: b => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  'image/gif': { ext: 'gif', firma: b => b.subarray(0, 4).toString('latin1') === 'GIF8' },
}

function fallo(error: unknown) {
  if (error instanceof ErrorDocumento) return Response.json({ error: error.message }, { status: error.status, headers: NO_CACHE })
  return planningError(error)
}

const dos = (n: number) => String(n).padStart(2, '0')
function sello(d = new Date()) {
  return `${d.getFullYear()}${dos(d.getMonth() + 1)}${dos(d.getDate())}-${dos(d.getHours())}${dos(d.getMinutes())}${dos(d.getSeconds())}`
}

export async function POST(request: Request) {
  try {
    await planningOwner()
    checkMutationOrigin(request)
    const body = await request.json().catch(() => null) as { ruta?: unknown; nombre?: unknown; datos?: unknown; tipo?: unknown } | null
    if (!body || typeof body.ruta !== 'string' || typeof body.datos !== 'string' || typeof body.tipo !== 'string') throw new ErrorDocumento(tr('Se espera { ruta, datos, tipo }.'))
    const tipo = TIPOS[body.tipo]
    if (!tipo) throw new ErrorDocumento(tr('Solo se pegan imágenes PNG, JPEG, WebP o GIF.'), 415)
    const doc = await resolverEnDisco(body.ruta)
    if ((rutaSensibleDirecto(body.ruta) || rutaSensibleDirecto(doc.real)) && await directoPrendido()) return respuestaOculta('Ese archivo')
    if (doc.tipo !== 'md') throw new ErrorDocumento(tr('Las imágenes solo se pegan en un .md.'), 403)
    if (soloLectura(doc.real)) throw new ErrorDocumento(tr('Vive en un disco externo: se muestra, pero no se edita desde el panel.'), 403)
    const base64 = body.datos.replace(/^data:[^,]*,/, '')
    if (base64.length > Math.ceil(MAX_BYTES / 3) * 4 + 4) throw new ErrorDocumento(tr('La imagen pesa más de 15 MB.'), 413)
    const bytes = Buffer.from(base64, 'base64')
    if (!bytes.length || bytes.length > MAX_BYTES) throw new ErrorDocumento(tr('La imagen está vacía o pesa más de 15 MB.'), 413)
    if (!tipo.firma(bytes)) throw new ErrorDocumento(tr('El contenido no corresponde al tipo de imagen.'), 415)
    const carpeta = path.dirname(doc.real)
    const r = raices()
    const raiz = `pegada-${sello()}`
    for (let n = 1; n <= 50; n++) {
      const nombre = `${raiz}${n > 1 ? `-${n}` : ''}.${tipo.ext}`
      const destino = path.join(carpeta, nombre)
      const veto = destinoPermitido(destino, r)
      if (veto) throw new ErrorDocumento(veto, 403)
      try {
        await writeFile(destino, bytes, { flag: 'wx' })
        return Response.json({ relativa: nombre }, { headers: NO_CACHE })
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
      }
    }
    throw new ErrorDocumento(tr('No encontré un nombre libre para la imagen.'), 409)
  } catch (error) { return fallo(error) }
}
