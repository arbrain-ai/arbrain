import { NOCACHE, soloAppCliente } from '@/lib/daemon-local'
import { raizWorkspace } from '@/lib/rutas-instalacion'
import { EstadoRechazado, guardarEstado } from '@/features/finanzas-alumno/servidor'
import { MAX_ESTADO_BYTES } from '@/features/finanzas-alumno/modelo'
import { tr } from '@/shared/i18n'

// Subir estados de cuenta desde la sección Finanzas (26 nov 2026): uno o varios `file` en multipart, tal cual, a
// `<cerebro>/.claude/memory/project/mi-rumbo/finanzas/estados/` (con su .gitignore). Nunca pisa uno que ya exista.
// Solo la edición cliente, solo la app y con origen propio.

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const fallo = (status: number, code: string, error: string) => Response.json({ error, code }, { status, headers: NOCACHE })

export async function POST(request: Request) {
  const no = await soloAppCliente(request, true)
  if (no) return no
  const declarado = Number(request.headers.get('content-length') ?? 0)
  if (declarado > MAX_ESTADO_BYTES * 5 + 512 * 1024) return fallo(413, 'demasiado_grande', tr('Sube hasta cinco estados a la vez, de máximo 25 MB cada uno.'))
  let form: FormData
  try { form = await request.formData() } catch { return fallo(400, 'cuerpo_incompleto', tr('El archivo llegó incompleto. Vuelve a subirlo.')) }
  const archivos = form.getAll('file').filter((f): f is File => typeof f === 'object' && f !== null && 'arrayBuffer' in f)
  if (!archivos.length) return fallo(400, 'sin_archivo', tr('No llegó ningún archivo.'))
  if (archivos.length > 5) return fallo(400, 'demasiados', tr('Sube hasta cinco estados a la vez.'))
  const raiz = raizWorkspace()
  const guardados: string[] = []
  try {
    for (const f of archivos) guardados.push(guardarEstado(raiz, { nombre: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))
  } catch (e) {
    if (e instanceof EstadoRechazado) return Response.json({ error: e.message, code: e.code, guardados }, { status: e.status, headers: NOCACHE })
    console.error('[mis-finanzas/estados] no se guardó:', e instanceof Error ? e.message : e)
    return Response.json({ error: tr('No se pudo guardar el estado en tu cerebro.'), code: 'almacenamiento', guardados }, { status: 500, headers: NOCACHE })
  }
  return Response.json({ ok: true, guardados }, { headers: NOCACHE })
}
