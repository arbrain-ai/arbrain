import { requireChatPrincipal, chatAccessResponse } from '@/lib/chat-access'
import { leerMarcador } from '@/features/mundo/marcador/servidor'

// El marcador del modelo del mundo (etapa 2, 2 dic 2026; CONTRATO etapa 2 §4): las 14 preguntas de la fase 1 con las tres
// apuestas, lo resuelto (RESOLUCIONES.csv), el Brier por condición y la prueba del sello verificada con git en esta lectura.
//   GET /api/mundo-marcador
// Solo lectura del laboratorio (ARBRAIN_MUNDO_LAB). Solo el dueño; la edición del alumno no la tiene (lib/edicion.ts).

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const NOCACHE = { 'Cache-Control': 'no-store' }

export async function GET() {
  try {
    const principal = await requireChatPrincipal()
    if (!principal.owner) return Response.json({ error: 'Forbidden' }, { status: 403, headers: NOCACHE })
  } catch (error) { return chatAccessResponse(error) }
  try {
    return Response.json(await leerMarcador(), { headers: NOCACHE })
  } catch (error) {
    return Response.json({ error: `No pude leer el marcador: ${error instanceof Error ? error.message : 'error desconocido'}` }, { status: 500, headers: NOCACHE })
  }
}
