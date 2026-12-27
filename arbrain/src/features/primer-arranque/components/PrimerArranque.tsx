'use client'
/**
 * Primer arranque de Arbrain para alumnos (11 oct 2026; SPEC del empaquetado › MISIÓN 1-6).
 *
 * Hasta siete pasos, en este orden: bienvenida → idioma y voz → aviso de privacidad, términos y licencia → tus llaves → autonomía →
 * monitoreo de cohorte → listo (entra al chat con el primer mensaje de Levy). Referentes: el primer arranque de Claude
 * Desktop y el de Raycast: una idea por pantalla, lo seguro es el botón principal, todo se puede cambiar en Ajustes.
 * Lo decidido en cada paso se guarda al continuar; volver atrás no pierde nada. v1.1 (12 oct): el paso de monitoreo
 * solo aparece si este build tiene a dónde enviar (`pasosVisibles`); el de llaves es «Conectar con OpenRouter».
 * A/B ronda 2: la prueba de la llave es de todo el arranque. Sin crédito, el botón dice «Continuar sin crédito» y
 * «Listo» lo marca en ámbar con «Recargar en OpenRouter» ahí mismo (y prueba de nuevo al volver a la ventana).
 * 0.2.15 (29 oct 2026, docs/builds/autonomia-alumno-2026-10-29): el paso «autonomía» decide en una pantalla cuánto
 * pregunta Levy. «Autónomo» aparece marcado (recomendado) con sus dos casillas vacías (clickwrap): sin las dos,
 * «Continuar» no avanza. El texto, su versión y su huella vienen del daemon y vuelven a él al aceptar. Computer use
 * (0.1.2: macOS y Windows) es una casilla dentro de ese paso; en Linux no aparece.
 * 31 oct 2026 (Daniel: «que sea default el modo oscuro con los botones tan hermosos como el botón de enviar»): la
 * bienvenida es oscura salvo que la persona haya elegido claro a mano, sin importar el tramo de la hora; el botón principal
 * es la tecla ámbar del enviar del chat (bienvenida.module.css). Solo cambia la presentación.
 * Re-aceptación corta (0.2.18, 31 oct 2026, PROPUESTA 80/20 #12): quien ya terminó la bienvenida y actualiza con textos
 * nuevos (`reaceptacion`, lo decide la página en el servidor) abre directo en «legal» y luego «autonomía»; al guardar
 * vuelve al chat. Nombre, llaves, monitoreo, «Dónde vive» y «Listo» no se repiten.
 * 24 nov 2026 (firmado por el dueño: «recorta la bienvenida a 3 pasos (nombre, privacidad y llaves, y listo); lo demás con
 * valor por omisión y Levy lo ofrece el primer día»): la primera vez son cuatro pantallas, bienvenida → privacidad →
 * llaves → listo. Autonomía, computer use, monitoreo y «Dónde vive» ya no se preguntan ni se guardan aquí: se quedan como
 * los dejó el código (el daemon nace en «Automático en mi carpeta»; computer use y monitoreo apagados) y «Listo» lo dice
 * en una línea, leído del daemon. El paso «autonomía» sigue solo para la re-aceptación corta.
 * 7 dic 2026 (Daniel: «todo activado desde el inicio manos y todo… autonomo desde el inicio bajo el riesgo del usuario…
 * el usuario no deberia salir con claude code a darle permisos de todo»): la pantalla «Privacidad» muestra también el
 * texto del modo Autónomo y su única casilla lo acepta todo. Al continuar, el daemon recibe la aceptación de Autónomo
 * (versión y huella del texto, como siempre) y computer use queda encendido donde existe. Si el daemon no da el texto,
 * se sigue en «Automático en mi carpeta» y «Listo» lo dice. La re-aceptación corta conserva su paso de autonomía, con
 * computer use marcado.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronDown, HardDrive, KeyRound, Loader2, MousePointerClick, ShieldCheck, Sparkles } from 'lucide-react'
import { Retrato } from '@/shared/components/Retrato'
import { DocumentosLegales, Texto } from './DocumentosLegales'
import { Aviso, PanelLlaves, PasoRecarga, usePruebaConexion, useReprobarAlVolver, type EstadoPanel } from './PanelLlaves'
import { VERSION_TEXTOS } from '../textos/legales'
import { avisoSinSandbox, type EstadoSandbox } from '@/features/permisos/lib/confirmacion'
import { explicacionComputerUse } from '@/features/permisos/lib/disponibilidad'
import { CASILLAS_VACIAS, ConsentimientoAutonomia, listoParaAceptar, type Casillas } from '@/features/seguridad/components/ConsentimientoAutonomia'
import { consentimientoVigente, cuerpoAceptacion, FICHAS_MODO, NOMBRE_MODO, type EstadoPermisosLevy, type ModoPermisos } from '@/features/seguridad/lib/seguridad'
import { ETIQUETA, pasosVisibles, type Paso } from '../lib/pasos'
import { reprobarAlVolver } from '../lib/llaves'
import { useTheme } from '@/shared/contexts/theme-context'
import s from './bienvenida.module.css'
import { localeIntl, tr } from '@/shared/i18n'
import { SelectorIdioma } from '@/features/configuracion/components/SeccionIdioma'
import { AsistenteIdiomaVoz, CLAVE_VOLVER_ASISTENTE, guardarIdiomasVoz, type PreferenciaVoz } from '@/features/asistente-voz'


interface Estado { aceptado: { version: string } | null; nombre: string | null; completado: string | null }

async function post(cuerpo: Record<string, unknown>) {
  const r = await fetch('/api/primer-arranque', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error ?? tr('No pude guardar. Reintenta.'))
  return j
}

/** Modo de demostración (capturas, `?demo=autonomia`): sin daemon, con un texto de ejemplo y el paso de autonomía abierto. */
function demoDesdeUrl(): { paso: Paso; permisos: EstadoPermisosLevy } | null {
  if (typeof window === 'undefined') return null
  const q = new URLSearchParams(window.location.search)
  if (q.get('demo') !== 'autonomia') return null
  return {
    paso: 'autonomia',
    permisos: { modo: 'carpeta', modos: ['preguntar', 'carpeta', 'autonomo'], sandbox: q.get('sandbox') !== 'no', texto: { version: 'autonomia-v1-2026-10-31', sha256: 'demo', titulo: 'Qué significa el modo autónomo', aviso: 'Versión del 31 de octubre de 2026. Si cambia, te la volveremos a pedir.', casillas: ['He leído esto y entiendo que en modo autónomo mi cerebro actúa sin pedirme un clic en cada paso.', 'Acepto que soy responsable de lo que le pido y de lo que hace en mi nombre.'], cuerpo: 'Arbrain es un programa de código abierto que corre en tu computadora.\n\n## 1. Qué hace en modo autónomo\nEn modo autónomo tu cerebro hace lo que le pides sin pedirte un clic en cada paso.' } },
  }
}

