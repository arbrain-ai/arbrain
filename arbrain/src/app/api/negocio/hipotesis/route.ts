import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { planningOwner, planningError } from '@/lib/planning/server'
import { raizCerebro } from '@/lib/raiz-cerebro'
import { panelNegocioEncendido, RUTA_EMBUDO } from '@/features/negocio/embudo'
import { leerModelo, RUTA_HIPOTESIS, type RespuestaHipotesis } from '@/features/negocio/hipotesis'

// El modelo vivo del negocio (4 dic 2026, mapa v22): el cuello, las hipótesis de qué perilla mueve qué y las decisiones
// abiertas, LEÍDOS de `project/mi-negocio/hipotesis.json` (los nombres de las etapas, de `embudo.json`). La misma fuente
// que `negocio_snapshot.py` proyecta en `.claude/negocio.md`: el lienzo no copia texto. Sin archivo: modelo null («sin
// dato»), nunca un cuello inventado. Apagado como el panel del negocio: { activo: false }.

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const NOCACHE = { 'Cache-Control': 'no-store' }

async function json(base: string, ruta: string): Promise<{ ok: true; v: unknown } | { ok: false; falta: boolean }> {
  try { return { ok: true, v: JSON.parse(await readFile(path.join(base, ruta), 'utf8')) } } catch (e) {
    return { ok: false, falta: (e as NodeJS.ErrnoException)?.code === 'ENOENT' }
  }
}

export async function GET() {
  if (!panelNegocioEncendido()) return Response.json({ activo: false } satisfies RespuestaHipotesis, { headers: NOCACHE })
  try {
    await planningOwner()
    const vacio: RespuestaHipotesis = { activo: true, ruta: RUTA_HIPOTESIS, modelo: null }
    const base = raizCerebro()
    if (!base) return Response.json(vacio, { headers: NOCACHE })
    const [hip, emb] = await Promise.all([json(base, RUTA_HIPOTESIS), json(base, RUTA_EMBUDO)])
    if (!hip.ok) return Response.json({ ...vacio, ...(hip.falta ? {} : { errores: ['El archivo de hipótesis no es JSON válido.'] }) }, { headers: NOCACHE })
    const m = leerModelo(hip.v, emb.ok ? emb.v : null)
    if (!m.ok) return Response.json({ ...vacio, errores: m.errores }, { headers: NOCACHE })
    return Response.json({ activo: true, ruta: RUTA_HIPOTESIS, modelo: m.modelo } satisfies RespuestaHipotesis, { headers: NOCACHE })
  } catch (error) {
    return planningError(error)
  }
}
