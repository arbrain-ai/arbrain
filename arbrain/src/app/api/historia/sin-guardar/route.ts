import { planningOwner } from '@/lib/planning/server'
import { esEdicionCliente } from '@/lib/edicion'
import { leerDiffSinGuardar, leerSinGuardar } from '@/features/historia/servidor'
import { raizHistoria } from '@/features/historia/raiz'
import { respuestaError } from '@/features/historia/respuesta'

// Taller › Historia › «Sin guardar» (24 nov 2026). Solo lee: aquí no hay nada que guarde, suba ni descarte.
//  · GET /api/historia/sin-guardar             lo que está sin guardar en tu cerebro principal, por parte, y cómo va contra la nube.
//  · GET /api/historia/sin-guardar?ruta=<arch>  el cambio de ese archivo contra lo último guardado (memorias y skills legibles).
// La lista se recuerda 10 s: el Taller y el reloj de la vista no le preguntan dos veces a git.

export const runtime = 'nodejs'
const NO_CACHE = { 'Cache-Control': 'no-store' }
const VIDA_MS = 10_000
let memo: { raiz: string; en: number; datos: ReturnType<typeof leerSinGuardar> } | null = null

export async function GET(request: Request) {
  try {
    await planningOwner()
    if (esEdicionCliente()) return Response.json({ error: 'No disponible en esta edición.' }, { status: 404, headers: NO_CACHE })
    const q = new URL(request.url).searchParams
    const raiz = await raizHistoria()
    const ruta = q.get('ruta')
    if (ruta) return Response.json(await leerDiffSinGuardar(raiz, ruta), { headers: NO_CACHE })
    if (q.get('fresco') === '1' || !memo || memo.raiz !== raiz || Date.now() - memo.en > VIDA_MS) {
      const datos = leerSinGuardar(raiz)
      memo = { raiz, en: Date.now(), datos }
      datos.catch(() => { memo = null })
    }
    return Response.json(await memo.datos, { headers: NO_CACHE })
  } catch (error) { return respuestaError(error) }
}
