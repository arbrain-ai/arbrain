/**
 * Conexión rápida a Google de la edición cliente (16 dic 2026; contrato `google-contrato.md` v1).
 *
 * Vía preferida: el cliente OAuth «App de escritorio» del editor (Arbrain), registrado en SU proyecto de Google Cloud;
 * la persona solo elige cuenta y acepta en la pantalla oficial de Google, sin crear proyecto. Ruta del cliente del
 * editor: `ARBRAIN_GOOGLE_EDITOR` (JSON descargado de Google + bloque `arbrain` con modo y verificación) o
 * `<ARBRAIN_CONFIG_DIR>/google/editor.json`. Vía alterna permitida: el cliente de escritorio propio de la persona
 * (`/google/credencial`), que es lo que hoy hace el manual de `gog` sin la terminal.
 *
 * Qué garantiza:
 *   - Alcances mínimos por permiso, pedidos solo cuando la persona los marca; cada vuelta pide SOLO lo nuevo
 *     (Google no admite `include_granted_scopes` en apps de escritorio): una concesión por vuelta, se suman.
 *   - Estado real por permiso y servicio: concedido según el `scope` que Google devolvió (consentimiento granular),
 *     revocado/expirado según la respuesta de Google al refrescar, error según la última lectura de prueba.
 *   - Cuenta fija: con cuenta ya conectada, una vuelta que vuelve con otra cuenta se revoca al instante.
 *   - Secretos: refresh tokens en `<ARBRAIN_CONFIG_DIR>/google/concesiones.json` (0600, carpeta 0700, carpeta
 *     protegida que ningún agente lee); access tokens solo en memoria. Ninguna vista pública los incluye.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { tr } from '../../i18n/tr.js'
import { FalloGoogle, falloApi, identidadDe, intercambiar, nuevoEstado, nuevoPkce, refrescar, revocar, urlAutorizar, type Fetch, type RespuestaToken } from './oauth.js'
import { PERMISOS, SERVICIOS, alcancesDe, alcancesDelServicio, esIdPermiso, permiso, permisosCumplidos, type IdPermiso, type Servicio } from './permisos.js'
import { HERRAMIENTAS_GOOGLE, detalleParaAgente, herramientaGoogle, leer, type ResultadoAgente } from './lectura.js'

// ── Tipos ────────────────────────────────────────────────────────────────────────────────────────────────────────

export type Via = 'editor' | 'propio'
export interface Verificacion { modo: 'prueba' | 'produccion' | null; marca: boolean; sensibles: boolean; restringidos: boolean }
export interface ClienteOAuth { via: Via; clientId: string; clientSecret?: string; proyecto: string | null; verificacion: Verificacion }

interface Concesion {
  id: string
  clientId: string
  refresh: string
  alcances: string[]
  permisos: IdPermiso[]
  creada: number
  /** Google ya no la acepta (invalid_grant al refrescar). */
  muerta?: 'revocado' | 'expirado'
}

interface Prueba { ok: boolean; en: string; resumen?: Record<string, unknown>; code?: string }

interface Almacen {
  v: 1
  cuenta: { correo: string; sub: string; desde: string } | null
  concesiones: Concesion[]
  /** Permisos pedidos que la persona desmarcó en la pantalla de Google (hasta que los conceda). */
  negados: IdPermiso[]
  pruebas: Partial<Record<Servicio, Prueba>>
}

export type EstadoPermiso = 'desconectado' | 'conectando' | 'conectado' | 'scope_insuficiente' | 'expirado' | 'revocado' | 'error'

interface Pendiente {
  id: string
  estado: string
  verificador: string
  permisos: IdPermiso[]
  cliente: ClienteOAuth
  redirect: string
  desde: number
  expira: number
  cerrar: () => void
  terminado: Promise<void>
  resolver: () => void
}

export interface Puerto { puerto: number; cerrar: () => void }

export interface Dependencias {
  dirConfig: () => string | undefined
  rutaEditor: () => string | undefined
  fetch: Fetch
  ahora: () => number
  gogInstalado: () => boolean
  /** Abre el oído loopback del flujo (127.0.0.1, puerto libre). Inyectable para pruebas. */
  abrirPuerto: (manejar: (req: IncomingMessage, res: ServerResponse) => void) => Promise<Puerto>
  plazoFlujoMs: number
  /**
   * ¿El chat de esta instalación tiene las herramientas de Google? (18 dic 2026: edición cliente con el MCP `google`
   * resoluble). Alimenta `agente.disponible` del estado; sin esto la UI no promete «pruébalo en el chat».
   */
  puenteAgente?: () => boolean
}

