import { alDaemon, NOCACHE, soloAppCliente } from '@/lib/daemon-local'
import { raizWorkspace } from '@/lib/rutas-instalacion'
import { leerFinanzas } from '@/features/finanzas-alumno/servidor'
import { ID_RUTINA_FINANZAS, type RespuestaFinanzas, type RutinaFinanzas } from '@/features/finanzas-alumno/modelo'
import { tr } from '@/shared/i18n'

// Finanzas del alumno (26 nov 2026; features/finanzas-alumno): cada mes cerrado en SU cerebro
// (`.claude/memory/project/mi-rumbo/finanzas/AAAA-MM.md`), los estados que subió y si su rutina del día 1 está encendida.
// Solo la edición cliente y solo la app; en la instalación original responde 404 (Daniel tiene su /api/finanzas).

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function rutina(): Promise<RutinaFinanzas | null> {
  try {
    const r = await alDaemon('/schedule', { plazoMs: 3_000 })
    if (!r.ok) return null
    const j = await r.json() as { tasks?: Array<{ id: string; status: string; next_run: number | null }> }
    const t = j.tasks?.find(x => x.id === ID_RUTINA_FINANZAS)
    return t ? { existe: true, activa: t.status === 'active', proxima: t.next_run ?? null } : { existe: false, activa: false, proxima: null }
  } catch { return null }
}

export async function GET() {
  const no = await soloAppCliente()
  if (no) return no
  try {
    const [datos, r] = [leerFinanzas(raizWorkspace()), await rutina()]
    const cuerpo: RespuestaFinanzas = { activo: true, ...datos, rutina: r }
    return Response.json(cuerpo, { headers: NOCACHE })
  } catch (e) {
    console.error('[mis-finanzas] lectura falló:', e instanceof Error ? e.message : e)
    return Response.json({ error: tr('No se pudieron leer tus finanzas.') }, { status: 500, headers: NOCACHE })
  }
}
