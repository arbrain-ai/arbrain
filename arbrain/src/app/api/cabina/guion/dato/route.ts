import { planningError, planningOwner } from '@/lib/planning/server'
import { esEdicionCliente } from '@/lib/edicion'
import { estadoDirecto } from '@/lib/modo-directo/servidor'
import { panelNegocioEncendido } from '@/features/negocio/embudo'
import { consultaEn, esDinero, esVentana } from '@/features/bi/catalogo'
import { catalogoVigente, ejecutar, raizCerebro } from '@/features/bi/servidor'
import { valorDeDatos } from '@/features/cabina/documento/notion/guion/fuentes'

// Un dato del negocio para el guion (fase 4, 7 dic 2026): corre UNA consulta del catálogo del BI (las mismas guardas que
// /api/bi/consulta) y la reduce a un número con su unidad y su fecha de lectura. Sin dato, simulado o fuera del catálogo:
// { error: 'sin dato' }. Nunca inventa.

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
const NO_CACHE = { 'Cache-Control': 'private, no-store' }
const SIN_DATO = () => Response.json({ error: 'sin dato' }, { headers: NO_CACHE })

export async function GET(request: Request) {
  if (!panelNegocioEncendido()) return SIN_DATO()
  try {
    await planningOwner()
    const q = new URL(request.url).searchParams
    const id = q.get('id') ?? '', ventana = Number(q.get('ventana') ?? 30)
    const raiz = raizCerebro()
    const c = consultaEn((await catalogoVigente(raiz)).catalogo, id)
    if (!c || !esVentana(ventana) || !c.ventanas.includes(ventana) || c.conectada === false) return SIN_DATO()
    if (esDinero(c) && !esEdicionCliente() && (await estadoDirecto()).prendido) return Response.json({ error: 'sin dato', ocultoPorDirecto: true }, { status: 423, headers: NO_CACHE })
    const r = await ejecutar(id, ventana, raiz).catch(() => null)
    if (!r || r.simulado) return SIN_DATO()
    // Un promedio o un saldo no se suman (misma regla que la lectura del panel, features/bi/modelo.ts).
    const acumulable = c.unidad !== 'suscripciones' && c.id !== 'mrr' && c.id !== 'ticket-promedio'
    const v = valorDeDatos(r.datos, ventana, acumulable)
    if (!v) return SIN_DATO()
    return Response.json({ valor: v.valor, unidad: c.unidad, ...(c.moneda ? { moneda: c.moneda } : {}), como: v.como, ventana, consulta: c.nombre, fuente: c.fuente, fecha: r.leidoEn, hasta: r.hasta ?? v.hasta ?? null }, { headers: NO_CACHE })
  } catch (error) {
    if (error instanceof Error && !('status' in error)) return SIN_DATO()
    return planningError(error)
  }
}
