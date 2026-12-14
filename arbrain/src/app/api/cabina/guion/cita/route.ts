import { planningOwner, planningError } from '@/lib/planning/server'
import { raices } from '@/lib/cabina/documento-server'
import { buscarCitas } from '@/lib/cabina/guion-servidor'
import { directoPrendido, respuestaOculta } from '@/lib/modo-directo/servidor'
import { tr } from '@/shared/i18n'

// Citas textuales para el guion (fase 4, 7 dic 2026): busca la frase en el diario y en las estrellas del repo y devuelve
// la oración completa con su fuente (`ruta#línea`) y fecha. Nunca parafrasea. El diario es privado: en directo no sale.

export const runtime = 'nodejs'
const NO_CACHE = { 'Cache-Control': 'no-store' }

export async function GET(request: Request) {
  try {
    await planningOwner()
    const q = (new URL(request.url).searchParams.get('q') ?? '').trim()
    if (q.length < 3 || q.length > 200) return Response.json({ error: tr('La búsqueda va de 3 a 200 caracteres.') }, { status: 400, headers: NO_CACHE })
    if (await directoPrendido()) return respuestaOculta('El diario')
    return Response.json({ citas: await buscarCitas(q, raices().repo) }, { headers: NO_CACHE })
  } catch (error) { return planningError(error) }
}
