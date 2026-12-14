import path from 'node:path'
import { planningOwner, planningError } from '@/lib/planning/server'
import { ErrorDocumento, leerTexto, resolverEnDisco } from '@/lib/cabina/documento-server'
import { mdADocx } from '@/features/cabina/documento/notion/exportar-docx'
import { rutaSensibleDirecto } from '@/lib/modo-directo/reglas'
import { directoPrendido, respuestaOculta } from '@/lib/modo-directo/servidor'
import { tr } from '@/shared/i18n'

// Exportar un .md (fase 3, 7 dic 2026): `formato=docx` arma un .docx en el servidor (notion/exportar-docx.ts, sin
// dependencias nuevas). PDF no pasa por aquí: lo imprime la interfaz con window.print. Mismas guardas que el GET del documento.

export const runtime = 'nodejs'
const NO_CACHE = { 'Cache-Control': 'no-store' }
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

export async function GET(request: Request) {
  try {
    await planningOwner()
    const q = new URL(request.url).searchParams
    const pedida = q.get('ruta')
    if (!pedida) throw new ErrorDocumento(tr('Falta ruta.'))
    const formato = q.get('formato') ?? 'docx'
    if (formato !== 'docx') throw new ErrorDocumento(tr('Solo se exporta a .docx desde el servidor; el PDF se imprime desde el panel.'))
    const doc = await resolverEnDisco(pedida)
    if ((rutaSensibleDirecto(pedida) || rutaSensibleDirecto(doc.real)) && await directoPrendido()) return respuestaOculta('Ese archivo')
    if (doc.tipo !== 'md' && doc.tipo !== 'txt') throw new ErrorDocumento(tr('Solo se exportan .md y .txt.'))
    const { texto } = await leerTexto(doc.real)
    const base = path.basename(doc.real).replace(/\.(md|txt)$/i, '')
    const bytes = mdADocx(texto, base)
    const ascii = `${base.normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/["\\]/g, '') || 'documento'}.docx`
    return new Response(Buffer.from(bytes), {
      headers: { ...NO_CACHE, 'Content-Type': DOCX, 'Content-Length': String(bytes.byteLength), 'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(`${base}.docx`)}` },
    })
  } catch (error) {
    if (error instanceof ErrorDocumento) return Response.json({ error: error.message }, { status: error.status, headers: NO_CACHE })
    return planningError(error)
  }
}