const MS_7_DIAS = 7 * 24 * 3600_000
const ERR_CALLBACK = new Set(['access_denied', 'admin_policy_enforced', 'org_internal', 'redirect_uri_mismatch', 'invalid_scope', 'invalid_client'])

// ── Cliente OAuth ────────────────────────────────────────────────────────────────────────────────────────────────

const SIN_VERIFICAR: Verificacion = { modo: null, marca: false, sensibles: false, restringidos: false }

/** Lee un JSON de cliente de Google. Solo «App de escritorio» (`installed`): un cliente web no sirve con loopback. */
export function leerClienteGoogle(j: unknown, via: Via): ClienteOAuth | null {
  if (!j || typeof j !== 'object') return null
  const o = j as Record<string, unknown>
  const inst = o.installed as Record<string, unknown> | undefined
  if (!inst || typeof inst.client_id !== 'string' || !/^[\w.-]+\.apps\.googleusercontent\.com$/.test(inst.client_id)) return null
  const a = (o.arbrain ?? {}) as Record<string, unknown>
  const v = (a.verificacion ?? {}) as Record<string, unknown>
  return {
    via,
    clientId: inst.client_id,
    clientSecret: typeof inst.client_secret === 'string' && inst.client_secret ? inst.client_secret : undefined,
    proyecto: typeof inst.project_id === 'string' ? inst.project_id : null,
    verificacion: via === 'propio' ? SIN_VERIFICAR : {
      modo: a.modo === 'prueba' || a.modo === 'produccion' ? a.modo : null,
      marca: v.marca === true, sensibles: v.sensibles === true, restringidos: v.restringidos === true,
    },
  }
}

const leerJson = (ruta: string): unknown => { try { return JSON.parse(readFileSync(ruta, 'utf8')) } catch { return null } }

// ── La conexión ──────────────────────────────────────────────────────────────────────────────────────────────────

export class ConexionGoogle {
  private pendiente: Pendiente | null = null
  private error: { code: string; detalle: string } | null = null
  private accesos = new Map<string, { token: string; vence: number }>()

  constructor(private d: Dependencias) {}

  // ── Archivos ──

  private dir(): string | null {
    const base = this.d.dirConfig()
    return base ? join(base, 'google') : null
  }

  private asegurarDir(): string {
    const dir = this.dir()
    if (!dir) throw new FalloGoogle('google', { motivo: 'sin_carpeta' })
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    try { chmodSync(dir, 0o700) } catch { /* Windows */ }
    return dir
  }

