import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { planningOwner, planningError } from '@/lib/planning/server'
import { raizCerebro } from '@/lib/raiz-cerebro'
import { esEdicionCliente } from '@/lib/edicion'
import { Conflicto, escritura, registro } from '@/features/negocio/libro-servidor'
import { ZodError } from 'zod'
import { leerDirectoDelDaemon } from '@/lib/modo-directo/servidor'
import { panelNegocioEncendido } from '@/features/negocio/embudo'
import { leerMercado, ocultarEnDirecto, RUTA_MERCADO, type RespuestaEstrategia } from '@/features/negocio/estrategia'
import { leerDecada } from '@/features/negocio/decada-servidor'
import { tr } from '@/shared/i18n'

// Tu negocio › El pulso › Estrategia (8 nov 2026). La investigación de mercado del dueño (`mercado.json`, la consolida
// Levy): quién compra, contra quién, hacia dónde va y lo que decides. Solo lectura. Modo directo: fuera lo que trae números
// propios (quién compra y los borradores); lo público se queda. Mismo interruptor que el panel. En la edición del alumno lee
// SU cerebro: sin su investigación, la tarjeta dice «Conecta tu investigación» (nunca hay datos del autor en su copia).

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const NOCACHE = { 'Cache-Control': 'private, no-store' }

// En la app instalada del alumno, `ARBRAIN_HOME` (lib/raiz-cerebro.ts, 16 nov 2026).
const raiz = () => raizCerebro()

// Sin caché del interruptor. Ante duda sobre el modo, cerrar también la escritura.
async function privado() {
  const { status, body } = await leerDirectoDelDaemon()
  return status === 200 && !body.sinDaemon && (body.estado as { prendido?: unknown } | undefined)?.prendido === false
}

const negar = (status: number) => Response.json({ activo: false }, { status, headers: NOCACHE })

export async function GET(request: Request) {
  if (!panelNegocioEncendido()) return negar(200)
  try {
    const dueno = await planningOwner()
    const cliente = esEdicionCliente()
    const vista = new URL(request.url).searchParams.get('vista')
    if (vista === 'decada' || vista === 'libro') {
      if (cliente || !await privado()) return negar(200)
      const base = raiz()
      if (!base) return negar(503)
      try {
        const datos = vista === 'libro' ? await registro(base, dueno) : await leerDecada(base, false)
        return Response.json({ activo: true, datos }, { headers: NOCACHE })
      } catch { return negar(503) }
    }
    const prendido = !cliente && !await privado()
    const base = raiz()
    const vacia: RespuestaEstrategia = { activo: true, ruta: RUTA_MERCADO, existe: false, datos: null, directo: prendido, oculto: [], cliente }
    if (!base) return Response.json(vacia, { headers: NOCACHE })
    let crudo: unknown
    try { crudo = JSON.parse(await readFile(path.join(base, RUTA_MERCADO), 'utf8')) } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return Response.json(vacia, { headers: NOCACHE })
      return Response.json({ ...vacia, existe: true, errores: [tr('El archivo de la investigación no es JSON válido.')] } satisfies RespuestaEstrategia, { headers: NOCACHE })
    }
    const { mercado, errores } = leerMercado(crudo)
    const velado = mercado && prendido ? ocultarEnDirecto(mercado) : null
    return Response.json({
      ...vacia, existe: true, datos: velado?.mercado ?? mercado, oculto: velado?.oculto ?? [],
      ...(errores.length ? { errores: errores.slice(0, 12) } : {}),
    } satisfies RespuestaEstrategia, { headers: NOCACHE })
  } catch (error) {
    return planningError(error)
  }
}

// El proxy TLS conserva Host (incluido :10000), pero Next puede recibir HTTP.
function mismoOrigen(r: Request) {
  const url = new URL(r.url)
  const host = r.headers.get('host') ?? url.host
  const sitio = r.headers.get('sec-fetch-site')
  const origen = r.headers.get('origin')
  return (!sitio || sitio === 'same-origin') &&
    (origen === url.protocol + '//' + host || (sitio === 'same-origin' && origen === 'https://' + host))
}

export async function POST(request: Request) {
  if (!panelNegocioEncendido() || esEdicionCliente() || !mismoOrigen(request) ||
      new URL(request.url).searchParams.get('vista') !== 'libro') return negar(403)
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return negar(415)
  let dueno: string
  try { dueno = await planningOwner() } catch (e) { return planningError(e) }
  try {
    if (Number(request.headers.get('content-length')) > 2_000_000) return negar(413)
    const texto = await request.text()
    if (texto.length > 2_000_000) return negar(413)
    const cambio = escritura.parse(JSON.parse(texto))
    if (!await privado()) return negar(403)
    const base = raiz()
    if (!base) return negar(503)
    const datos = await registro(base, dueno, cambio)
    return Response.json({ activo: true, datos }, { headers: NOCACHE })
  } catch (e) {
    if (e instanceof Conflicto) return negar(409)
    return negar(e instanceof ZodError || e instanceof SyntaxError ? 400 : 503)
  }
}
