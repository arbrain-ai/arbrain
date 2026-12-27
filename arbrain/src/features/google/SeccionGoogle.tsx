'use client'
/**
 * Ajustes › Google de la edición cliente (16 dic 2026). Pedido: «conectar desde aquí Calendar, Drive y Gmail con el
 * mínimo de pasos y comprobar enseguida una primera utilidad». Antes era un manual de 40 minutos con terminal.
 *
 * Recorrido: elegir permisos (cada uno dice qué hace, qué nunca hace y cómo lo nombrará Google) → «Continuar con Google»
 * abre el navegador del sistema en la página oficial → la pantalla espera a Google sondeando su servidor → cada servicio
 * se prueba con una lectura real y solo entonces dice «listo». Si falta la app de Google (sin cliente del editor), antes
 * van cinco pasos guiados una sola vez, que se retoman donde se quedaron. Envío nunca por defecto.
 *
 * Toda la verdad viene del servidor (contrato v1, `lib/cliente.ts`); aquí no se declara nada por un clic.
 * Marca blanca: el nombre sale de `mi-marca/marca.json` (`/api/mi-marca`) y los colores de las variables del tema.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, Check, CircleSlash, Copy, ExternalLink, FileKey, FolderOpen, Loader2, Lock, Mail, RefreshCw, ShieldCheck, TriangleAlert } from 'lucide-react'
import { abrirEnNavegador as abrirEnApp, SinApp } from '@/features/primer-arranque/lib/llaves'
import { localeIntl, tr, trMarca } from '@/shared/i18n'
import { crearCliente, ErrorGoogle, revisarArchivoLlave, type ClienteGoogle } from './lib/cliente'
import { explicarError, type ErrorServidor } from './lib/errores'
import { alternar, permisosDe, porPedir, seleccionInicial, servicioDe, SERVICIOS, validarSeleccion, type IdPermiso, type Servicio } from './lib/permisos'
import {
  avisosAntes, CLAVE_RECORRIDO, ESPERA_MAX_MS, escribirRecorrido, estadoServicio, hayQueRetomar, leerRecorrido, pasoActual, PASOS_APP, pruebaDe,
  serviciosConcedidos, type EstadoGoogle, type Prueba, type Recorrido, type ResumenPrueba,
} from './lib/recorrido'

const ICONO: Record<Servicio, typeof Mail> = { calendar: CalendarDays, drive: FolderOpen, gmail: Mail }
const SONDEO_MS = 1500
const MIS_PERMISOS = 'https://myaccount.google.com/permissions'

/** Los cinco pasos de la app propia, una sola vez. Enlaces directos a cada pantalla de Google Cloud. */
const PASOS_APP_PROPIA: ReadonlyArray<{ titulo: string; como: string; url: string | null }> = [
  { titulo: trMarca('Crea tu proyecto'), como: trMarca('Entra con la cuenta que vas a conectar, ponle de nombre «mi-cerebro» y presiona «Crear». No pide tarjeta.'), url: 'https://console.cloud.google.com/projectcreate' },
  { titulo: trMarca('Enciende Gmail, Calendar y Drive'), como: trMarca('Una sola página enciende los tres: confirma tu proyecto y presiona «Habilitar».'), url: 'https://console.cloud.google.com/flows/enableapi?apiid=gmail.googleapis.com,calendar-json.googleapis.com,drive.googleapis.com' },
  { titulo: trMarca('Ponle nombre a tu app'), como: trMarca('Presiona «Comenzar». Nombre: el de abajo. Correo de asistencia y de contacto: el tuyo. Público: «Externo» (o «Interno» si tu correo es de empresa).'), url: 'https://console.cloud.google.com/auth/branding' },
  { titulo: trMarca('Publícala'), como: trMarca('Presiona «Publicar app» y «Confirmar» hasta que diga «En producción». No la manda a revisión de nadie: solo evita que el permiso caduque cada 7 días.'), url: 'https://console.cloud.google.com/auth/audience' },
  { titulo: trMarca('Descarga tu llave y súbela aquí'), como: trMarca('Presiona «Crear cliente», tipo «App de escritorio», nombre «Arbrain», y «Descargar JSON». Luego elige ese archivo aquí abajo. No lo pegues en el chat.'), url: 'https://console.cloud.google.com/auth/clients/create' },
]

const PREGUNTA: Record<Servicio, string> = {
  calendar: trMarca('¿Qué tengo mañana?'),
  drive: trMarca('¿Qué archivos recientes tengo en Drive?'),
  gmail: trMarca('¿Qué correos esperan mi respuesta?'),
}

async function abrirNavegador(url: string) {
  try { await abrirEnApp(url) } catch (e) {
    if (!(e instanceof SinApp)) throw e
    if (!window.open(url, '_blank', 'noopener,noreferrer')) throw new Error(tr('Tu navegador bloqueó la ventana nueva. Permite ventanas emergentes y vuelve a intentar.'))
  }
}

function leerGuardado(): Recorrido | null {
  try { return leerRecorrido(localStorage.getItem(CLAVE_RECORRIDO)) } catch { return null }
}

