import { planningOwner, planningError } from '@/lib/planning/server'
import { ErrorDocumento, historialGit, resolverEnDisco } from '@/lib/cabina/documento-server'
import { rutaSensibleDirecto } from '@/lib/modo-directo/reglas'
import { directoPrendido, respuestaOculta } from '@/lib/modo-directo/servidor'
import { tr } from '@/shared/i18n'

// Historial de un documento por git (7 dic 2026): los últimos 50 commits que lo tocaron (`git log --follow`, en el
// repo que lo contenga). Para ver una versión: GET /api/cabina/documento?ruta=…&comparar=<sha>. Mismas guardas que el GET.

export const runtime = 'nodejs'
const NO_CACHE = { 'Cache-Control': 'no-store' }

export async function GET(request: Request) {
  try {
    await planningOwner()
    const pedida = new URL(request.url).searchParams.get('ruta')
    if (!pedida) throw new ErrorDocumento(tr('Falta ruta.'))
    const doc = await resolverEnDisco(pedida)
    if ((rutaSensibleDirecto(pedida) || rutaSensibleDirecto(doc.real)) && await directoPrendido()) return respuestaOculta('Ese archivo')
    if (doc.tipo === 'carpeta') throw new ErrorDocumento(tr('El historial es de un archivo, no de una carpeta.'))
    return Response.json({ commits: await historialGit(doc.real, 50) }, { headers: NO_CACHE })
  } catch (error) {
    if (error instanceof ErrorDocumento) return Response.json({ error: error.message }, { status: error.status, headers: NO_CACHE })
    return planningError(error)
  }
}