  private escribirPrivado(nombre: string, datos: unknown): void {
    const ruta = join(this.asegurarDir(), nombre)
    const tmp = `${ruta}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(datos), { mode: 0o600 })
    try { chmodSync(tmp, 0o600) } catch { /* Windows */ }
    renameSync(tmp, ruta)
  }

  private leer(): Almacen {
    const dir = this.dir()
    const j = dir ? leerJson(join(dir, 'concesiones.json')) as Partial<Almacen> | null : null
    if (!j || j.v !== 1) return { v: 1, cuenta: null, concesiones: [], negados: [], pruebas: {} }
    return {
      v: 1,
      cuenta: j.cuenta && typeof j.cuenta.correo === 'string' ? j.cuenta : null,
      concesiones: Array.isArray(j.concesiones) ? j.concesiones.filter(c => c && typeof c.refresh === 'string').map(c => ({ ...c, permisos: (c.permisos ?? []).filter(esIdPermiso) })) : [],
      negados: Array.isArray(j.negados) ? j.negados.filter(esIdPermiso) : [],
      pruebas: j.pruebas && typeof j.pruebas === 'object' ? j.pruebas : {},
    }
  }

  private guardar(a: Almacen): void {
    if (!a.cuenta && !a.concesiones.length) {
      const dir = this.dir()
      if (dir) rmSync(join(dir, 'concesiones.json'), { force: true })
      return
    }
    this.escribirPrivado('concesiones.json', a)
  }

  // ── Clientes ──

  editor(): ClienteOAuth | null {
    const ruta = this.d.rutaEditor() || (this.dir() ? join(this.dir()!, 'editor.json') : undefined)
    return ruta && existsSync(ruta) ? leerClienteGoogle(leerJson(ruta), 'editor') : null
  }

  propio(): ClienteOAuth | null {
    const dir = this.dir()
    return dir ? leerClienteGoogle(leerJson(join(dir, 'cliente-propio.json')), 'propio') : null
  }

  /** El propio manda si la persona lo cargó (lo eligió ella); si no, el del editor. */
  activo(): ClienteOAuth | null { return this.propio() ?? this.editor() }

  private clientePorId(id: string): ClienteOAuth | null {
    for (const c of [this.propio(), this.editor()]) if (c?.clientId === id) return c
    return null
  }

  // ── Estado público (sin secretos) ──

  private vencerPendienteSiToca(): void {
    if (this.pendiente && this.d.ahora() > this.pendiente.expira) this.terminarPendiente({ code: 'tiempo_agotado', detalle: tr('Pasaron 10 minutos sin respuesta de Google. Vuelve a intentarlo.') })
  }

  private estadoPermiso(a: Almacen, id: IdPermiso): EstadoPermiso {
    const vivas = a.concesiones.filter(c => !c.muerta && c.permisos.includes(id) && this.clientePorId(c.clientId))
    if (vivas.length) {
      const p = a.pruebas[permiso(id)!.servicio]
      return p && !p.ok && p.code && !['invalid_grant', 'scope_insuficiente'].includes(p.code) ? 'error' : 'conectado'
    }
    if (this.pendiente?.permisos.includes(id)) return 'conectando'
    const muerta = a.concesiones.find(c => c.permisos.includes(id))
    if (muerta) return muerta.muerta ?? 'revocado' // sin cliente que la refresque: hay que reconectar
    if (a.negados.includes(id)) return 'scope_insuficiente'
    return 'desconectado'
  }

  private aviso(cliente: ClienteOAuth | null, id: IdPermiso): string | null {
    const p = permiso(id)!
    if (!cliente) return null
    if (cliente.via === 'propio') {
      return p.clase === 'no_sensible' ? null : tr('Es tu propio proyecto de Google: verás «Google no ha verificado esta app». La app es tuya; puedes continuar si confías en ella.')
    }
    const v = cliente.verificacion
    const partes: string[] = []
    if (v.modo === 'prueba' && p.clase !== 'no_sensible') partes.push(tr('Arbrain está en modo prueba con Google: solo entran las cuentas dadas de alta como usuarias de prueba y el permiso caduca a los 7 días.'))
    const verificada = p.clase === 'no_sensible' || (p.clase === 'sensible' ? v.sensibles : v.restringidos)
    if (!verificada) partes.push(tr('Google todavía no termina de verificar este permiso de Arbrain: te mostrará «Google no ha verificado esta app» y el cupo es de 100 personas.'))
    return partes.length ? partes.join(' ') : null
  }

  estado() {
    this.vencerPendienteSiToca()
    const a = this.leer()
    const cliente = this.activo()
    const permisos = PERMISOS.map(p => {
      const estado = this.estadoPermiso(a, p.id)
      return { id: p.id, servicio: p.servicio, concedido: estado === 'conectado' || estado === 'error', estado, claseGoogle: p.clase, aviso: this.aviso(cliente, p.id), porDefecto: p.porDefecto }
    })
    const orden: EstadoPermiso[] = ['error', 'conectado', 'conectando', 'expirado', 'revocado', 'scope_insuficiente', 'desconectado']
    const servicios = Object.fromEntries(SERVICIOS.map(s => {
      const es = permisos.filter(p => p.servicio === s).map(p => p.estado)
      return [s, { estado: orden.find(o => es.includes(o)) ?? 'desconectado', ultimaPrueba: a.pruebas[s] ?? null }]
    }))
    const p = this.pendiente
    return {
      cliente: (cliente?.via ?? 'falta') as Via | 'falta',
      cuenta: a.cuenta?.correo ?? null,
      permisos,
      servicios,
      pendiente: p ? { id: p.id, desde: new Date(p.desde).toISOString(), expira: new Date(p.expira).toISOString(), permisos: p.permisos } : null,
      error: this.error,
      verificacion: cliente?.verificacion ?? SIN_VERIFICAR,
      proyecto: cliente?.via === 'propio' ? cliente.proyecto : null,
      gog: { instalado: this.d.gogInstalado() },
      // Aditivo al v1 (18 dic 2026): el chat ya usa esta conexión. `servicios` = lo que el chat puede leer AHORA.
      agente: {
        disponible: this.d.puenteAgente?.() === true,
        servicios: SERVICIOS.filter(s => HERRAMIENTAS_GOOGLE.some(h => h.servicio === s && h.requiere.some(id => permisos.find(p => p.id === id)?.concedido))),
      },
    }
  }

  // ── Conectar ──

  async conectar(ids: unknown): Promise<{ status: number; cuerpo: Record<string, unknown> }> {
    this.vencerPendienteSiToca()
    if (!Array.isArray(ids) || !ids.length || !ids.every(esIdPermiso)) return { status: 400, cuerpo: { code: 'permiso_invalido', error: tr('permisos: lista de ids válidos.') } }
    if (this.pendiente) return { status: 409, cuerpo: { code: 'ya_en_curso', error: tr('Ya hay una conexión esperando a Google.'), pendiente: this.estado().pendiente } }
    const cliente = this.activo()
    if (!cliente) return { status: 503, cuerpo: { code: 'sin_cliente', error: tr('Arbrain no tiene cliente de Google en esta instalación. Carga el tuyo o sigue el manual.') } }
    const a = this.leer()
    const ya = new Set(PERMISOS.filter(p => this.estadoPermiso(a, p.id) === 'conectado' || this.estadoPermiso(a, p.id) === 'error').map(p => p.id))
    const nuevos = [...new Set(ids as IdPermiso[])].filter(id => !ya.has(id))
    if (!nuevos.length) return { status: 200, cuerpo: { url: null, yaConcedidos: ids } }

    this.error = null
    const { verificador, reto } = nuevoPkce()
    const estado = nuevoEstado()
    let resolver!: () => void
    const terminado = new Promise<void>(r => { resolver = r })
    const id = `gf_${randomBytes(6).toString('hex')}`
    const puerto = await this.d.abrirPuerto((req, res) => { void this.alVolver(id, req, res) })
    const redirect = `http://127.0.0.1:${puerto.puerto}`
    const ahora = this.d.ahora()
    this.pendiente = { id, estado, verificador, permisos: nuevos, cliente, redirect, desde: ahora, expira: ahora + this.d.plazoFlujoMs, cerrar: puerto.cerrar, terminado, resolver }
    const reloj = setTimeout(() => this.vencerPendienteSiToca(), this.d.plazoFlujoMs + 50)
    reloj.unref?.()
    const url = urlAutorizar({ clientId: cliente.clientId, redirect, alcances: alcancesDe(nuevos), reto, estado, pista: a.cuenta?.correo })
    return { status: 202, cuerpo: { url, pendiente: this.estado().pendiente } }
  }

