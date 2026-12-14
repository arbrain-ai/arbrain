import { planningOwner, planningError } from '@/lib/planning/server'
import { ErrorDocumento, resolverEnDisco } from '@/lib/cabina/documento-server'
import { entrantes, salientes } from '@/lib/cabina/documento-enlaces'
import { rutaSensibleDirecto } from '@/lib/modo-directo/reglas'
import { directoPrendido, respuestaOculta } from '@/lib/modo-directo/servidor'
import { tr } from '@/shared/i18n'

// Enlaces [[nota]] de un .md (fase 3, 7 dic 2026): salientes resueltos estilo Obsidian (carpeta del documento, luego el
// repo que lo contiene) y entrantes (máx. 50). Mismas guardas que el GET del documento: dueño, ruta permitida, modo directo.

export const runtime = 'nodejs'
const NO_CACHE = { 'Cache-Control': 'no-store' }

export async function GET(request: Request) {
  try {
    await planningOwner()
    const pedida = new URL(request.url).searchParams.get('ruta')
    if (!pedida) throw new ErrorDocumento(tr('Falta ruta.'))
    const doc = await resolverEnDisco(pedida)
    if ((rutaSensibleDirecto(pedida) || rutaSensibleDirecto(doc.real)) && await directoPrendido()) return respuestaOculta('Ese archivo')
    if (doc.tipo !== 'md') throw new ErrorDocumento(tr('Los enlaces son de un .md.'))
    const [sal, ent] = await Promise.all([salientes(doc.real), entrantes(doc.real)])
    // Un destino o un entrante fuera de lo que el visor abre no se muestra (p. ej. un .md sensible en directo).
    const directo = await directoPrendido()
    const visible = (r: string) => !(directo && rutaSensibleDirecto(r))
    return Response.json({
      salientes: sal.map(s => ({ texto: s.texto, destino: s.destino && visible(s.destino) ? s.destino : null })),
      entrantes: ent.filter(e => visible(e.ruta)),
    }, { headers: NO_CACHE })
  } catch (error) {
    if (error instanceof ErrorDocumento) return Response.json({ error: error.message }, { status: error.status, headers: NO_CACHE })
    return planningError(error)
  }
}