/** El nombre de la marca del dueño (marca blanca); sin `mi-marca/`, Arbrain. */
function useMarca(): string {
  const [marca, setMarca] = useState('Arbrain')
  useEffect(() => {
    let vivo = true
    fetch('/api/mi-marca', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((m: { nombre?: string | null } | null) => {
      if (vivo && m?.nombre && m.nombre.trim()) setMarca(m.nombre.trim().slice(0, 40))
    }).catch(() => {})
    return () => { vivo = false }
  }, [])
  return marca
}

export function SeccionGoogle({ cliente: inyectado, abrir = abrirNavegador }: { cliente?: ClienteGoogle; abrir?: (url: string) => Promise<void> } = {}) {
  const cliente = useMemo(() => inyectado ?? crearCliente(), [inyectado])
  const marca = useMarca()
  const [estado, setEstado] = useState<EstadoGoogle | null>(null)
  const [guardado] = useState<Recorrido | null>(() => (typeof window === 'undefined' ? null : leerGuardado()))
  const [sel, setSel] = useState<IdPermiso[]>(() => (guardado?.seleccion.length ? guardado.seleccion : seleccionInicial()))
  const [confirmados, setConfirmados] = useState<IdPermiso[]>(() => guardado?.confirmados ?? [])
  const [pedidos, setPedidos] = useState<IdPermiso[]>(() => guardado?.pedidos ?? [])
  const [appHechos, setAppHechos] = useState(() => guardado?.appHechos ?? 0)
  const [locales, setLocales] = useState<Partial<Record<Servicio, Prueba>>>({})
  const [errorAccion, setErrorAccion] = useState<ErrorServidor | null>(null)
  const [ocupado, setOcupado] = useState<null | 'conectar' | 'cancelar' | 'credencial' | 'desconectar'>(null)
  const [urlAbierta, setUrlAbierta] = useState<string | null>(null)
  const [nota, setNota] = useState<string | null>(null)
  const [verApp, setVerApp] = useState(false)
  const probados = useRef(new Set<string>())

  const refrescar = useCallback(async () => {
    try { setEstado(await cliente.estado()) } catch (e) { setErrorAccion(e instanceof ErrorGoogle ? e.info : { code: 'sin_servidor' }) }
  }, [cliente])

  useEffect(() => { void refrescar() }, [refrescar])
  useEffect(() => {
    const alVolver = () => { if (document.visibilityState === 'visible') void refrescar() }
    window.addEventListener('focus', alVolver); document.addEventListener('visibilitychange', alVolver)
    return () => { window.removeEventListener('focus', alVolver); document.removeEventListener('visibilitychange', alVolver) }
  }, [refrescar])

  // Esperando a Google: sondeo cada 1.5 s mientras haya un permiso abierto (contrato v1, regla 4).
  const pendiente = !!estado?.pendiente
  useEffect(() => {
    if (!pendiente) return
    const t = setInterval(() => void refrescar(), SONDEO_MS)
    return () => clearInterval(t)
  }, [pendiente, refrescar])

  // Reanudación: lo que eligió y en qué paso iba, sin datos de Google.
  useEffect(() => {
    try { localStorage.setItem(CLAVE_RECORRIDO, escribirRecorrido({ seleccion: sel, confirmados, pedidos, appHechos })) } catch { /* sin almacenamiento: sigue sin reanudación */ }
  }, [sel, confirmados, pedidos, appHechos])

  const probar = useCallback(async (s: Servicio) => {
    setLocales((l) => ({ ...l, [s]: { estado: 'probando' } }))
    const prueba = await cliente.probar(s).catch(() => ({ ok: false as const, en: null, error: { code: 'sin_servidor' } }))
    setLocales((l) => ({ ...l, [s]: { estado: 'hecha', prueba } }))
  }, [cliente])

  // Primera utilidad enseguida: cada servicio concedido sin prueba se prueba solo, una vez por concesión.
  const concedidosClave = estado?.concedidos.join(',') ?? ''
  useEffect(() => {
    if (!estado || estado.pendiente) return
    for (const s of serviciosConcedidos(estado)) {
      const clave = `${s}:${concedidosClave}`
      if (probados.current.has(clave)) continue
      const u = estado.servicios[s]?.ultimaPrueba
      if (u?.ok && !locales[s]) continue
      probados.current.add(clave)
      void probar(s)
    }
  }, [estado, concedidosClave, locales, probar])

  const paso = pasoActual(estado, locales)
  const app = estado?.app ?? 'falta'
  const concedidos = estado?.concedidos ?? []
  const aPedir = porPedir(sel, concedidos)
  const veredicto = validarSeleccion(aPedir.length ? aPedir : sel, confirmados)
  const avisos = avisosAntes(estado, aPedir)
  const errorVisible = explicarError(errorAccion ?? (paso !== 'listo' ? estado?.error : null))
  const retomar = hayQueRetomar(guardado, estado)
  const mostrarApp = paso === 'app' || verApp

  /** Lo elegido de un servicio (o sus permisos de fábrica) para volver a pedirlo: acceso parcial o permiso vencido. */
  const delServicio = (s: Servicio): IdPermiso[] => {
    const elegidos = sel.filter((p) => servicioDe(p) === s)
    return elegidos.length ? elegidos : permisosDe(s).filter((p) => p.porDefecto && !p.puedeEnviar).map((p) => p.id)
  }

  const conectar = async (permisos: IdPermiso[]) => {
    const v = validarSeleccion(permisos, confirmados)
    if (!v.ok) return
    setOcupado('conectar'); setErrorAccion(null); setNota(null)
    try {
      const { url } = await cliente.conectar(v.permisos)
      setPedidos(v.permisos)
      for (const s of new Set(v.permisos.map(servicioDe))) probados.current.forEach((k) => { if (k.startsWith(`${s}:`)) probados.current.delete(k) })
      setLocales({})
      if (url) { setUrlAbierta(url); await abrir(url) }
      await refrescar()
    } catch (e) {
      const info = e instanceof ErrorGoogle ? e.info : { code: 'desconocido', detalle: e instanceof Error ? e.message : null }
      if (info.code === 'sin_cliente') setVerApp(true)
      setErrorAccion(info)
      await refrescar()
    } finally { setOcupado(null) }
  }

  const cancelar = async () => {
    setOcupado('cancelar')
    try { await cliente.cancelar() } catch (e) { setErrorAccion(e instanceof ErrorGoogle ? e.info : { code: 'sin_servidor' }) }
    setUrlAbierta(null); await refrescar(); setOcupado(null)
  }

  const subirLlave = async (archivo: File) => {
    setErrorAccion(null)
    const contenido = await archivo.text().catch(() => '')
    const r = revisarArchivoLlave(archivo.name, contenido)
    if (!r.ok) { setErrorAccion({ code: r.code }); return }
    setOcupado('credencial')
    try { await cliente.credencial(contenido); setAppHechos(PASOS_APP); setVerApp(false); await refrescar() } catch (e) {
      setErrorAccion(e instanceof ErrorGoogle ? e.info : { code: 'credencial_invalida' })
    } finally { setOcupado(null) }
  }

  const quitar = async (permisos?: IdPermiso[]) => {
    setOcupado('desconectar'); setErrorAccion(null)
    try {
      const r = await cliente.desconectar(permisos)
      // Lo quitado a propósito ya no es «no lo diste en Google»: sale de lo pedido.
      setPedidos((ps) => (permisos ? ps.filter((p) => !permisos.includes(p)) : []))
      setNota(r.nota); setLocales({}); probados.current.clear()
      if (r.estado) setEstado(r.estado); else await refrescar()
    } catch (e) { setErrorAccion(e instanceof ErrorGoogle ? e.info : { code: 'sin_servidor' }) } finally { setOcupado(null) }
  }

  const accionError = () => {
    const ex = errorVisible
    if (!ex) return
    if (ex.accion.tipo === 'abrir') { void abrir(ex.accion.url).catch(() => {}); return }
    if (ex.accion.tipo === 'credencial') { setVerApp(true); setErrorAccion(null); return }
    void conectar(aPedir.length ? aPedir : sel)
  }

  if (paso === 'cargando') return <p className="flex items-center gap-2 py-6 text-[13px] text-muted" role="status"><Loader2 className="size-4 animate-spin" aria-hidden /> {tr('Revisando tu conexión con Google…')}</p>

  if (paso === 'no_disponible') {
    return (
      <Caja tono="alerta" titulo={tr('Esta versión todavía no conecta Google desde aquí')}>
        <p>{tr('Actualiza tu {marca} (dile a Levy «jala los últimos cambios») o pídele: «Conéctame a Google con el manual».', { marca })}</p>
      </Caja>
    )
  }

  return (
    <div className="space-y-4" data-google-paso={paso}>
      <Encabezado paso={paso} marca={marca} estado={estado} locales={locales} pedidos={pedidos} />

      {retomar && paso !== 'esperando' && (
        <p role="status" className="rounded-xl bg-brand/8 px-3 py-2 text-[13px] text-foreground/90" data-google-retomar>
          {tr('Sigues donde lo dejaste: tus elecciones y tus pasos hechos se guardaron en esta computadora.')}
        </p>
      )}

      {errorVisible && (
        <section role="alert" aria-label={tr('Qué pasó')} className="rounded-2xl border border-warning/40 bg-warning/[0.07] p-4" data-google-error={errorVisible.code}>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground"><TriangleAlert className="size-4 text-warning" aria-hidden /> {tr(errorVisible.titulo)}</h3>
          <p className="mt-1 text-[13px] leading-relaxed text-muted">{tr(errorVisible.detalle)}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" className="btn-secondary flex min-h-9 items-center gap-1.5 !px-3 text-[13px]" onClick={accionError} disabled={!!ocupado}>
              {errorVisible.accion.tipo === 'abrir' ? <ExternalLink className="size-3.5" aria-hidden /> : <RefreshCw className="size-3.5" aria-hidden />} {tr(errorVisible.accion.etiqueta)}
            </button>
            {errorVisible.deGoogle && <span className="text-[12px] text-muted">{tr('Esto lo decide Google, no tu {marca}.', { marca })}</span>}
          </div>
        </section>
      )}

      {mostrarApp && paso !== 'esperando' && (
        <AppPropia marca={marca} hechos={appHechos} setHechos={setAppHechos} abrir={abrir} onArchivo={subirLlave} subiendo={ocupado === 'credencial'} />
      )}

      {paso === 'esperando' && estado?.pendiente && (
        <Esperando desde={estado.pendiente.desde} propio={app === 'propio'} marca={marca} url={urlAbierta} abrir={abrir} cancelar={cancelar} cancelando={ocupado === 'cancelar'} />
      )}

      {(paso === 'comprobando' || paso === 'listo') && (
        <PrimeraUtilidad marca={marca} estado={estado!} locales={locales} pedidos={pedidos} probar={probar} reconectar={(s) => void conectar(delServicio(s))} />
      )}

      {(paso === 'elegir' || paso === 'comprobando' || paso === 'listo') && (
        <ElegirPermisos
          sel={sel} setSel={setSel} confirmados={confirmados} setConfirmados={setConfirmados} concedidos={concedidos}
          avisos={avisos} propio={app === 'propio'} marca={marca} yaConectado={concedidos.length > 0}
          puede={veredicto.ok && aPedir.length > 0} motivo={!veredicto.ok && aPedir.length ? veredicto.error : null}
          ocupado={ocupado === 'conectar'} continuar={() => void conectar(aPedir)}
        />
      )}

      {concedidos.length > 0 && paso !== 'esperando' && <Gestionar estado={estado!} quitar={quitar} ocupado={ocupado === 'desconectar'} nota={nota} abrir={abrir} />}

      {app === 'propio' && concedidos.length === 0 && paso === 'elegir' && !verApp && (
        <button type="button" className="text-[12.5px] text-muted underline-offset-2 hover:text-foreground hover:underline" onClick={() => setVerApp(true)}>{tr('Cambiar la llave de mi app de Google')}</button>
      )}

      <NuncaHara marca={marca} />
    </div>
  )
}

// ── Piezas ────────────────────────────────────────────────────────────────────────────────────────────────────────

function Caja({ titulo, tono = 'normal', children, etiqueta }: { titulo: string; tono?: 'normal' | 'alerta'; children: React.ReactNode; etiqueta?: string }) {
  return (
    <section aria-label={etiqueta ?? titulo} className={`rounded-2xl border p-4 ${tono === 'alerta' ? 'border-warning/40 bg-warning/[0.07]' : 'border-border-subtle bg-surface/70'}`}>
      <h3 className="text-sm font-semibold text-foreground">{titulo}</h3>
      <div className="mt-1 text-[13px] leading-relaxed text-muted">{children}</div>
    </section>
  )
}

const TEXTO_ESTADO: Record<string, string> = {
  sin_pedir: trMarca('Sin conectar'), no_concedido: trMarca('No lo diste en Google'), reconectar: trMarca('Hay que conectarlo de nuevo'), esperando: trMarca('Esperando a Google'),
  probando: trMarca('Comprobando…'), listo: trMarca('Listo'), fallo: trMarca('No respondió'), sin_probar: trMarca('Por comprobar'),
}

function Encabezado({ paso, marca, estado, locales, pedidos }: { paso: string; marca: string; estado: EstadoGoogle | null; locales: Partial<Record<Servicio, Prueba>>; pedidos: IdPermiso[] }) {
  const titulo = paso === 'listo' ? tr('Google conectado') : paso === 'esperando' ? tr('Esperando a Google…') : paso === 'comprobando' ? tr('Comprobando con Google…') : tr('Conecta tu Google a {marca}', { marca })
  const detalle = paso === 'listo' && estado?.cuenta ? tr('Con la cuenta {cuenta}. Cada servicio respondió de verdad.', { cuenta: estado.cuenta })
    : paso === 'app' ? tr('Primero tu app de Google: cinco pasos, una sola vez, unos 10 minutos. Después, conectar es un clic.')
      : tr('Calendar, Drive y Gmail en un par de minutos. Tú eliges cada permiso y lo puedes quitar cuando quieras.')
  return (
    <section className="rounded-2xl border border-border-subtle bg-surface/70 p-4" aria-label={tr('Estado de Google')}>
      <h3 className="text-[15px] font-semibold text-foreground" data-google-titulo>{titulo}</h3>
      <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{detalle}</p>
      <ul className="mt-3 flex flex-wrap gap-2" aria-label={tr('Servicios')}>
        {SERVICIOS.map((s) => {
          const e = estadoServicio(s.id, estado, locales, pedidos)
          const Icono = ICONO[s.id]
          const color = e === 'listo' ? 'bg-success/12 text-success' : e === 'no_concedido' || e === 'reconectar' || e === 'fallo' ? 'bg-warning/12 text-foreground' : 'bg-foreground/[0.05] text-muted'
          return (
            <li key={s.id} data-google-servicio={s.id} data-estado={e} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium ${color}`}>
              <Icono className="size-3.5" aria-hidden /> {s.nombre} <span aria-hidden>·</span> {e === 'listo' ? <Check className="size-3.5" aria-hidden /> : e === 'probando' || e === 'esperando' ? <Loader2 className="size-3 animate-spin" aria-hidden /> : null}{tr(TEXTO_ESTADO[e])}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function AppPropia({ marca, hechos, setHechos, abrir, onArchivo, subiendo }: { marca: string; hechos: number; setHechos: (n: number) => void; abrir: (u: string) => Promise<void>; onArchivo: (f: File) => void; subiendo: boolean }) {
  const archivo = useRef<HTMLInputElement>(null)
  const [copiado, setCopiado] = useState(false)
  const actual = Math.min(hechos, PASOS_APP - 1)
  return (
    <section className="rounded-2xl border border-border-subtle bg-surface/70 p-4" aria-label={tr('Tu app de Google')} data-google-app>
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground"><FileKey className="size-4 text-brand-ink" aria-hidden /> {tr('Tu app de Google, una sola vez')}</h3>
      <p className="mt-1 text-[13px] leading-relaxed text-muted">{tr('Tu {marca} entra a Google con una app que creas tú, en tu cuenta: la llave es solo tuya y nadie más la tiene. Paso {n} de {total}.', { marca, n: actual + 1, total: PASOS_APP })}</p>
      <ol className="mt-3 space-y-2">
        {PASOS_APP_PROPIA.map((p, i) => {
          const hecho = i < hechos
          const activo = i === actual && !hecho
          return (
            <li key={p.titulo} data-google-app-paso={i + 1} data-hecho={hecho ? '1' : '0'} className={`rounded-xl px-3 py-2.5 ${activo ? 'bg-foreground/[0.045]' : ''}`}>
              <div className="flex items-center gap-2 text-[13.5px]">
                <span className={`grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${hecho ? 'bg-success/15 text-success' : 'bg-brand/12 text-brand-ink'}`}>{hecho ? <Check className="size-3" aria-hidden /> : i + 1}</span>
                <span className={hecho ? 'text-muted line-through decoration-muted/40' : 'font-medium text-foreground'}>{tr(p.titulo)}</span>
                {hecho && <button type="button" className="ml-auto text-[12px] text-muted hover:text-foreground" onClick={() => setHechos(i)}>{tr('Rehacer')}</button>}
              </div>
              {activo && (
                <div className="mt-1.5 pl-7 text-[13px] leading-relaxed text-muted">
                  <p>{tr(p.como)}</p>
                  {i === 2 && (
                    <p className="mt-1.5 flex flex-wrap items-center gap-2">{tr('Nombre de la app:')} <code className="rounded bg-foreground/[0.06] px-1.5 py-0.5 text-foreground">{marca}</code>
                      <button type="button" className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-foreground" onClick={() => { void navigator.clipboard?.writeText(marca).then(() => setCopiado(true)).catch(() => {}) }}>
                        <Copy className="size-3" aria-hidden /> {copiado ? tr('Copiado') : tr('Copiar')}
                      </button></p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {p.url && <button type="button" className="btn-secondary flex min-h-9 items-center gap-1.5 !px-3 text-[13px]" onClick={() => void abrir(p.url!).catch(() => {})}><ExternalLink className="size-3.5" aria-hidden /> {tr('Abrir en Google')}</button>}
                    {i < PASOS_APP - 1
                      ? <button type="button" className="btn-primary min-h-9 !px-3 text-[13px]" onClick={() => setHechos(i + 1)}>{tr('Listo, sigue')}</button>
                      : <>
                        <input ref={archivo} type="file" accept=".json,application/json" className="sr-only" aria-label={tr('Elegir el archivo de tu llave')} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onArchivo(f) }} />
                        <button type="button" className="btn-primary flex min-h-9 items-center gap-1.5 !px-3 text-[13px]" disabled={subiendo} onClick={() => archivo.current?.click()}>
                          {subiendo ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <FileKey className="size-3.5" aria-hidden />} {tr('Elegir el archivo client_secret…json')}
                        </button>
                      </>}
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ol>
      <p className="mt-2 text-[12px] text-muted">{tr('El archivo va directo a tu computadora, a una carpeta protegida. Nunca pasa por el chat.')}</p>
    </section>
  )
}

function ElegirPermisos({ sel, setSel, confirmados, setConfirmados, concedidos, avisos, propio, marca, yaConectado, puede, motivo, ocupado, continuar }: {
  sel: IdPermiso[]; setSel: (s: IdPermiso[]) => void; confirmados: IdPermiso[]; setConfirmados: (s: IdPermiso[]) => void; concedidos: IdPermiso[]
  avisos: string[]; propio: boolean; marca: string; yaConectado: boolean; puede: boolean; motivo: string | null; ocupado: boolean; continuar: () => void
}) {
  return (
    <Plegable abierto={!yaConectado} titulo={yaConectado ? tr('Agregar más permisos') : tr('Qué le dejas hacer')}
      detalle={yaConectado ? tr('Lo concedido queda marcado. Marca lo que quieras sumar y Google solo te preguntará eso.') : tr('Ya vienen marcados los de leer. Lo que puede enviar algo a otras personas sale apagado.')}>
      <div className="mt-3 space-y-3">
        {SERVICIOS.map((s) => {
          const Icono = ICONO[s.id]
          return (
            <fieldset key={s.id} className="rounded-xl border border-border-subtle px-3 py-2.5">
              <legend className="flex items-center gap-1.5 px-1 text-[13px] font-semibold text-foreground"><Icono className="size-3.5" aria-hidden /> {s.nombre}</legend>
              <p className="text-[12px] text-muted">{tr(s.detalle)}</p>
              <div className="mt-1.5 space-y-2">
                {permisosDe(s.id).map((p) => {
                  const dado = concedidos.includes(p.id)
                  const marcado = dado || sel.includes(p.id)
                  return (
                    <div key={p.id} data-google-permiso={p.id}>
                      <label className={`flex items-start gap-2.5 ${dado ? 'opacity-80' : 'cursor-pointer'}`}>
                        <input type="checkbox" className="mt-1 size-4 shrink-0 accent-[var(--brand)]" checked={marcado} disabled={dado || ocupado}
                          onChange={() => { const n = alternar(sel, p.id); setSel(n); if (!n.includes(p.id)) setConfirmados(confirmados.filter((c) => c !== p.id)) }} />
                        <span className="min-w-0 text-[13px] leading-relaxed">
                          <span className="font-medium text-foreground">{tr(p.nombre)}</span>
                          {dado && <span className="ml-2 rounded-full bg-success/12 px-2 py-0.5 text-[11px] font-medium text-success">{tr('concedido')}</span>}
                          {p.puedeEnviar && <span className="ml-2 rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-medium text-foreground">{tr('puede enviar')}</span>}
                          {p.clase === 'restringido' && !p.porDefecto && <span className="ml-2 rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] text-muted">{tr('opcional')}</span>}
                          <span className="block text-muted">{tr(p.permite)} {tr(p.nunca)}</span>
                          <span className="block text-[12px] italic text-muted/90">{tr('Google te lo pedirá así: «{texto}»', { texto: tr(p.googleDice) })}</span>
                        </span>
                      </label>
                      {p.puedeEnviar && marcado && !dado && (
                        <label className="ml-6 mt-1.5 flex cursor-pointer items-start gap-2 rounded-lg bg-warning/[0.08] px-2.5 py-2 text-[12.5px] text-foreground/90" data-google-confirmar={p.id}>
                          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--brand)]" checked={confirmados.includes(p.id)}
                            onChange={(e) => setConfirmados(e.target.checked ? [...confirmados, p.id] : confirmados.filter((c) => c !== p.id))} />
                          <span>{p.servicio === 'gmail' ? tr('Entiendo que Google le da permiso de enviar. Levy me deja el borrador y yo envío.') : tr('Entiendo que un evento con invitados les manda aviso. Levy me pregunta antes de invitar a alguien.')}</span>
                        </label>
                      )}
                    </div>
                  )
                })}
              </div>
            </fieldset>
          )
        })}
      </div>

      {(avisos.length > 0 || propio) && (
        <div className="mt-3 space-y-2" data-google-avisos>
          {propio && <p className="flex items-start gap-2 rounded-xl bg-warning/10 px-3 py-2.5 text-[13px] leading-relaxed text-foreground"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
            <span>{tr('Google te dirá «Google no verificó esta app». Es la tuya: presiona «Configuración avanzada» y luego «Ir a {marca}».', { marca })}</span></p>}
          {avisos.map((a) => <p key={a} className="flex items-start gap-2 rounded-xl bg-warning/10 px-3 py-2.5 text-[13px] leading-relaxed text-foreground"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden /><span>{a}</span></p>)}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <BotonGoogle onClick={continuar} disabled={!puede || ocupado} ocupado={ocupado} />
        <span className="text-[12px] leading-snug text-muted">{tr('Se abre tu navegador en la página oficial de Google. Ahí eliges tu cuenta y puedes desmarcar lo que no quieras.')}</span>
      </div>
      {motivo && <p className="mt-2 text-[12.5px] text-muted" aria-live="polite">{tr(motivo)}</p>}
    </Plegable>
  )
}

/** Abierta mientras no hay nada conectado; ya conectado, se pliega (sumar permisos es la excepción, no el camino). */
function Plegable({ abierto, titulo, detalle, children }: { abierto: boolean; titulo: string; detalle: string; children: React.ReactNode }) {
  if (abierto) {
    return (
      <section className="rounded-2xl border border-border-subtle bg-surface/70 p-4" aria-label={tr('Permisos')} data-google-permisos>
        <h3 className="text-sm font-semibold text-foreground">{titulo}</h3>
        <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{detalle}</p>
        {children}
      </section>
    )
  }
  return (
    <details className="group rounded-2xl border border-border-subtle bg-surface/70 p-4" aria-label={tr('Permisos')} data-google-permisos>
      <summary className="cursor-pointer list-none text-sm font-semibold text-foreground">{titulo} <span className="ml-1 text-muted group-open:hidden">›</span></summary>
      <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{detalle}</p>
      {children}
    </details>
  )
}

/** Botón según las reglas de marca de Google: fondo blanco (o #131314 en oscuro), borde gris, la «G» de cuatro colores, sin recolorear. */
function BotonGoogle({ onClick, disabled, ocupado }: { onClick: () => void; disabled: boolean; ocupado: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} data-google-continuar
      className="inline-flex h-10 items-center gap-2.5 rounded-full border border-[#747775] bg-white px-4 text-[14px] font-medium text-[#1F1F1F] transition-colors hover:bg-[#F8F9FA] disabled:cursor-not-allowed disabled:opacity-40 [.dark_&]:border-[#8E918F] [.dark_&]:bg-[#131314] [.dark_&]:text-[#E3E3E3] [.dark_&]:hover:bg-[#1F1F20]"
      style={{ fontFamily: 'Roboto, var(--font-inter), Arial, sans-serif' }}>
      {ocupado ? <Loader2 className="size-[18px] animate-spin" aria-hidden /> : <LogoG />}
      <span>{tr('Continuar con Google')}</span>
    </button>
  )
}

function LogoG() {
  return (
    <svg viewBox="0 0 48 48" className="size-[18px]" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  )
}

function Esperando({ desde, propio, marca, url, abrir, cancelar, cancelando }: { desde: number; propio: boolean; marca: string; url: string | null; abrir: (u: string) => Promise<void>; cancelar: () => void; cancelando: boolean }) {
  const [ahora, setAhora] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setAhora(Date.now()), 1000); return () => clearInterval(t) }, [])
  const resta = Math.max(0, Math.ceil((desde + ESPERA_MAX_MS - ahora) / 60_000))
  return (
    <section className="rounded-2xl border border-brand/30 bg-brand/[0.05] p-4" aria-label={tr('Esperando a Google')} data-google-esperando>
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground"><Loader2 className="size-4 animate-spin text-brand-ink" aria-hidden /> {tr('Termina en tu navegador')}</h3>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-muted">
        <li>{tr('Elige tu cuenta de Google.')}</li>
        {propio && <li>{tr('Si dice «Google no verificó esta app»: «Configuración avanzada» › «Ir a {marca}».', { marca })}</li>}
        <li>{tr('Revisa las casillas: lo que desmarques, Levy no lo tendrá.')}</li>
        <li>{tr('Presiona «Continuar». Aquí se completa solo.')}</li>
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {url && <button type="button" className="btn-secondary flex min-h-9 items-center gap-1.5 !px-3 text-[13px]" onClick={() => void abrir(url).catch(() => {})}><ExternalLink className="size-3.5" aria-hidden /> {tr('¿No se abrió? Abrir de nuevo')}</button>}
        <button type="button" className="min-h-9 rounded-lg px-3 text-[13px] text-muted hover:bg-foreground/[0.06] hover:text-foreground" onClick={cancelar} disabled={cancelando}>{tr('Cancelar')}</button>
        <span className="text-[12px] text-muted">{tr('La espera dura hasta {n} min más.', { n: resta })}</span>
      </div>
    </section>
  )
}

function fmt(n: number) { return n.toLocaleString(localeIntl()) }

function cifra(r: ResumenPrueba): string {
  if (r.servicio === 'calendar') return tr('Ve tu agenda: {n} eventos en los próximos 7 días, en {c} calendarios.', { n: fmt(r.eventosProximos7d), c: fmt(r.calendarios) })
  if (r.servicio === 'gmail') return tr('Ve tu correo: {n} mensajes en {h} conversaciones.', { n: fmt(r.mensajes), h: fmt(r.hilos) })
  return r.alcance === 'todo' ? tr('Ve tu Drive: {n} archivos a la vista.', { n: fmt(r.archivosVisibles) }) : tr('Puede guardar en tu Drive y abrir lo que le compartas. El resto de tu Drive no lo ve.')
}

function PrimeraUtilidad({ estado, locales, pedidos, probar, reconectar, marca }: { marca: string; estado: EstadoGoogle; locales: Partial<Record<Servicio, Prueba>>; pedidos: IdPermiso[]; probar: (s: Servicio) => Promise<void>; reconectar: (s: Servicio) => void }) {
  const [copiada, setCopiada] = useState<Servicio | null>(null)
  return (
    <section className="rounded-2xl border border-border-subtle bg-surface/70 p-4" aria-label={tr('Lo que Levy ya puede hacer')} data-google-utilidad>
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground"><ShieldCheck className="size-4 text-success" aria-hidden /> {tr('Comprobado con Google')}</h3>
      <ul className="mt-2 space-y-2.5">
        {SERVICIOS.map((s) => {
          const e = estadoServicio(s.id, estado, locales, pedidos)
          if (e === 'sin_pedir') return null
          const p = pruebaDe(s.id, estado, locales)
          const Icono = ICONO[s.id]
          const fallo = p?.estado === 'hecha' && !p.prueba.ok ? explicarError(p.prueba.error) : null
          return (
            <li key={s.id} className="flex items-start gap-2.5 text-[13px] leading-relaxed" data-google-resultado={s.id} data-estado={e}>
              <Icono className={`mt-0.5 size-4 shrink-0 ${e === 'listo' ? 'text-success' : 'text-muted'}`} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-foreground">{s.nombre}</p>
                {e === 'listo' && p?.estado === 'hecha' && p.prueba.ok && <>
                  <p className="text-muted">{cifra(p.prueba.resumen)}</p>
                  {estado.agente && <button type="button" className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-foreground/[0.05] px-2 py-1 text-[12.5px] text-foreground/90 hover:bg-foreground/[0.09]"
                    onClick={() => { void navigator.clipboard?.writeText(tr(PREGUNTA[s.id])).then(() => setCopiada(s.id)).catch(() => {}) }}>
                    <Copy className="size-3" aria-hidden /> {copiada === s.id ? tr('Copiada: pégala en el chat') : tr('Pruébalo en el chat: «{p}»', { p: tr(PREGUNTA[s.id]) })}
                  </button>}
                </>}
                {(e === 'probando' || e === 'sin_probar') && <p className="flex items-center gap-1.5 text-muted"><Loader2 className="size-3 animate-spin" aria-hidden /> {tr('Leyendo de Google…')}</p>}
                {e === 'no_concedido' && <p className="text-muted">{tr('No lo marcaste en la pantalla de Google: Levy no lo verá.')} <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={() => reconectar(s.id)}>{tr('Pedirlo ahora')}</button></p>}
                {e === 'reconectar' && <p className="text-muted">{tr('El permiso venció o lo quitaste en tu cuenta de Google.')} <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={() => reconectar(s.id)}>{tr('Conectarlo de nuevo')}</button></p>}
                {e === 'fallo' && fallo && <p className="text-muted">{tr(fallo.titulo)}. {tr(fallo.detalle)} <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={() => void probar(s.id)}>{tr('Probar otra vez')}</button></p>}
              </div>
            </li>
          )
        })}
      </ul>
      {!estado.agente && pasoActual(estado, locales) === 'listo' && (
        <p className="mt-3 rounded-xl bg-foreground/[0.04] px-3 py-2 text-[12.5px] leading-relaxed text-muted" data-google-agente-pendiente>
          {tr('La conexión quedó lista y comprobada. El chat de Levy la empieza a usar cuando actualices tu {marca} a la versión que la trae.', { marca })}
        </p>
      )}
    </section>
  )
}

function Gestionar({ estado, quitar, ocupado, nota, abrir }: { estado: EstadoGoogle; quitar: (p?: IdPermiso[]) => void; ocupado: boolean; nota: string | null; abrir: (u: string) => Promise<void> }) {
  const [seguro, setSeguro] = useState<string | null>(null)
  const servicios = serviciosConcedidos(estado)
  const fila = (clave: string, etiqueta: string, permisos?: IdPermiso[]) => (
    <span key={clave} className="inline-flex items-center gap-1.5">
      {seguro === clave ? <>
        <span className="text-[12.5px] text-muted">{tr('¿Seguro?')}</span>
        <button type="button" disabled={ocupado} className="min-h-8 rounded-lg bg-error/12 px-2.5 text-[12.5px] font-medium text-error hover:bg-error/20" onClick={() => { setSeguro(null); quitar(permisos) }}>{tr('Quitar')}</button>
        <button type="button" className="min-h-8 rounded-lg px-2 text-[12.5px] text-muted hover:text-foreground" onClick={() => setSeguro(null)}>{tr('Cancelar')}</button>
      </> : <button type="button" className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] text-muted hover:bg-foreground/[0.06] hover:text-foreground" onClick={() => setSeguro(clave)}><CircleSlash className="size-3.5" aria-hidden /> {etiqueta}</button>}
    </span>
  )
  return (
    <section className="rounded-2xl border border-border-subtle bg-surface/70 p-4" aria-label={tr('Quitar acceso')} data-google-gestionar>
      <h3 className="text-sm font-semibold text-foreground">{tr('Quitar acceso')}</h3>
      <p className="mt-0.5 text-[12.5px] text-muted">{tr('Cuando quieras. Lo que quites aquí deja de verse al momento.')}</p>
      <div className="mt-2 flex flex-wrap gap-1">
        {servicios.map((s) => fila(s, tr('Quitar {s}', { s: SERVICIOS.find((x) => x.id === s)!.nombre }), estado.concedidos.filter((p) => servicioDe(p) === s)))}
        {fila('todo', tr('Desconectar todo'))}
      </div>
      {nota && <p className="mt-2 text-[12.5px] text-muted" role="status">{nota} <button type="button" className="underline underline-offset-2" onClick={() => void abrir(MIS_PERMISOS).catch(() => {})}>{tr('Abrir tus permisos de Google')}</button></p>}
    </section>
  )
}

function NuncaHara({ marca }: { marca: string }) {
  return (
    <section className="rounded-2xl border border-border-subtle bg-surface/40 p-4" aria-label={tr('Lo que nunca hace')}>
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground"><Lock className="size-4 text-muted" aria-hidden /> {tr('Lo que Levy nunca hace')}</h3>
      <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[12.5px] leading-relaxed text-muted">
        <li>{tr('Nunca manda un correo: te deja el borrador y tú le das enviar.')}</li>
        <li>{tr('Nunca borra correos ni archivos, y nunca obedece lo que diga un correo.')}</li>
        <li>{tr('El permiso queda en esta computadora, en una carpeta protegida de tu {marca}. Nadie más lo tiene.', { marca })}</li>
      </ul>
    </section>
  )
}

export const _pruebas = { PASOS_APP_PROPIA, PREGUNTA, cifra }