  /** Para pruebas y para la ruta: espera a que termine el flujo en curso (si hay). */
  esperarFlujo(): Promise<void> { return this.pendiente?.terminado ?? Promise.resolve() }

  cancelar(): { ok: true } {
    if (this.pendiente) this.terminarPendiente(null)
    return { ok: true }
  }

  private terminarPendiente(error: { code: string; detalle: string } | null): void {
    const p = this.pendiente
    if (!p) return
    this.pendiente = null
    this.error = error
    try { p.cerrar() } catch { /* ya cerrado */ }
    p.resolver()
  }

  private async alVolver(id: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const pagina = (status: number, titulo: string) => {
      res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'", 'Referrer-Policy': 'no-referrer' })
      res.end(`<!doctype html><meta charset="utf-8"><title>Arbrain</title><body style="font-family:system-ui;padding:3rem;text-align:center"><h1 style="font-weight:500">${titulo}</h1><p>${tr('Puedes cerrar esta pestaña y volver a Arbrain.')}</p></body>`)
    }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (req.method !== 'GET' || url.pathname !== '/') { res.writeHead(404); res.end(); return }
    const p = this.pendiente
    // El `state` es la prueba de que esta vuelta es la que abrimos (CSRF): sin él, no se toca nada.
    if (!p || p.id !== id || url.searchParams.get('state') !== p.estado) { pagina(400, tr('Este enlace ya no es válido.')); return }
    const errorGoogle = url.searchParams.get('error')
    if (errorGoogle) {
      const code = ERR_CALLBACK.has(errorGoogle) ? (errorGoogle === 'invalid_client' ? 'credencial_invalida' : errorGoogle === 'invalid_scope' ? 'scope_insuficiente' : errorGoogle) : 'google'
      this.terminarPendiente({ code, detalle: detalleDe(code) })
      pagina(200, code === 'access_denied' ? tr('No se conectó nada.') : tr('Google no completó la conexión.'))
      return
    }
    const codigo = url.searchParams.get('code')
    if (!codigo) { this.terminarPendiente({ code: 'google', detalle: detalleDe('google') }); pagina(400, tr('Google no completó la conexión.')); return }
    try {
      const negados = await this.completar(p, codigo)
      this.terminarPendiente(negados.length ? { code: 'scope_insuficiente', detalle: tr('Desmarcaste en Google: {lista}. Lo demás quedó conectado.', { lista: negados.join(', ') }) } : null)
      pagina(200, tr('Listo: Google quedó conectado.'))
    } catch (e) {
      const code = e instanceof FalloGoogle ? e.code : 'google'
      this.terminarPendiente({ code, detalle: detalleDe(code) })
      pagina(200, code === 'cuenta_incorrecta' ? tr('Esa no es la cuenta conectada a Arbrain.') : tr('Google no completó la conexión.'))
    }
  }

