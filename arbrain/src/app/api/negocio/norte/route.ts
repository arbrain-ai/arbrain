import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { planningOwner, planningError } from '@/lib/planning/server'
import { raicesCerebro, raizCerebro } from '@/lib/raiz-cerebro'
import { esEdicionCliente } from '@/lib/edicion'
import { panelNegocioEncendido } from '@/features/negocio/embudo'
import { leerTerminos, type Norte } from '@/features/sistema-nervioso/modelo'
import { leerNova, RUTA_NOVA, type RespuestaNorte } from '@/features/sistema-nervioso/nova'
import { leerCampos, RUTA_CAMPOS } from '@/features/sistema-nervioso/campos'

// Sistema nervioso del cerebro › Mi norte y Arquitectura de Marketing (30 nov 2026). Solo lectura.
//  · Los términos: el original vive fuera del repo (`~/Developer/labs/mis-terminos-2026-11-29/MIS-TERMINOS.md`, 29 nov); si
//    no está, la copia de lectura del lienzo (`docs/builds/sistema-nervioso-2026-11-30/MIS-TERMINOS.md`). Se dice cuál se leyó.
//  · NOVA: `mi-negocio/nova.json`. Las neuronas: `user/campos-del-conocimiento.json` (editable a mano).
// Solo de la instalación original: en la copia del alumno el cerebro vivo no se pinta y esto responde { activo: false }.

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const NOCACHE = { 'Cache-Control': 'no-store' }

const candidatasTerminos = (base: string | null) => [
  process.env.ARBRAIN_MIS_TERMINOS,
  path.join(homedir(), 'Developer', 'labs', 'mis-terminos-2026-11-29', 'MIS-TERMINOS.md'),
  base && path.join(base, 'docs', 'builds', 'sistema-nervioso-2026-11-30', 'MIS-TERMINOS.md'),
].filter((x): x is string => !!x)

async function leerConFecha(ruta: string): Promise<{ texto: string; en: string } | null> {
  try {
    const [texto, s] = await Promise.all([readFile(ruta, 'utf8'), stat(ruta)])
    return { texto, en: s.mtime.toISOString() }
  } catch { return null }
}

export async function GET() {
  if (!panelNegocioEncendido() || esEdicionCliente()) return Response.json({ activo: false } satisfies RespuestaNorte, { headers: NOCACHE })
  try {
    await planningOwner()
    const base = raizCerebro()
    const errores: string[] = []
    let norte: Norte | null = null
    let norteEn: string | null = null, norteRuta: string | null = null
    for (const r of candidatasTerminos(base)) {
      const l = await leerConFecha(r)
      if (!l) continue
      const leido = leerTerminos(l.texto)
      if (!leido.terminos.length) { errores.push(`${path.basename(r)} no trae términos.`); continue }
      norte = leido; norteEn = l.en; norteRuta = r.startsWith(homedir()) ? `~${r.slice(homedir().length)}` : r
      break
    }
    if (!norte) errores.push('No se encontró «Mis términos».')
    let nova: ReturnType<typeof leerNova>['nova'] = null, novaEn: string | null = null
    // La primera raíz que lo tenga (la del cerebro primero; en una copia de trabajo, también la suya).
    const raices = [...new Set([base, ...raicesCerebro()].filter((x): x is string => !!x))]
    const primera = async (rel: string) => { for (const r of raices) { const l = await leerConFecha(path.join(r, rel)); if (l) return l } return null }
    const ln = await primera(RUTA_NOVA)
    if (ln) {
      try { const r = leerNova(JSON.parse(ln.texto)); nova = r.nova; novaEn = ln.en; errores.push(...r.errores) } catch { errores.push('nova.json no es JSON válido.') }
    } else errores.push(`Falta ${RUTA_NOVA}.`)
    let campos: ReturnType<typeof leerCampos>['campos'] = null, camposEn: string | null = null
    const lc = await primera(RUTA_CAMPOS)
    if (lc) {
      try { const r = leerCampos(JSON.parse(lc.texto)); campos = r.campos; camposEn = lc.en; errores.push(...r.errores) } catch { errores.push('campos-del-conocimiento.json no es JSON válido.') }
    } else errores.push(`Falta ${RUTA_CAMPOS}.`)
    return Response.json({ activo: true, norte, norteEn, norteRuta, nova, novaEn, campos, camposEn, errores } satisfies RespuestaNorte, { headers: NOCACHE })
  } catch (error) {
    return planningError(error)
  }
}