export function PrimerArranque({ reaceptacion = false }: { reaceptacion?: boolean } = {}) {
  const demo = useMemo(() => demoDesdeUrl(), [])
  const [paso, setPaso] = useState<Paso>(demo?.paso ?? (reaceptacion ? 'legal' : 'bienvenida'))
  const [estado, setEstado] = useState<Estado | null>(demo ? { aceptado: null, nombre: null, completado: null } : null)
  const [nombre, setNombre] = useState('')
  const [acepto, setAcepto] = useState(false)
  const [llaves, setLlaves] = useState<EstadoPanel>({ listo: false, cobra: 'openrouter' })
  const llavesListas = llaves.listo
  // La prueba de la llave vive aquí: el panel la llena y «Listo» la lee (y la repite).
  const pruebaLlave = usePruebaConexion()
  const sinCredito = llavesListas && llaves.motor !== 'suscripcion' && reprobarAlVolver(pruebaLlave.prueba)
  const [sandbox, setSandbox] = useState<EstadoSandbox | null>(demo ? { disponible: demo.permisos.sandbox, sistema: demo.permisos.sandbox ? 'macos' : 'windows' } : null)
  // ¿Esta instalación vive en el servidor de la persona (nube.sh)? Cambia los textos de «es tuyo» y la línea de «Listo».
  const [enServidor, setEnServidor] = useState(false)
  // Monitoreo (ya no es paso): ¿este build tiene a dónde enviar y la persona lo encendió? Solo para la línea de «Listo».
  const [conMonitoreo, setConMonitoreo] = useState(false)
  const [monitoreo, setMonitoreo] = useState(false)
  // Computer use: ¿existe en este sistema (macOS y Windows)? Sin respuesta, la casilla no se muestra (lado seguro).
  const [cu, setCu] = useState<{ disponible: boolean; plataforma: string }>(demo ? { disponible: true, plataforma: demo.permisos.sandbox ? 'darwin' : 'win32' } : { disponible: false, plataforma: '' })
  // 7 dic 2026: marcado por omisión (todo encendido desde el inicio); la persona lo apaga en Ajustes cuando quiera.
  const [computerUse, setComputerUse] = useState(true)
  const [verTextoAutonomo, setVerTextoAutonomo] = useState(false)
  // Autonomía (0.2.15): el nivel elegido (Autónomo marcado por defecto) y las dos casillas, que nacen vacías.
  const [permisos, setPermisos] = useState<EstadoPermisosLevy | null>(demo?.permisos ?? null)
  const [modo, setModo] = useState<ModoPermisos>('autonomo')
  const [casillas, setCasillas] = useState<Casillas>(CASILLAS_VACIAS)
  const [voz, setVoz] = useState<PreferenciaVoz | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const titulo = useRef<HTMLHeadingElement>(null)
  // Oscuro por defecto: el tramo de la hora no decide aquí. Solo «claro» elegido a mano (y vigente) lo pinta claro. El
  // proveedor nace en 'auto' en el servidor y en el cliente, así que el primer pintado ya es oscuro y no hay salto.
  const claro = useTheme().theme === 'light'

  useEffect(() => {
    if (sessionStorage.getItem(CLAVE_VOLVER_ASISTENTE) !== 'bienvenida') return
    sessionStorage.removeItem(CLAVE_VOLVER_ASISTENTE)
    if (!reaceptacion) setPaso('idioma')
  }, [reaceptacion])

  useEffect(() => {
    if (demo) return
    fetch('/api/primer-arranque', { cache: 'no-store' }).then(r => r.json()).then((j: { estado?: Estado; error?: string; sandbox?: EstadoSandbox; servidor?: boolean }) => {
      if (j.error) { setError(tr(j.error)); return }
      setEnServidor(j.servidor === true)
      if (j.estado) { setEstado(j.estado); setNombre(j.estado.nombre ?? ''); setAcepto(j.estado.aceptado?.version === VERSION_TEXTOS) }
      // Contrato v3 §6.1: sin sandbox (Windows, Linux sin bubblewrap) cada comando de terminal pide clic; se avisa al final.
      if (j.sandbox && typeof j.sandbox.disponible === 'boolean') setSandbox(j.sandbox)
    }).catch(() => setError(tr('No pude hablar con tu Arbrain local. Cierra y vuelve a abrir la app.')))
    fetch('/api/monitoreo', { cache: 'no-store' }).then(r => r.ok ? r.json() : null)
      .then((j: { endpoint_configurado?: boolean; consentimiento?: { acepto?: boolean } | null } | null) => { setConMonitoreo(j?.endpoint_configurado === true); setMonitoreo(j?.consentimiento?.acepto === true) })
      .catch(() => setConMonitoreo(false))
    fetch('/api/manos/interruptor', { cache: 'no-store' }).then(r => r.ok ? r.json() : null)
      .then((j: { disponible?: boolean; plataforma?: string; encendido?: boolean } | null) => {
        setCu({ disponible: j?.disponible === true, plataforma: typeof j?.plataforma === 'string' ? j.plataforma : '' })
      })
      .catch(() => setCu({ disponible: false, plataforma: '' }))
    // El texto del modo Autónomo, su versión y su huella: del daemon, nunca de la app. Si ya había un nivel (el texto cambió
    // y la bienvenida vuelve a aparecer), se propone el que tenía: quien estaba en Autónomo con el texto viejo (el daemon
    // lo bajó a «carpeta» y marca `reaceptar`) ve Autónomo con sus dos casillas; en la re-aceptación corta, «carpeta»
    // también es una elección suya y se respeta.
    fetch('/api/seguridad/permisos', { cache: 'no-store' }).then(r => r.ok ? r.json() : null)
      .then((j: EstadoPermisosLevy | null) => {
        if (!j?.texto) return
        setPermisos(j)
        const tenia = j.reaceptar || j.migracion ? 'autonomo' : j.modo
        if (tenia && (reaceptacion || tenia !== 'carpeta')) setModo(tenia)
      })
      .catch(() => setPermisos(null))
  }, [demo, reaceptacion])

  useReprobarAlVolver(paso === 'listo' && sinCredito, pruebaLlave.probar)

  // El foco va al título de cada paso: el lector de pantalla anuncia dónde estás.
  useEffect(() => { titulo.current?.focus({ preventScroll: true }) }, [paso])

  const PASOS = useMemo(() => pasosVisibles(conMonitoreo, cu.disponible, reaceptacion), [conMonitoreo, cu.disponible, reaceptacion])
  const i = Math.max(0, PASOS.indexOf(paso))
  // En la re-aceptación corta el último paso es «autonomía»: al guardarlo vuelve al chat (ya no hay «Listo»).
  const ultimo = i === PASOS.length - 1
  const ir = (p: Paso) => { setError(null); setPaso(p) }
  const atras = () => i > 0 && ir(PASOS[i - 1])
  const vigente = !!permisos && consentimientoVigente(permisos)

  const continuar = useCallback(async () => {
    setOcupado(true); setError(null)
    try {
      if (paso === 'bienvenida') { if (nombre.trim() !== (estado?.nombre ?? '')) await post({ accion: 'nombre', nombre }) }
      if (paso === 'idioma' && voz && !demo) { const fallo = await guardarIdiomasVoz(voz); if (fallo) throw new Error(fallo) }
      if (paso === 'legal') {
        await post({ accion: 'aceptar', version: VERSION_TEXTOS })
        // Primera vez (7 dic 2026): aceptar los textos acepta Autónomo y enciende computer use. Sin texto del daemon no se
        // inventa la aceptación: se sigue en el nivel que tenga y «Listo» lo dice.
        if (!reaceptacion && !demo) {
          if (permisos?.texto && !(permisos.modo === 'autonomo' && vigente)) {
            const r = await fetch('/api/seguridad/permisos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpoAceptacion(permisos.texto, 'bienvenida')) })
            if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? tr('No pude activar el modo Autónomo.'))
            const nuevo = await r.json().catch(() => null) as EstadoPermisosLevy | null
            setPermisos(nuevo?.modo ? { ...permisos, ...nuevo } : { ...permisos, modo: 'autonomo' })
          }
          if (cu.disponible) {
            const c = await fetch('/api/manos/interruptor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ encendido: true }) })
            if (!c.ok) throw new Error((await c.json().catch(() => ({}))).error ?? tr('No pude encender computer use.'))
            setComputerUse(true)
          }
        }
      }
      if (paso === 'autonomia') {
        // El nivel va al daemon con el secreto de la app (la ruta lo pone). Autónomo lleva la versión y la huella del texto
        // que la persona leyó; si el daemon tiene otro texto, responde 409 y se vuelve a cargar.
        const cuerpo = modo === 'autonomo' && !vigente ? (permisos?.texto ? cuerpoAceptacion(permisos.texto, 'bienvenida') : null) : { modo, via: 'bienvenida' }
        if (!cuerpo) throw new Error(tr('No pude leer el texto del modo Autónomo de tu Arbrain. Cierra y vuelve a abrir la app, o elige otro nivel.'))
        if (!demo) {
          const r = await fetch('/api/seguridad/permisos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })
          if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? tr('No pude guardar tu nivel de permisos.'))
          if (cu.disponible) {
            const c = await fetch('/api/manos/interruptor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ encendido: computerUse }) })
            if (!c.ok) throw new Error((await c.json().catch(() => ({}))).error ?? tr('No pude guardar computer use.'))
          }
        }
      }
      if (paso === 'listo') {
        const j = await post({ accion: 'completar' }) as { sesion?: string }
        // Recarga completa: entra al shell de la app (ya con el primer arranque cumplido) en la conversación de bienvenida.
        window.location.replace(j.sesion ? `/chat?session=${encodeURIComponent(j.sesion)}` : '/chat')
        return
      }
      // Re-aceptación corta: los textos ya quedaron aceptados en «legal» (el shell ya no manda aquí) y el nivel, guardado.
      if (ultimo) { window.location.replace('/chat'); return }
      ir(PASOS[i + 1])
    } catch (e) { setError(e instanceof Error ? e.message : tr('No pude guardar. Reintenta.')) } finally { setOcupado(false) }
  }, [paso, nombre, estado?.nombre, voz, computerUse, cu.disponible, i, PASOS, ultimo, modo, permisos, vigente, demo, reaceptacion])

  // Vuelta 2 del primer uso (3 nov 2026): quien pulsó «Iniciar sesión con Claude» en Llaves no vuelve a tocar nada; en
  // cuanto su Claude Code tiene sesión y Levy lo usa, el arranque sigue solo al paso siguiente (una vez).
  const siguioPorLogin = useRef(false)
  useEffect(() => {
    if (paso !== 'llaves' || !llaves.porLogin || siguioPorLogin.current || ocupado) return
    siguioPorLogin.current = true
    void continuar()
  }, [paso, llaves.porLogin, ocupado, continuar])

  const puedeSeguir = paso === 'legal' ? acepto : paso === 'autonomia' ? (modo !== 'autonomo' || vigente || (listoParaAceptar(casillas) && !!permisos?.texto)) : true
  // A/B ronda 3: la salida que no se recomienda no pesa igual que la recomendada. Sin llave, el primario es «Conectar con
  // OpenRouter»; sin crédito, «Recargar». Entonces seguir de largo es secundario.
  const botonDiscreto = (paso === 'llaves' && (!llavesListas || sinCredito)) || (paso === 'listo' && sinCredito)
  const textoBoton = paso === 'bienvenida' ? tr('Empezar') : paso === 'legal' ? tr('Aceptar y continuar') : paso === 'llaves' && !llavesListas ? tr('Continuar sin llave') : paso === 'llaves' && sinCredito ? tr('Continuar sin crédito') : paso === 'autonomia' && modo === 'autonomo' ? (reaceptacion && vigente ? tr('Seguir en modo autónomo') : tr('Empezar en modo autónomo')) : paso === 'listo' ? tr('Hablar con Levy') : reaceptacion && ultimo ? tr('Guardar y volver a Levy') : tr('Continuar')
  const nombreModo = tr(NOMBRE_MODO[modo])
  // El nivel que de verdad tiene el daemon (en la primera vez ya no se elige aquí). Sin respuesta, no se nombra.
  const modoActual = permisos?.modo
  // «Listo» (24 nov 2026): lo que quedó por omisión, en una sola línea y leído de donde vive cada cosa.
  const porOmision = new Intl.ListFormat(localeIntl(), { type: 'conjunction' }).format([
    ...(modoActual ? [tr('Levy en «{modo}»', { modo: tr(NOMBRE_MODO[modoActual]) })] : []),
    ...(cu.disponible ? [computerUse ? tr('computer use encendido') : tr('computer use apagado')] : []),
    ...(conMonitoreo ? [monitoreo ? tr('compartes tu avance (solo cifras)') : tr('monitoreo apagado')] : []),
    enServidor ? tr('vive en tu servidor') : tr('vive en esta computadora'),
  ])

  return (
    // Alto fijo con scroll propio (29 oct 2026, un fundador con pantalla de 1280×720 no llegaba al botón): html y body
    // tienen overflow:hidden, así que un min-h crecía por debajo de la ventana sin barra. Por dentro, min-h-full centra
    // la tarjeta cuando cabe y la deja empezar arriba cuando no.
    <div data-bienvenida-scroll data-tema-bienvenida={claro ? 'claro' : 'oscuro'} style={{ colorScheme: claro ? 'light' : 'dark' }}
      className={`${claro ? '' : 'dark '}${s.bienvenida} relative h-[100dvh] w-full overflow-y-auto overscroll-contain bg-background text-foreground`}>
      {/* Luz de marca detrás de la tarjeta (Luminorphism): un halo violeta suave, sin ruido. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(60%_60%_at_50%_0%,rgba(var(--brand-rgb),0.22),transparent_70%)]" />
      <div className="relative flex min-h-full w-full flex-col items-center justify-center px-4 pb-10 pt-[max(env(safe-area-inset-top),2.5rem)]">
        <nav aria-label={tr('Pasos del primer arranque')} className="relative mb-6 flex items-center gap-1.5">
          {PASOS.map((p, k) => (
            <span key={p} title={tr(ETIQUETA[p])} aria-current={p === paso ? 'step' : undefined}
              className={`h-1.5 rounded-full transition-all duration-300 ${k < i ? 'w-5 bg-brand-ink/55' : p === paso ? 'w-8 bg-brand-ink shadow-[0_0_10px_rgba(var(--brand-rgb),0.45)]' : 'w-5 bg-foreground/15'}`}>
              <span className="sr-only">{k < i ? tr('Paso {n} de {total}: {etiqueta} (hecho)', { n: k + 1, total: PASOS.length, etiqueta: tr(ETIQUETA[p]) }) : tr('Paso {n} de {total}: {etiqueta}', { n: k + 1, total: PASOS.length, etiqueta: tr(ETIQUETA[p]) })}</span>
            </span>
          ))}
        </nav>

        <main className="glass-panel-strong relative w-full max-w-[600px] p-6 sm:p-8">
          {paso === 'bienvenida' && (
            <div className="text-center">
              {/* Idioma (13 nov 2026): antes de leer nada, quien no habla español elige English; cambia y recarga. */}
              <div className="mb-4 flex justify-center sm:absolute sm:right-4 sm:top-4 sm:mb-0" data-selector-idioma-bienvenida>
                <SelectorIdioma compacto />
              </div>
              <div className="relative mx-auto mb-5 size-24">
                <div aria-hidden className="absolute inset-0 rounded-full bg-brand/30 blur-2xl" />
                <Retrato agente="levy" size={96} prioridad className="relative size-24 rounded-full object-cover ring-2 ring-brand/40" alt="Levy" />
              </div>
              <h1 ref={titulo} tabIndex={-1} className="font-sans text-[26px] font-semibold tracking-tight outline-none sm:text-[30px]">{tr('Bienvenido a Arbrain')}</h1>
              <p className="mx-auto mt-2 max-w-[440px] text-[15px] leading-relaxed text-muted">{enServidor ? tr('Tu cerebro artificial. Vive en tu servidor, aprende cómo trabajas y te ayuda a decidir y a ejecutar.') : tr('Tu cerebro artificial. Vive en tu computadora, aprende cómo trabajas y te ayuda a decidir y a ejecutar.')}</p>
              <ul className="mx-auto mt-6 grid max-w-[460px] gap-2.5 text-left">
                <Punto icono={<HardDrive className="size-4" />} titulo={tr('Es tuyo')}>{enServidor ? tr('Tu memoria, tus conversaciones y tus archivos se quedan en tu servidor, rentado a tu nombre.') : tr('Tu memoria, tus conversaciones y tus archivos se quedan en esta computadora.')}</Punto>
                <Punto icono={<KeyRound className="size-4" />} titulo={tr('Con tus llaves')}>{tr('Levy trabaja con tu propia cuenta: tu Claude Code (Pro o Max) o tu llave, que va al llavero del sistema.')}</Punto>
                <Punto icono={<ShieldCheck className="size-4" />} titulo={tr('Bajo tu mando')}>{tr('Empieza en modo Autónomo, con todo encendido y una red mínima: no toca tu dinero ni tus contraseñas. Para que te pregunte más o pausar todo, toca el botón del modelo, abajo junto a donde escribes.')}</Punto>
              </ul>
              <label className="mx-auto mt-6 block max-w-[320px] text-left">
                <span className="text-[13px] font-medium text-foreground/90">{tr('¿Cómo te llamo?')} <span className="font-normal text-muted">{tr('(opcional)')}</span></span>
                <input value={nombre} onChange={e => setNombre(e.target.value)} maxLength={60} autoComplete="given-name" placeholder={tr('Tu nombre')} className="input-field mt-1.5 min-h-11" onKeyDown={e => { if (e.key === 'Enter') void continuar() }} />
              </label>
            </div>
          )}

          {paso === 'idioma' && (
            <div data-paso-idioma>
              <Encabezado refTitulo={titulo} titulo={tr('Idioma y voz')} sub={tr('Dos preguntas por separado: en qué idioma ves Arbrain y con qué voces te lee. Lo vuelves a abrir cuando quieras en Ajustes › Idioma.')} />
              <AsistenteIdiomaVoz modo="bienvenida" onPreferencia={setVoz} onMasTarde={() => void continuar()} />
            </div>
          )}

          {paso === 'legal' && (
            <div>
              <Encabezado refTitulo={titulo} titulo={reaceptacion ? tr('Actualizamos los textos') : tr('Antes de empezar')} sub={reaceptacion
                ? tr('Léelos con calma y acéptalos para seguir. Tu nombre, tus llaves y lo demás que elegiste se quedan como estaban.')
                : tr('Léelos con calma. Arbrain corre en tu computadora y tus datos son tuyos.')} />
              <DocumentosLegales />
              {!reaceptacion && permisos?.texto && (
                <section className="mt-2 rounded-2xl border border-brand/30 bg-brand/[0.05]" data-texto-autonomo>
                  <button type="button" onClick={() => setVerTextoAutonomo(v => !v)} aria-expanded={verTextoAutonomo} aria-controls="legal-autonomo"
                    className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 py-2.5 text-left hover:bg-foreground/[0.03] focus-visible:outline-2 focus-visible:outline-brand">
                    <Sparkles className="size-4 shrink-0 text-brand-ink" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-foreground">{permisos.texto.titulo}</span>
                      <span className="block text-[12.5px] leading-snug text-muted">{cu.disponible
                        ? tr('Empiezas en Autónomo y con computer use encendido: tu Levy actúa y usa tu pantalla sin pedirte un clic en cada paso.')
                        : tr('Empiezas en Autónomo: tu Levy actúa sin pedirte un clic en cada paso.')}</span>
                    </span>
                    <span className="shrink-0 text-[12px] text-muted">{verTextoAutonomo ? tr('Cerrar') : tr('Leer')}</span>
                    <ChevronDown className={`size-4 shrink-0 text-muted transition-transform ${verTextoAutonomo ? 'rotate-180' : ''}`} aria-hidden />
                  </button>
                  {verTextoAutonomo && (
                    <div id="legal-autonomo" className="max-h-72 overflow-y-auto overscroll-contain border-t border-border-subtle px-4 py-3" tabIndex={0} aria-label={permisos.texto.titulo}>
                      <Texto cuerpo={permisos.texto.cuerpo} />
                      <ul className="mt-3 list-disc space-y-1 pl-5 text-[13px] text-foreground/85">{permisos.texto.casillas.map(c => <li key={c}>{c}</li>)}</ul>
                    </div>
                  )}
                </section>
              )}
              <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-2xl border border-border-subtle bg-surface/70 p-4">
                <input type="checkbox" checked={acepto} onChange={e => setAcepto(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--brand)]" />
                <span className="text-[13.5px] leading-relaxed text-foreground/90">{!reaceptacion && permisos?.texto
                  ? tr('Leí y acepto el aviso de privacidad, los términos de uso, la licencia de Arbrain y el modo Autónomo. Entiendo que mi Levy actúa sin pedirme un clic en cada paso, bajo mi responsabilidad, y que lo cambio cuando quiera en Ajustes.')
                  : tr('Leí y acepto el aviso de privacidad, los términos de uso y la licencia de Arbrain.')}</span>
              </label>
            </div>
          )}

          {paso === 'llaves' && (
            <div>
              <Encabezado refTitulo={titulo} titulo={tr('Conecta a Levy con un modelo')} sub={tr('Si ya pagas Claude Pro o Max, usa tu Claude Code. Si no, un clic con tu cuenta de OpenRouter; para pegar una llave, «Otras formas».')} />
              <PanelLlaves onEstado={setLlaves} control={pruebaLlave} />
              {!llavesListas && <p className="mt-3 text-[12.5px] text-muted">{tr('Puedes seguir sin llave y ponerla después en Ajustes › Llaves; Levy no podrá responder hasta entonces.')}</p>}
            </div>
          )}

          {paso === 'autonomia' && (
            <div data-paso-autonomia>
              <Encabezado refTitulo={titulo} titulo={tr('¿Cómo quieres que trabaje tu cerebro?')} sub={tr('Lo recomendado va primero. Lo cambias cuando quieras en Ajustes › Permisos y seguridad.')} />
              <div role="radiogroup" aria-label={tr('Nivel de permisos')} className="grid gap-2.5">
                {FICHAS_MODO.map(f => (
                  <div key={f.modo}>
                    <Opcion activa={modo === f.modo} onElegir={() => setModo(f.modo)} titulo={tr(f.nombre)} etiqueta={f.recomendado ? tr('Recomendado') : undefined} icono={f.modo === 'autonomo' ? <Sparkles className="size-4" /> : undefined} detalle={tr(f.detalle)} />
                    {f.modo === 'autonomo' && modo === 'autonomo' && (
                      permisos?.texto
                        ? (vigente
                          ? <p className="mt-2 rounded-xl border border-brand/30 bg-brand/[0.05] px-3 py-2 text-[12.5px] text-muted">{tr('Ya aceptaste este texto (versión {version}). Continuar lo deja en Autónomo.', { version: permisos.consentimiento?.version })}</p>
                          : <div className="mt-2 rounded-xl border border-brand/30 bg-brand/[0.05] p-3"><ConsentimientoAutonomia texto={permisos.texto} marcadas={casillas} onMarcadas={setCasillas} deshabilitado={ocupado} /></div>)
                        : <p className="mt-2 text-[12.5px] text-amber-300">{tr('No pude leer el texto del modo Autónomo de tu Arbrain. Elige otro nivel o cierra y vuelve a abrir la app.')}</p>
                    )}
                  </div>
                ))}
              </div>
              {cu.disponible && (
                <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-2xl border border-border-subtle bg-surface/70 p-3.5">
                  <input type="checkbox" checked={computerUse} onChange={e => setComputerUse(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--brand)]" />
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 text-[13.5px] font-semibold text-foreground/90"><MousePointerClick className="size-4" aria-hidden /> {tr('Que también use tu pantalla (computer use)')}</span>
                    <span className="mt-0.5 block text-[12.5px] leading-snug text-muted">{tr(explicacionComputerUse(cu.plataforma, modo === 'autonomo'))}</span>
                  </span>
                </label>
              )}
              {sandbox && !sandbox.disponible && modo === 'autonomo' && <p className="mt-3 text-[12.5px] leading-snug text-amber-700 dark:text-amber-300">{tr('En Windows no hay caja de arena: Autónomo corre comandos directo en tu computadora.')}</p>}
            </div>
          )}

          {paso === 'listo' && (
            <div className="text-center">
              <div className="mx-auto mb-4 grid size-14 place-items-center rounded-full bg-brand/15 text-brand-ink"><Sparkles className="size-6" aria-hidden /></div>
              <h1 ref={titulo} tabIndex={-1} className="text-[24px] font-semibold tracking-tight outline-none">{nombre.trim() ? tr('Todo listo, {nombre}', { nombre: nombre.trim().split(/\s+/)[0] }) : tr('Todo listo')}</h1>
              <p className="mx-auto mt-2 max-w-[420px] text-[14.5px] leading-relaxed text-muted">{tr('Levy ya te está esperando con tu primera conversación.')}</p>
              <ul className="mx-auto mt-6 grid max-w-[400px] gap-2 text-left text-[13.5px]">
                <Resumen tono="ok">{tr('Aviso de privacidad, términos y licencia aceptados')}</Resumen>
                {!llavesListas ? <Resumen tono="alerta">{tr('Sin llave todavía: ponla en Ajustes › Llaves')}</Resumen>
                  : sinCredito ? <Resumen tono="alerta"><b className="font-semibold">{tr('Conectado, falta crédito.')}</b> {tr('Levy no podrá responder hasta que recargues.')}</Resumen>
                  : llaves.motor === 'suscripcion' ? <Resumen tono="ok">{pruebaLlave.prueba?.ok ? tr('Levy conectado y probado con tu Claude Code') : tr('Levy conectado con tu Claude Code (tu suscripción)')}</Resumen>
                  : <Resumen tono="ok">{pruebaLlave.prueba?.ok ? tr('Levy conectado y probado con tu cuenta') : tr('Levy conectado con tu llave')}</Resumen>}
                <Resumen tono="neutro" porOmision>{tr('Por omisión: {lista}. Puedes cambiarlo en Ajustes y Levy te lo propone en tu primer día.', { lista: porOmision })}</Resumen>
                {sandbox && !sandbox.disponible && modoActual !== 'autonomo' && <Resumen tono="neutro">{tr('Terminal sin sandbox en este equipo: cada comando te pedirá un clic')}</Resumen>}
                {sandbox && !sandbox.disponible && modoActual === 'autonomo' && <Resumen tono="neutro">{tr('En Windows no hay caja de arena: Autónomo corre comandos directo en tu computadora.')}</Resumen>}
              </ul>
              {sinCredito && (
                <div className="mx-auto max-w-[420px]">
                  <PasoRecarga cobra={llaves.cobra} onReintentar={() => void pruebaLlave.probar()} probando={pruebaLlave.probando} className="mt-4" />
                </div>
              )}
              {sandbox && !sandbox.disponible && modoActual !== 'autonomo' && <Aviso tono="info" className="mx-auto mt-4 max-w-[420px] text-left">{tr(avisoSinSandbox(sandbox))}</Aviso>}
            </div>
          )}

          {error && <Aviso tono="alerta" className="mt-5">{tr(error)}</Aviso>}

          <div className={`mt-7 flex items-center gap-3 ${i === 0 || paso === 'listo' ? 'justify-center' : 'justify-between'}`}>
            {i > 0 && paso !== 'listo' && (
              <button type="button" onClick={atras} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm text-muted hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand">
                <ArrowLeft className="size-4" aria-hidden /> {tr('Atrás')}
              </button>
            )}
            <button type="button" onClick={() => void continuar()} disabled={!puedeSeguir || ocupado || (!estado && !error)} title={paso === 'autonomia' && modo === 'autonomo' && !puedeSeguir ? tr('Marca las dos casillas para empezar en modo autónomo') : undefined} className={`${s.tecla}${botonDiscreto ? ` ${s.discreta}` : ''}`}>
              {ocupado ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <>{textoBoton} <ArrowRight className="size-4" aria-hidden /></>}
            </button>
          </div>
          {paso === 'autonomia' && <p className="mt-3 text-center text-[12px] text-muted">{modo === 'autonomo' && !vigente ? `${tr('Continuar se activa con las dos casillas marcadas.')} ` : ''}{tr('Elegiste «{modo}».', { modo: nombreModo })}</p>}
        </main>
        <p className="relative mt-5 text-center text-[12px] text-muted">{tr('Paso {n} de {total} · Todo esto se puede cambiar después en Ajustes', { n: i + 1, total: PASOS.length })}</p>
      </div>
    </div>
  )
}