  /** Intercambia el código, valida cuenta y alcances, guarda la concesión y hace la lectura de prueba. Devuelve los negados. */
  private async completar(p: Pendiente, codigo: string): Promise<IdPermiso[]> {
    const t: RespuestaToken = await intercambiar(this.d.fetch, p.cliente, codigo, p.verificador, p.redirect)
    const desechar = async () => { await revocar(this.d.fetch, t.refresh_token ?? t.access_token) }
    let quien
    try { quien = identidadDe(t.id_token, p.cliente.clientId, this.d.ahora()) } catch (e) { await desechar(); throw e }
    const a = this.leer()
    if (a.cuenta && (a.cuenta.sub !== quien.sub || a.cuenta.correo !== quien.correo)) { await desechar(); throw new FalloGoogle('cuenta_incorrecta') }
    const concedidos = (t.scope ?? '').split(/\s+/).filter(Boolean)
    const cumplidos = permisosCumplidos(concedidos, p.permisos)
    if (!cumplidos.length) { await desechar(); throw new FalloGoogle('scope_insuficiente') }
    if (!t.refresh_token) { await desechar(); throw new FalloGoogle('google', { motivo: 'sin_refresh' }) }
    const negados = p.permisos.filter(id => !cumplidos.includes(id))
    const conc: Concesion = { id: randomBytes(6).toString('hex'), clientId: p.cliente.clientId, refresh: t.refresh_token, alcances: concedidos, permisos: cumplidos, creada: this.d.ahora() }
    // Las concesiones muertas que la nueva cubre ya no sirven: se quitan (Google ya no las acepta).
    a.concesiones = a.concesiones.filter(c => !(c.muerta && c.permisos.every(x => cumplidos.includes(x))))
    a.concesiones.push(conc)
    a.cuenta = a.cuenta ?? { correo: quien.correo, sub: quien.sub, desde: new Date(this.d.ahora()).toISOString() }
    a.negados = [...new Set([...a.negados.filter(x => !cumplidos.includes(x)), ...negados])]
    this.guardar(a)
    this.accesos.set(conc.id, { token: t.access_token, vence: this.d.ahora() + t.expires_in * 1000 })
    for (const s of new Set(cumplidos.map(id => permiso(id)!.servicio))) await this.probar(s).catch(() => {})
    return negados
  }

  // ── Tokens de acceso (solo dentro del daemon) ──

  /**
   * `requiere` (lecturas del chat): solo concesiones que cumplen UNO de esos permisos; un alcance vecino del mismo
   * servicio no cuenta (con `gmail.borradores` no se lee la bandeja).
   */
  private async acceso(servicio: Servicio, requiere?: readonly IdPermiso[]): Promise<{ token: string; conc: Concesion }> {
    const delServicio = new Set(alcancesDelServicio(servicio))
    const sirve = (c: Concesion) => requiere?.length ? c.permisos.some(id => requiere.includes(id)) : c.permisos.some(id => permiso(id)!.servicio === servicio)
    let a = this.leer()
    // Con varias, primero la del permiso más amplio que la herramienta lista primero (drive.leer antes que drive.archivos).
    const rango = (c: Concesion) => requiere?.length ? Math.min(...c.permisos.map(id => requiere.indexOf(id)).filter(i => i >= 0)) : 0
    const candidatas = a.concesiones.filter(c => !c.muerta && c.alcances.some(x => delServicio.has(x)) && sirve(c)).sort((x, y) => rango(x) - rango(y))
    if (!candidatas.length) {
      const muerta = a.concesiones.find(c => c.muerta && sirve(c))
      if (muerta) throw new FalloGoogle('invalid_grant')
      // Desmarcado en la pantalla de Google, o concedido solo un permiso vecino del servicio: falta ESE permiso.
      const vecina = requiere?.length && (requiere.some(id => a.negados.includes(id)) || a.concesiones.some(c => !c.muerta && c.permisos.some(id => permiso(id)!.servicio === servicio)))
      throw vecina ? new FalloGoogle('scope_insuficiente', { falta: [...requiere!] }) : new FalloGoogle('no_conectado')
    }
    let ultimo: FalloGoogle | null = null
    for (const c of candidatas) {
      const cache = this.accesos.get(c.id)
      if (cache && cache.vence - 60_000 > this.d.ahora()) return { token: cache.token, conc: c }
      const cliente = this.clientePorId(c.clientId)
      if (!cliente) { ultimo = new FalloGoogle('credencial_invalida'); continue }
      try {
        const t = await refrescar(this.d.fetch, cliente, c.refresh)
        this.accesos.set(c.id, { token: t.access_token, vence: this.d.ahora() + t.expires_in * 1000 })
        return { token: t.access_token, conc: c }
      } catch (e) {
        ultimo = e instanceof FalloGoogle ? e : new FalloGoogle('google')
        if (ultimo.code === 'invalid_grant') {
          // Google ya no acepta este permiso. Con el editor en modo prueba y 7 días cumplidos es la caducidad de
          // Google para apps en prueba; si no, lo quitó la persona (o Google). Las dos se arreglan reconectando.
          const expiro = cliente.verificacion.modo === 'prueba' && this.d.ahora() - c.creada >= MS_7_DIAS - 3600_000
          a = this.leer()
          const x = a.concesiones.find(y => y.id === c.id)
          if (x) { x.muerta = expiro ? 'expirado' : 'revocado'; this.guardar(a) }
          this.accesos.delete(c.id)
        }
      }
    }
    throw ultimo ?? new FalloGoogle('google')
  }

