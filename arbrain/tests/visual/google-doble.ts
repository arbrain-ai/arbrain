// Doble local del servidor de Google (contrato v1) y de la pantalla de consentimiento, para el arnés de Ajustes › Google.
// Nada sale a la red: intercepta fetch('/api/google/*') y '/api/mi-marca', y el `abrir_enlace` de la app. Su estado vive en
// sessionStorage para que recargar la página sea «cerrar y volver a abrir Ajustes» (prueba de reanudación).
//
// Parámetros (?…): cliente=editor|propio|falta · google=acepta|parcial|niega|otra_cuenta|nunca (no vuelve de Google) · autoprueba=1|0 ·
// fallaprueba=<code>:<servicio> · verificado=1|0 (aviso de la app del editor aún sin verificar) · sinapi=1 (versión sin Google)
// · marca=<nombre> (marca blanca) · agente=1 (el chat ya usa la conexión; aditivo, fuera del contrato v1).

type Id = 'calendar.leer' | 'calendar.escribir' | 'drive.archivos' | 'drive.leer' | 'gmail.leer' | 'gmail.borradores'
const PERMISOS: Array<{ id: Id; servicio: 'calendar' | 'drive' | 'gmail'; clase: string; porDefecto: boolean }> = [
  { id: 'gmail.leer', servicio: 'gmail', clase: 'restringido', porDefecto: true },
  { id: 'gmail.borradores', servicio: 'gmail', clase: 'restringido', porDefecto: false },
  { id: 'calendar.leer', servicio: 'calendar', clase: 'sensible', porDefecto: true },
  { id: 'calendar.escribir', servicio: 'calendar', clase: 'sensible', porDefecto: false },
  { id: 'drive.archivos', servicio: 'drive', clase: 'no_sensible', porDefecto: true },
  { id: 'drive.leer', servicio: 'drive', clase: 'restringido', porDefecto: false },
]
const RESUMEN = {
  calendar: { calendarios: 3, eventosProximos7d: 14 },
  drive: { archivosVisibles: 0, alcance: 'archivos' },
  gmail: { mensajes: 2481, hilos: 1630 },
}

interface Estado {
  cliente: 'editor' | 'propio' | 'falta'
  proyecto: string | null
  cuenta: string | null
  concedidos: Id[]
  insuficientes: Id[]
  pruebas: Record<string, unknown>
  pendiente: { id: string; desde: string; expira: string; permisos: Id[] } | null
  error: { code: string; detalle: string } | null
  google: string
  fallas: string[]
}
interface Registro { metodo: string; ruta: string; cuerpo: unknown }

const q = new URLSearchParams(location.search)
const CLAVE = 'doble-google'
const inicial = (): Estado => ({
  cliente: (q.get('cliente') as Estado['cliente']) ?? 'editor', proyecto: null, cuenta: null, concedidos: [], insuficientes: [], pruebas: {},
  pendiente: null, error: null, google: q.get('google') ?? 'acepta', fallas: q.get('fallaprueba') ? [q.get('fallaprueba')!] : [],
})
let e: Estado = JSON.parse(sessionStorage.getItem(CLAVE) ?? 'null') ?? inicial()
const registro: Registro[] = JSON.parse(sessionStorage.getItem(`${CLAVE}-registro`) ?? '[]')
const guardar = () => { sessionStorage.setItem(CLAVE, JSON.stringify(e)); sessionStorage.setItem(`${CLAVE}-registro`, JSON.stringify(registro)) }
const abiertos: string[] = []

const aviso = (p: (typeof PERMISOS)[number]) => {
  if (p.clase === 'no_sensible') return null
  if (e.cliente === 'editor' && q.get('verificado') !== '1') return 'La app de Arbrain sigue en verificación con Google: verás «Google no verificó esta app». Puedes continuar con «Configuración avanzada».'
  return null
}

function estadoPublico() {
  const servicios: Record<string, unknown> = {}
  for (const s of ['calendar', 'drive', 'gmail'] as const) {
    const dado = e.concedidos.some((id) => id.startsWith(s))
    servicios[s] = { estado: dado ? 'conectado' : 'desconectado', ultimaPrueba: e.pruebas[s] ?? null }
  }
  return {
    cliente: e.cliente, cuenta: e.cuenta,
    permisos: PERMISOS.map((p) => ({
      id: p.id, servicio: p.servicio, concedido: e.concedidos.includes(p.id),
      estado: e.concedidos.includes(p.id) ? 'conectado' : e.insuficientes.includes(p.id) ? 'scope_insuficiente' : 'desconectado',
      claseGoogle: p.clase, aviso: aviso(p), porDefecto: p.porDefecto,
    })),
    servicios, pendiente: e.pendiente, error: e.error,
    verificacion: { modo: e.cliente === 'propio' ? 'produccion' : null, marca: false, sensibles: false, restringidos: false },
    proyecto: e.proyecto, gog: { instalado: false },
    // Petición aditiva de la UI (no está en el contrato v1): ?agente=1 = el chat de Levy ya usa esta conexión.
    ...(q.get('agente') === '1' ? { agente: { disponible: true } } : {}),
  }
}

const json = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } })

/** La «pantalla de Google»: lo que la persona hace allá, según el escenario. */
function completarEnGoogle() {
  const p = e.pendiente
  if (!p) return
  e.pendiente = null
  if (e.google === 'niega') { e.error = { code: 'access_denied', detalle: 'La persona canceló en Google.' }; guardar(); return }
  if (e.google === 'otra_cuenta') { e.error = { code: 'cuenta_incorrecta', detalle: 'Otra cuenta.' }; guardar(); return }
  const quita = e.google === 'parcial' ? p.permisos.filter((id) => id.startsWith('gmail')) : []
  e.concedidos = [...new Set([...e.concedidos, ...p.permisos.filter((id) => !quita.includes(id))])]
  e.insuficientes = quita
  e.cuenta = 'persona.prueba@example.com'
  if (q.get('autoprueba') !== '0') for (const s of new Set(p.permisos.filter((id) => !quita.includes(id)).map((id) => id.split('.')[0]))) e.pruebas[s] = { ok: true, en: new Date().toISOString(), resumen: RESUMEN[s as keyof typeof RESUMEN] }
  guardar()
}

async function servidor(ruta: string, init?: RequestInit): Promise<Response> {
  const metodo = init?.method ?? 'GET'
  const cuerpo = init?.body ? JSON.parse(String(init.body)) : null
  registro.push({ metodo, ruta, cuerpo: ruta.endsWith('/credencial') ? { json: '(oculto)' } : cuerpo })
  guardar()
  await new Promise((r) => setTimeout(r, 120))
  if (q.get('sinapi') === '1') return json(404, {})
  const accion = ruta.replace('/api/google/', '')
  if (accion === 'estado') return json(200, estadoPublico())
  if (accion === 'conectar') {
    if (e.cliente === 'falta') return json(503, { ok: false, code: 'sin_cliente' })
    if (e.pendiente) return json(409, { ok: false, code: 'ya_en_curso', pendiente: e.pendiente })
    const permisos = (cuerpo?.permisos ?? []) as Id[]
    const nuevos = permisos.filter((id) => !e.concedidos.includes(id))
    if (!nuevos.length) return json(200, { url: null, yaConcedidos: permisos })
    const ahora = Date.now()
    e.error = null
    e.pendiente = { id: `gf_${ahora.toString(16)}`, desde: new Date(ahora).toISOString(), expira: new Date(ahora + 600_000).toISOString(), permisos: nuevos }
    for (const s of new Set(nuevos.map((id) => id.split('.')[0]))) delete e.pruebas[s]
    guardar()
    return json(202, { url: `https://accounts.google.com/o/oauth2/v2/auth?client_id=doble&state=${e.pendiente.id}`, pendiente: e.pendiente })
  }
  if (accion === 'cancelar') { e.pendiente = null; guardar(); return json(200, { ok: true }) }
  if (accion === 'probar') {
    const s = cuerpo?.servicio as keyof typeof RESUMEN
    const falla = e.fallas.find((f) => f.endsWith(`:${s}`))
    if (falla) {
      e.fallas = e.fallas.filter((f) => f !== falla)
      const code = falla.split(':')[0]
      e.pruebas[s] = { ok: false, en: new Date().toISOString(), code }
      guardar()
      return json(200, { ok: false, servicio: s, code, detalle: 'falla simulada', api: code === 'api_disabled' ? 'calendar-json.googleapis.com' : undefined, proyecto: e.proyecto ?? undefined })
    }
    e.pruebas[s] = { ok: true, en: new Date().toISOString(), resumen: RESUMEN[s] }
    guardar()
    return json(200, { ok: true, servicio: s, resumen: RESUMEN[s], en: new Date().toISOString() })
  }
  if (accion === 'credencial') {
    const j = JSON.parse(String(cuerpo?.json ?? '{}'))
    if (!j.installed) return json(400, { ok: false, code: 'credencial_invalida' })
    e.cliente = 'propio'; e.proyecto = j.installed.project_id ?? null; guardar()
    return json(200, { ok: true, proyecto: e.proyecto })
  }
  if (accion === 'desconectar') {
    const quitar = (cuerpo?.permisos ?? null) as Id[] | null
    e.concedidos = quitar ? e.concedidos.filter((id) => !quitar.includes(id)) : []
    for (const s of ['calendar', 'drive', 'gmail']) if (!e.concedidos.some((id) => id.startsWith(s))) delete e.pruebas[s]
    if (!e.concedidos.length) e.cuenta = null
    guardar()
    return json(200, { ok: true, revocadoEnGoogle: !quitar || !e.concedidos.length, nota: quitar && e.concedidos.length ? 'Google conserva la autorización de la app hasta que quites todo.' : null, estado: estadoPublico() })
  }
  return json(404, {})
}

export function instalarDoble() {
  const fetchReal = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
    if (url.startsWith('/api/google/')) return servidor(url, init)
    if (url.startsWith('/api/mi-marca')) return json(200, { nombre: q.get('marca'), logo: null })
    return fetchReal(input, init)
  }
  // La app: `abrir_enlace` abre el navegador del sistema. Aquí se anota y, si es Google, la «persona» termina allá.
  ;(window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args?: { url?: string }) => {
      if (cmd === 'abrir_enlace' || cmd === 'plugin:opener|open_url') {
        abiertos.push(String(args?.url))
        if (String(args?.url).startsWith('https://accounts.google.com/') && e.google !== 'nunca') setTimeout(completarEnGoogle, 900)
        return null
      }
      return null
    },
  }
  ;(window as unknown as { __dobleGoogle: unknown }).__dobleGoogle = {
    registro: () => registro, abiertos: () => abiertos, estado: () => e,
    google: (c: string) => { e.google = c; guardar() },
    reiniciar: () => { e = inicial(); registro.length = 0; guardar() },
  }
}