function Encabezado({ titulo, sub, refTitulo }: { titulo: string; sub: string; refTitulo: React.RefObject<HTMLHeadingElement | null> }) {
  return (
    <header className="mb-5">
      <h1 ref={refTitulo} tabIndex={-1} className="text-[22px] font-semibold tracking-tight outline-none">{titulo}</h1>
      <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{sub}</p>
    </header>
  )
}

function Punto({ icono, titulo, children }: { icono: React.ReactNode; titulo: string; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3 rounded-2xl border border-border-subtle bg-surface/60 px-4 py-3">
      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-brand/12 text-brand-ink" aria-hidden>{icono}</span>
      <span><span className="block text-[14px] font-semibold">{titulo}</span><span className="block text-[13px] leading-snug text-muted">{children}</span></span>
    </li>
  )
}

function Opcion({ activa, onElegir, titulo, detalle, etiqueta, icono }: { activa: boolean; onElegir: () => void; titulo: string; detalle: string; etiqueta?: string; icono?: React.ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={activa} onClick={onElegir}
      className={`flex w-full items-start gap-3 rounded-2xl border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-brand ${activa ? 'border-brand/60 bg-brand/[0.07]' : 'border-border-subtle bg-surface/60 hover:bg-foreground/[0.03]'}`}>
      <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border ${activa ? 'border-brand bg-brand text-white' : 'border-foreground/25'}`} aria-hidden>{activa && <Check className="size-3" />}</span>
      <span className="min-w-0">
        <span className="flex items-center gap-2 text-[14px] font-semibold">{icono}{titulo}{etiqueta && <span className="rounded-full bg-brand/12 px-2 py-0.5 text-[11px] font-medium text-brand-ink">{etiqueta}</span>}</span>
        <span className="mt-0.5 block text-[13px] leading-snug text-muted">{detalle}</span>
      </span>
    </button>
  )
}

/** `ok` palomita verde; `alerta` ámbar con «!»; `neutro` un punto (lo que no está mal pero tampoco es un logro). */
function Resumen({ tono, porOmision, children }: { tono: 'ok' | 'alerta' | 'neutro'; porOmision?: boolean; children: React.ReactNode }) {
  const color = tono === 'ok' ? 'bg-success/15 text-success' : tono === 'alerta' ? 'bg-warning/15 text-warning' : 'bg-foreground/10 text-muted'
  return (
    <li className="flex items-start gap-2.5" data-tono={tono} data-por-omision={porOmision || undefined}>
      <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${color}`} aria-hidden>{tono === 'ok' ? <Check className="size-3" /> : tono === 'alerta' ? '!' : <span className="size-1.5 rounded-full bg-current" />}</span>
      <span className="text-foreground/90">{children}</span>
    </li>
  )
}