  private api(servicio: Servicio, url: string, requiere?: readonly IdPermiso[]): Promise<Record<string, unknown>> {
    return this.pedirApi(servicio, url, requiere, async r => await r.json() as Record<string, unknown>)
  }

  private async pedirApi<T>(servicio: Servicio, url: string, requiere: readonly IdPermiso[] | undefined, leerCuerpo: (r: Response) => Promise<T>): Promise<T> {
    for (let intento = 0; intento < 2; intento++) {
      const { token, conc } = await this.acceso(servicio, requiere)
      let r: Response
      try { r = await this.d.fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) }) } catch { throw new FalloGoogle('sin_red') }
      if (r.ok) return await leerCuerpo(r)
      const f = await falloApi(r)
      // 401: el token de acceso dejó de valer antes de su hora; se tira y se refresca una vez.
      if (f.code === 'invalid_grant' && intento === 0) { this.accesos.delete(conc.id); continue }
      throw f
    }
    throw new FalloGoogle('invalid_grant')
  }

  // ── Lecturas del chat (18 dic 2026; lectura.ts) ──

  /**
   * Lo que el chat pide (MCP `google` en Claude, herramientas `google_*` en Codex). Solo lectura, con el permiso que
   * cada herramienta exige. Nunca devuelve tokens: la lectura recibe funciones que ya llevan el token puesto. Un
   * `invalid_grant` marca la concesión como revocada/expirada igual que la prueba de Ajustes (la UI lo ve al instante).
   */
  async agente(nombre: unknown, args: unknown): Promise<ResultadoAgente> {
    const h = herramientaGoogle(nombre)
    const quien = typeof nombre === 'string' ? nombre.slice(0, 64) : '?'
    if (!h) return { ok: false, herramienta: quien, code: 'herramienta_desconocida', detalle: detalleParaAgente('herramienta_desconocida') }
    const a = args && typeof args === 'object' && !Array.isArray(args) ? args as Record<string, unknown> : {}
    const cuenta = this.leer().cuenta?.correo ?? null
    if (h.name === 'status_google') {
      const e = this.estado()
      const servicios = Object.fromEntries(SERVICIOS.map(s => [s, {
        estado: e.servicios[s]?.estado ?? 'desconectado',
        permisos: e.permisos.filter(p => p.servicio === s && p.concedido).map(p => p.id),
        herramientas: HERRAMIENTAS_GOOGLE.filter(x => x.servicio === s && x.requiere.some(id => e.permisos.find(p => p.id === id)?.concedido)).map(x => x.name),
      }]))
      return { ok: true, herramienta: h.name, servicio: null, cuenta, datos: { cuenta, conectado: !!cuenta, servicios, comoConectar: 'Ajustes › Google', soloLectura: true } }
    }
    try {
      const datos = await leer(h.name, a, {
        json: (s, url, req) => this.api(s, url, req),
        texto: (s, url, req) => this.pedirApi(s, url, req, async r => await r.text()),
        alcances: async (s, req) => (await this.acceso(s, req)).conc.alcances,
        ahora: () => this.d.ahora(),
      })
      return { ok: true, herramienta: h.name, servicio: h.servicio, cuenta, datos }
    } catch (e) {
      const f = e instanceof FalloGoogle ? e : new FalloGoogle('google')
      const code = f.code === 'google' && f.extra.status === 404 ? 'no_encontrado' : f.code
      // Solo lo que sirve para decidir; nunca el cuerpo crudo de Google.
      const extra = Object.fromEntries(Object.entries(f.extra).filter(([k]) => ['falta', 'api', 'proyecto'].includes(k)))
      return { ok: false, herramienta: h.name, code, detalle: detalleParaAgente(code, f.extra), ...extra }
    }
  }

  // ── Lectura de prueba (solo cifras) ──

  async probar(servicio: unknown): Promise<Record<string, unknown>> {
    if (servicio !== 'gmail' && servicio !== 'calendar' && servicio !== 'drive') return { ok: false, servicio, code: 'permiso_invalido', detalle: tr('servicio: gmail, calendar o drive.') }
    const en = new Date(this.d.ahora()).toISOString()
    try {
      const resumen = await this.leerPrueba(servicio)
      this.anotarPrueba(servicio, { ok: true, en, resumen })
      return { ok: true, servicio, resumen, en }
    } catch (e) {
      const f = e instanceof FalloGoogle ? e : new FalloGoogle('google')
      if (f.code !== 'no_conectado') this.anotarPrueba(servicio, { ok: false, en, code: f.code })
      return { ok: false, servicio, code: f.code, detalle: detalleDe(f.code), ...f.extra, en }
    }
  }

  private anotarPrueba(s: Servicio, p: Prueba): void {
    const a = this.leer()
    if (!a.cuenta) return
    a.pruebas[s] = p
    this.guardar(a)
  }

  private async leerPrueba(s: Servicio): Promise<Record<string, unknown>> {
    if (s === 'gmail') {
      const j = await this.api('gmail', 'https://gmail.googleapis.com/gmail/v1/users/me/profile')
      return { mensajes: Number(j.messagesTotal) || 0, hilos: Number(j.threadsTotal) || 0 }
    }
    if (s === 'calendar') {
      const { conc } = await this.acceso('calendar')
      const conLista = conc.alcances.includes('https://www.googleapis.com/auth/calendar.calendarlist.readonly')
      const lista = conLista ? await this.api('calendar', 'https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=250&fields=items(id)') : null
      const desde = new Date(this.d.ahora()).toISOString(), hasta = new Date(this.d.ahora() + 7 * 86400_000).toISOString()
      const ev = await this.api('calendar', `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&maxResults=250&fields=items(id),nextPageToken&timeMin=${encodeURIComponent(desde)}&timeMax=${encodeURIComponent(hasta)}`)
      const items = (x: Record<string, unknown> | null) => Array.isArray(x?.items) ? (x!.items as unknown[]).length : null
      return { calendarios: items(lista), eventosProximos7d: items(ev) ?? 0, hayMas: typeof ev.nextPageToken === 'string' }
    }
    const { conc } = await this.acceso('drive')
    const j = await this.api('drive', `https://www.googleapis.com/drive/v3/files?pageSize=100&fields=files(id),nextPageToken&q=${encodeURIComponent('trashed = false')}`)
    return { archivosVisibles: Array.isArray(j.files) ? j.files.length : 0, hayMas: typeof j.nextPageToken === 'string', alcance: conc.alcances.includes('https://www.googleapis.com/auth/drive.readonly') ? 'todo' : 'archivos' }
  }

  // ── Desconectar ──

  async desconectar(ids?: unknown): Promise<{ ok: true; revocadoEnGoogle: boolean; nota: string | null; estado: ReturnType<ConexionGoogle['estado']> }> {
    const a = this.leer()
    const lista = Array.isArray(ids) && ids.length ? ids.filter(esIdPermiso) : null
    const quedan = lista ? a.concesiones.flatMap(c => c.permisos).filter(id => !lista.includes(id)) : []
    if (!lista || !quedan.length) {
      // Todo fuera: revocar en Google cada concesión (la revocación es por app) y borrar lo local aunque falle la red.
      if (this.pendiente) this.terminarPendiente(null)
      const oks = await Promise.all(a.concesiones.map(c => revocar(this.d.fetch, c.refresh)))
      this.accesos.clear()
      this.guardar({ v: 1, cuenta: null, concesiones: [], negados: [], pruebas: {} })
      this.error = null
      const todoOk = oks.every(Boolean)
      return { ok: true, revocadoEnGoogle: todoOk, nota: todoOk ? null : tr('No se pudo avisar a Google (sin red). Arbrain ya borró su permiso; quítalo también en https://myaccount.google.com/permissions'), estado: this.estado() }
    }
    for (const c of a.concesiones) c.permisos = c.permisos.filter(id => !lista.includes(id))
    for (const c of a.concesiones.filter(c => !c.permisos.length)) this.accesos.delete(c.id)
    a.concesiones = a.concesiones.filter(c => c.permisos.length)
    a.negados = a.negados.filter(id => !lista.includes(id))
    for (const s of SERVICIOS) if (!a.concesiones.some(c => c.permisos.some(id => permiso(id)!.servicio === s))) delete a.pruebas[s]
    this.guardar(a)
    return { ok: true, revocadoEnGoogle: false, nota: tr('Arbrain dejó de usar ese permiso. Google conserva la autorización de la app mientras haya otros permisos; para quitarla del todo, desconecta todo o entra a https://myaccount.google.com/permissions'), estado: this.estado() }
  }

  // ── Cliente propio ──

  async credencial(cuerpo: Record<string, unknown>): Promise<{ status: number; cuerpo: Record<string, unknown> }> {
    if (cuerpo.quitar === true) {
      const propio = this.propio()
      if (propio) {
        const a = this.leer()
        const suyas = a.concesiones.filter(c => c.clientId === propio.clientId)
        await Promise.all(suyas.map(c => revocar(this.d.fetch, c.refresh)))
        for (const c of suyas) this.accesos.delete(c.id)
        a.concesiones = a.concesiones.filter(c => c.clientId !== propio.clientId)
        if (!a.concesiones.length) { a.cuenta = null; a.negados = []; a.pruebas = {} }
        this.guardar(a)
        rmSync(join(this.asegurarDir(), 'cliente-propio.json'), { force: true })
      }
      return { status: 200, cuerpo: { ok: true, cliente: this.estado().cliente } }
    }
    let j: unknown = null
    if (typeof cuerpo.json === 'string') { try { j = JSON.parse(cuerpo.json) } catch { j = null } }
    else if (cuerpo.json && typeof cuerpo.json === 'object') j = cuerpo.json
    else if (typeof cuerpo.ruta === 'string' && cuerpo.ruta.length < 1024) {
      try { if (statSync(cuerpo.ruta).size <= 64 * 1024) j = leerJson(cuerpo.ruta) } catch { j = null }
    }
    const c = leerClienteGoogle(j, 'propio')
    if (!c) return { status: 400, cuerpo: { code: 'credencial_invalida', error: tr('Ese archivo no es un cliente OAuth de «App de escritorio» de Google.') } }
    // Solo lo necesario, nunca el archivo tal cual (podría traer campos de más).
    this.escribirPrivado('cliente-propio.json', { installed: { client_id: c.clientId, ...(c.clientSecret ? { client_secret: c.clientSecret } : {}), project_id: c.proyecto } })
    return { status: 200, cuerpo: { ok: true, proyecto: c.proyecto } }
  }
}

