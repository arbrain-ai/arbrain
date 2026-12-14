import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { planningOwner, planningError } from '@/lib/planning/server'
import { raicesCerebro, raizCerebro } from '@/lib/raiz-cerebro'
import { esEdicionCliente } from '@/lib/edicion'
import { panelNegocioEncendido } from '@/features/negocio/embudo'
import { leerCampos, RUTA_CAMPOS } from '@/features/sistema-nervioso/campos'
import { leerArbol, leerOferta, leerPanel, RUTA_OFERTA, RUTA_PANEL, type CampoArbol, type Panel, type RespuestaPanel } from '@/features/panel-cerebro/modelo'

// El panel del cerebro (30 nov 2026). Solo lectura: lo que el dueño escribió de su negocio (`mi-negocio/panel-cerebro.json`),
// el árbol y los campos del conocimiento (`user/campos-del-conocimiento.json`) y los once campos de la oferta
// (`mi-negocio/02-oferta.md`). Las cifras vivas NO pasan por aquí: cada pieza las lee de su fuente de siempre.
// Solo de la instalación original: en la copia del alumno responde { activo: false } y Tu negocio sigue siendo El pulso.

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const NOCACHE = { 'Cache-Control': 'no-store' }

async function leerConFecha(ruta: string): Promise<{ texto: string; en: string } | null> {
  try {
    const [texto, s] = await Promise.all([readFile(ruta, 'utf8'), stat(ruta)])
    return { texto, en: s.mtime.toISOString() }
  } catch { return null }
}

export async function GET() {
  if (!panelNegocioEncendido() || esEdicionCliente()) return Response.json({ activo: false } satisfies RespuestaPanel, { headers: NOCACHE })
  try {
    await planningOwner()
    const errores: string[] = []
    // La primera raíz que lo tenga (la del cerebro primero; en una copia de trabajo, también la suya). ARBRAIN_PANEL_RAIZ
    // antepone otra (probar una copia de trabajo contra el cerebro real sin escribir en él).
    const raices = [...new Set([process.env.ARBRAIN_PANEL_RAIZ?.trim(), raizCerebro(), ...raicesCerebro()].filter((x): x is string => !!x))]
    const primera = async (rel: string) => { for (const r of raices) { const l = await leerConFecha(path.join(r, rel)); if (l) return l } return null }

    let panel: Panel | null = null
    let panelEn: string | null = null
    const lp = await primera(RUTA_PANEL)
    if (lp) {
      try { const r = leerPanel(JSON.parse(lp.texto)); panel = r.panel; panelEn = lp.en; errores.push(...r.errores) } catch { errores.push('panel-cerebro.json no es JSON válido.') }
    } else errores.push(`Falta ${RUTA_PANEL}.`)

    let arbol: ReturnType<typeof leerArbol> = null
    let campos: CampoArbol[] = []
    const lc = await primera(RUTA_CAMPOS)
    if (lc) {
      try {
        const crudo = JSON.parse(lc.texto)
        arbol = leerArbol(crudo)
        const r = leerCampos(crudo)
        campos = (r.campos?.campos ?? []).map(c => ({ id: c.id, nombre: c.nombre, rama: c.rama, estado: c.estado, nota: c.nota, firma: c.firma }))
        if (!arbol) errores.push('campos-del-conocimiento.json no trae «arbol».')
      } catch { errores.push('campos-del-conocimiento.json no es JSON válido.') }
    } else errores.push(`Falta ${RUTA_CAMPOS}.`)

    let oferta: ReturnType<typeof leerOferta> | null = null, ofertaEn: string | null = null
    const lo = await primera(RUTA_OFERTA)
    if (lo) { oferta = leerOferta(lo.texto); ofertaEn = lo.en } else errores.push(`Falta ${RUTA_OFERTA}.`)

    return Response.json({ activo: true, panel, panelEn, arbol, campos, oferta, ofertaEn, errores } satisfies RespuestaPanel, { headers: NOCACHE })
  } catch (error) {
    return planningError(error)
  }
}