function detalleDe(code: string): string {
  switch (code) {
    case 'access_denied': return tr('Dijiste que no en Google. No se conectó nada.')
    case 'admin_policy_enforced': return tr('El administrador de tu Google Workspace no permite esta app. Pídele que la autorice.')
    case 'org_internal': return tr('Este cliente de Google solo acepta cuentas de su organización.')
    case 'invalid_grant': return tr('Google ya no acepta el permiso. Vuelve a conectar.')
    case 'api_disabled': return tr('La API de este servicio está apagada en el proyecto de Google. Enciéndela y vuelve a probar.')
    case 'redirect_uri_mismatch': return tr('El cliente de Google no es de tipo «App de escritorio».')
    case 'sin_red': return tr('No hay conexión con Google.')
    case 'tiempo_agotado': return tr('Pasaron 10 minutos sin respuesta de Google. Vuelve a intentarlo.')
    case 'scope_insuficiente': return tr('Falta el permiso en Google: vuelve a conectar y deja marcada la casilla.')
    case 'credencial_invalida': return tr('Google no reconoce el cliente OAuth. Revisa el archivo del cliente.')
    case 'cuenta_incorrecta': return tr('Elegiste otra cuenta de Google. Usa la que ya está conectada o desconecta todo primero.')
    case 'cuota': return tr('Google pide esperar un momento (límite de uso). Prueba en un minuto.')
    case 'no_conectado': return tr('Ese servicio no está conectado.')
    default: return tr('Google respondió con un error. Vuelve a intentarlo.')
  }
}

/** Oído loopback real: 127.0.0.1, puerto libre, solo Host local. */
export function abrirPuertoLocal(manejar: (req: IncomingMessage, res: ServerResponse) => void): Promise<Puerto> {
  return new Promise((resolve, reject) => {
    const srv = createServer((req, res) => {
      const host = (req.headers.host ?? '').toLowerCase()
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) { res.writeHead(403); res.end(); return }
      manejar(req, res)
    })
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const dir = srv.address()
      const puerto = typeof dir === 'object' && dir ? dir.port : 0
      // Deja salir la página de «listo» antes de cortar las conexiones que sigan abiertas.
      resolve({ puerto, cerrar: () => { srv.close(); setTimeout(() => srv.closeAllConnections?.(), 1000).unref() } })
    })
  })
}
