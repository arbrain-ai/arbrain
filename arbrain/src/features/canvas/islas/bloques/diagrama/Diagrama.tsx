'use client'
/**
 * El bloque `diagrama` · el COMPONENTE VIVO (11 dic 2026). Un sistema nervioso que se usa, no un dibujo que se mira.
 *
 *   - Cada nodo es una estación con su dato vivo contra su meta y su acción a un clic (el chip de abajo lleva a su destino:
 *     la landing, el panel, el documento). Tocar el resto del nodo abre su PANEL en pantalla (legible a cualquier zoom del
 *     lienzo): qué es en simple, el dato con su gráfica, cómo se lee, la prueba de cabina y sus acciones.
 *   - La señal VIAJA por las aristas que operan (del sensor al comparador y al actuador); por lo que está por construir no
 *     corre nada. La vuelta cierra el lazo por fuera, en oro.
 *   - Recursión: un nodo con algo adentro se abre y enseña otro diagrama completo (muñecas rusas), con su camino de regreso.
 *   - Ruta guiada: paso a paso, en palabras simples (que lo entiendan un niño y un anciano).
 *   - Prueba de cabina: cuántos nodos tienen dato, meta y acción; los que no, se marcan como museo.
 *   - Mi sistema · Plantilla: el mismo diagrama de un negocio de ejemplo, sin un solo número del dueño. Con el modo directo
 *     prendido (pantalla compartida) se enseña la plantilla.
 *   - Editar: arrastrar, cambiar forma, color, tamaño, texto y destino, agregar nodos y conectarlos. Todo va a la MANO del
 *     elemento (`islaMano`): la receta no se toca y regenerarla no borra lo que hizo la mano.
 *
 * La geometría es la de `geometria.ts` (la misma que pinta el lienzo de lejos). Todo adentro de la capa vive en el espacio
 * del diagrama; la capa se escala una vez con `encajar`.
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { AlmacenFuentes } from '../../almacen'
import { useModoDirecto } from '@/shared/stores/modo-directo-store'
import { BloqueDiagrama, ContextoDiagrama } from './contexto'
import {
  FORMAS, TAMANOS, TIPOS_ARISTA, TONOS, aplicarMano, claveArista, leerDatoNodo, leerManoIsla, leerTono, manoVacia, nombreFuente, pruebaCabina,
  resumenCabina, rutaDe, tasaEntre, vaciaLaMano, type AristaD, type DatoLeido, type DiagramaD, type DiagramaP, type Forma, type ManoDiagrama,
  type ManoIsla, type NodoD, type TamanoNombre, type TipoArista, type Tono,
} from './modelo'
import { areaTexto, disponer, encajar, enTrazo, senalesDe, trazoDetalle, trazoForma, trazoPunta, type AristaGeo, type DiagramaGeo, type Encaje, type NodoGeo } from './geometria'
import { ICONO_D } from './iconos'
import { monotono } from '@/features/bi/Graficas'
import c from './diagrama.module.css'

const ESTADO_TEXTO: Record<DatoLeido['estado'], string> = {
  'en-meta': 'en meta', cerca: 'cerca', fuera: 'lejos', vivo: 'en vivo, sin meta', 'sin-medir': 'sin medir',
  leyendo: 'leyendo…', oculto: 'oculto en modo directo', error: 'la fuente no respondió', ejemplo: 'ejemplo',
}
const SELLO_TEXTO: Record<string, string> = { firmado: 'firmado', dicho: 'dicho', abierto: 'abierto', opera: 'opera', 'por-construir': 'por construir', propuesta: 'propuesta', revision: 'en revisión' }
const TIPO_TEXTO: Record<TipoArista, string> = { flujo: 'Flujo: opera', agente: 'Lo opera Levy', fragil: 'Frágil', hueco: 'Por construir', vuelta: 'Vuelta: cierra el lazo' }
const FORMA_TEXTO: Record<Forma, string> = { caja: 'Caja', pastilla: 'Pastilla', circulo: 'Círculo', rombo: 'Rombo', hexagono: 'Hexágono', nota: 'Nota', base: 'Base' }

const reducido = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const estiloTono = (t: Tono): CSSProperties => (t.startsWith('#') ? ({ ['--t' as string]: t } as CSSProperties) : {})
const nuevoId = () => `n${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`

/**
 * Lo que dice el dato de cada nodo del nivel que se ve, leído UNA vez para todos (los nodos, el panel, el centro y las tasas
 * de las aristas dicen lo mismo). En plantilla no se pide nada: se enseña el ejemplo.
 */
function useLecturas(almacen: AlmacenFuentes | null, nodos: NodoD[], plantilla: boolean): Map<string, DatoLeido | null> {
  const fuentes = useMemo(() => (plantilla ? [] : [...new Set(nodos.flatMap(n => (n.dato ? [n.dato.fuente] : [])))]), [nodos, plantilla])
  const version = useSyncExternalStore(fn => (almacen ? almacen.alCambiar(fn) : () => {}), () => almacen?.versionActual ?? 0, () => 0)
  useEffect(() => { if (almacen && fuentes.length) almacen.asegurar(fuentes) }, [almacen, fuentes])
  return useMemo(() => new Map(nodos.map(n => [n.id, n.dato ? leerDatoNodo(n.dato, plantilla ? undefined : almacen?.get(n.dato.fuente), plantilla) : null])),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` sube con cada lectura nueva del almacén
    [nodos, plantilla, almacen, version])
}

/** El estado contra la meta, en una línea: «lejos · meta 120 contactos en 7 días». */
function lineaMeta(n: NodoD, dato: DatoLeido): string {
  const m = n.dato?.meta
  const base = ESTADO_TEXTO[dato.estado]
  if (m === undefined) return base
  const como = n.dato?.mejor === 'menos' ? 'no más de ' : m === 0 ? 'al menos ' : ''
  return `${base} · meta ${como}${m.toLocaleString('en-US')}${n.dato?.unidad ? ` ${n.dato.unidad}` : ''}`
}

/** Baja por la pila de nodos abiertos: el diagrama de adentro y las migas para volver. */
function bajar(raiz: DiagramaD, pila: string[]): { d: DiagramaD; migas: Array<{ id: string | null; texto: string }> } {
  let d = raiz
  const migas: Array<{ id: string | null; texto: string }> = [{ id: null, texto: raiz.titulo ?? 'Inicio' }]
  for (const id of pila) {
    const n = d.nodos.find(x => x.id === id)
    if (!n?.dentro) break
    d = n.dentro
    migas.push({ id, texto: n.texto })
  }
  return { d, migas }
}

export function Diagrama({ p, completo = false, alCerrarCompleto }: { p: DiagramaP; completo?: boolean; alCerrarCompleto?: () => void }) {
  const host = useContext(ContextoDiagrama)
  const { clave, w: W, h: H } = useContext(BloqueDiagrama)
  const [grande, setGrande] = useState(false)
  const [leyenda, setLeyenda] = useState(false)
  const directo = useModoDirecto(s => s.prendido)
  const [vista, setVista] = useState<'vivo' | 'plantilla'>(p.modo)
  // En directo (pantalla compartida) se enseña el ejemplo, si lo hay: los números del dueño no salen a la pantalla.
  useEffect(() => { if (directo && p.plantilla) setVista('plantilla') }, [directo, p.plantilla])
  const enPlantilla = p.modo === 'plantilla' || (vista === 'plantilla' && !!p.plantilla)
  const raiz: DiagramaD = vista === 'plantilla' && p.plantilla ? p.plantilla : p

  const [pila, setPila] = useState<string[]>([])
  const [sel, setSel] = useState<{ tipo: 'nodo' | 'arista'; id: string; lado?: 'izq' | 'der' } | null>(null)
  const [paso, setPaso] = useState<number | null>(null)
  const [editando, setEditando] = useState(false)
  const [cabina, setCabina] = useState(false)
  const [entrando, setEntrando] = useState<string | null>(null)
  const [manoLocal, setManoLocal] = useState<unknown>(undefined)
  const [arrastre, setArrastre] = useState<{ id: string; x: number; y: number } | null>(null)
  const [conexion, setConexion] = useState<{ desde: string; x: number; y: number } | null>(null)

  useEffect(() => { setPila([]); setSel(null); setPaso(null) }, [vista])
  const nivel = useMemo(() => bajar(raiz, pila), [raiz, pila])

  // ── la mano ──
  const claveMano = [clave, vista === 'plantilla' && p.plantilla ? 'plantilla' : '', ...pila].filter(Boolean).join('/')
  const manoCruda = host.editar ? host.mano : manoLocal ?? host.mano
  const manoIsla = useMemo(() => leerManoIsla(manoCruda), [manoCruda])
  const manoAqui = manoIsla.bloques[claveMano]
  const d = useMemo(() => aplicarMano(nivel.d, manoAqui), [nivel.d, manoAqui])
  const guardar = useCallback((cambiar: (m: ManoDiagrama) => ManoDiagrama) => {
    const actual = leerManoIsla(manoCruda)
    const m = cambiar(actual.bloques[claveMano] ?? manoVacia())
    const bloques = { ...actual.bloques, [claveMano]: m }
    if (vaciaLaMano(m)) delete bloques[claveMano]
    const nueva: ManoIsla = { v: 1, bloques }
    if (host.editar) host.editar(nueva); else setManoLocal(nueva)
  }, [manoCruda, claveMano, host])

  // ── la geometría (la del arrastre en curso, si hay) ──
  const dVista = useMemo(() => (arrastre ? { ...d, nodos: d.nodos.map(n => (n.id === arrastre.id ? { ...n, x: arrastre.x, y: arrastre.y } : n)) } : d), [d, arrastre])
  const titulado = !!(d.titulo || d.pregunta || d.ceja)
  // Un bloque angosto apila los controles debajo del título (en un bloque ancho van a la derecha).
  const angosto = W < 1500
  const CABEZA = (titulado ? 172 : 96) + (W < 800 ? 190 : angosto ? 64 : 0), PIE = 64
  const area = useMemo(() => ({ x: 48, y: CABEZA, w: Math.max(100, W - 96), h: Math.max(100, H - CABEZA - PIE) }), [W, H, CABEZA])
  const geo = useMemo(() => disponer(dVista, area), [dVista, area])
  const encajeVivo = useMemo(() => encajar(geo.limites, area), [geo.limites, area])
  const fijo = useRef<Encaje | null>(null)
  const encaje = (arrastre || conexion) && fijo.current ? fijo.current : encajeVivo

  // En el teléfono, si el bloque se ve demasiado chico para leerse, una píldora en pantalla ofrece abrirlo a lo grande.
  const [chico, setChico] = useState(false)
  useEffect(() => {
    if (completo) return
    const medir = () => {
      const r = regla.current?.getBoundingClientRect()
      if (!r || !r.width) return setChico(false)
      const enVista = r.bottom > 0 && r.top < window.innerHeight && r.right > -2000 && r.left < window.innerWidth
      setChico(window.innerWidth < 700 && enVista && (r.width / 100) * 26 < 13)
    }
    medir()
    const t = window.setInterval(medir, 1200)
    return () => window.clearInterval(t)
  }, [completo])
  const nodoDe = useCallback((id: string) => d.nodos.find(n => n.id === id) ?? null, [d])
  const lecturas = useLecturas(host.almacen, d.nodos, enPlantilla)
  const nodoCuello = d.nodos.find(n => n.cuello) ?? null
  const ruta = useMemo(() => rutaDe(d), [d])
  const resumen = useMemo(() => resumenCabina(d), [d])
  const foco = paso !== null ? ruta[paso]?.nodo ?? null : null
  const previo = paso !== null && paso > 0 ? ruta[paso - 1]?.nodo ?? null : null

  // Cambiar de nivel o de vista limpia la selección; Escape la cierra.
  useEffect(() => { setSel(null); setPaso(null) }, [pila])
  useEffect(() => {
    if (!sel && paso === null && !editando) return
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (sel) setSel(null); else if (paso !== null) setPaso(null); else setEditando(false)
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [sel, paso, editando])

  // ── de la pantalla al diagrama: una regla de 100 px en el origen de la capa ──
  const regla = useRef<HTMLDivElement>(null)
  const aDiagrama = useCallback((x: number, y: number) => {
    const r = regla.current?.getBoundingClientRect()
    if (!r || !r.width) return null
    const k = r.width / 100
    return { x: (x - r.left) / k, y: (y - r.top) / k, k }
  }, [])

  // ── abrir un destino (el chip del nodo o un botón del panel) ──
  const ir = useCallback((destino: string) => { host.enlace(destino) }, [host])

  // ── entrar y salir de lo de adentro ──
  const entrar = useCallback((id: string) => {
    if (!nodoDe(id)?.dentro) return
    setSel(null); setPaso(null)
    if (reducido()) { setPila(x => [...x, id]); return }
    setEntrando(id)
    window.setTimeout(() => { setEntrando(null); setPila(x => [...x, id]) }, 460)
  }, [nodoDe])
  const salirA = (k: number) => { setEntrando(null); setPila(x => x.slice(0, k)) }
  // El encaje que hace zoom al nodo que se abre (la cámara entra por él).
  const encajeEntrada = useMemo(() => {
    if (!entrando) return null
    const g = geo.nodos.get(entrando)
    if (!g) return null
    return encajar({ x: g.caja.x - 20, y: g.caja.y - 20, w: g.caja.w + 40, h: g.caja.h + 40 }, area, 8)
  }, [entrando, geo, area])
  const e = encajeEntrada ?? encaje

  // ── la mano: arrastrar, conectar, agregar ──
  const ajustarNodo = useCallback((id: string, cambio: Partial<ManoDiagrama['nodos'][string]>) => guardar(m => {
    const antes = m.nodos[id] ?? {}
    const nuevo = { ...antes, ...cambio }
    for (const k of Object.keys(nuevo) as Array<keyof typeof nuevo>) if (nuevo[k] === undefined) delete nuevo[k]
    return { ...m, nodos: { ...m.nodos, [id]: nuevo } }
  }), [guardar])

  const empezarArrastre = useCallback((ev: RPointerEvent<HTMLElement>, n: NodoD, g: NodoGeo) => {
    if (!editando || host.candado || ev.button !== 0) return
    ev.stopPropagation()
    const el = ev.currentTarget
    const o = aDiagrama(ev.clientX, ev.clientY)
    if (!o) return
    fijo.current = encaje
    const dx0 = o.x - g.cx, dy0 = o.y - g.cy
    let movido = false, ultimo = { x: g.cx, y: g.cy }
    try { el.setPointerCapture(ev.pointerId) } catch { /* sin captura */ }
    const mover = (pe: PointerEvent) => {
      const q = aDiagrama(pe.clientX, pe.clientY)
      if (!q) return
      if (!movido && Math.hypot(pe.clientX - ev.clientX, pe.clientY - ev.clientY) < 4) return
      movido = true
      ultimo = { x: Math.round((q.x - dx0) / 8) * 8, y: Math.round((q.y - dy0) / 8) * 8 }
      setArrastre({ id: n.id, ...ultimo })
    }
    const soltar = () => {
      el.removeEventListener('pointermove', mover); el.removeEventListener('pointerup', soltar); el.removeEventListener('pointercancel', soltar)
      if (movido) ajustarNodo(n.id, { x: ultimo.x, y: ultimo.y })
      else setSel({ tipo: 'nodo', id: n.id })
      setArrastre(null)
      window.setTimeout(() => { fijo.current = null }, 0)
    }
    el.addEventListener('pointermove', mover); el.addEventListener('pointerup', soltar); el.addEventListener('pointercancel', soltar)
  }, [editando, host.candado, aDiagrama, encaje, ajustarNodo])

  const empezarConexion = useCallback((ev: RPointerEvent<HTMLElement>, n: NodoD) => {
    if (!editando || host.candado) return
    ev.stopPropagation(); ev.preventDefault()
    const el = ev.currentTarget
    fijo.current = encaje
    try { el.setPointerCapture(ev.pointerId) } catch { /* sin captura */ }
    const mover = (pe: PointerEvent) => { const q = aDiagrama(pe.clientX, pe.clientY); if (q) setConexion({ desde: n.id, x: q.x, y: q.y }) }
    const soltar = (pe: PointerEvent) => {
      el.removeEventListener('pointermove', mover); el.removeEventListener('pointerup', soltar); el.removeEventListener('pointercancel', soltar)
      setConexion(null)
      window.setTimeout(() => { fijo.current = null }, 0)
      const bajo = document.elementsFromPoint(pe.clientX, pe.clientY).map(x => (x as HTMLElement).closest?.('[data-nodo]') as HTMLElement | null).find(Boolean)
      const hacia = bajo?.dataset.nodo
      if (!hacia || hacia === n.id || bajo?.dataset.diagrama !== claveMano) return
      const k = claveArista(n.id, hacia)
      if (d.aristas.some(a => claveArista(a.desde, a.hacia) === k)) return
      guardar(m => ({ ...m, quitadas: m.quitadas.filter(x => x !== k), aristas: [...m.aristas.filter(a => claveArista(a.desde, a.hacia) !== k), { desde: n.id, hacia, tipo: 'flujo', mano: true }] }))
    }
    el.addEventListener('pointermove', mover); el.addEventListener('pointerup', soltar); el.addEventListener('pointercancel', soltar)
  }, [editando, host.candado, aDiagrama, encaje, claveMano, d.aristas, guardar])

  const agregarNodo = useCallback(() => {
    const id = nuevoId()
    // En el centro de lo que se ve, un poco a la derecha: que no tape nada recién nacido.
    const cx = (area.x + area.w / 2 - e.ox) / e.s, cy = (area.y + area.h / 2 - e.oy) / e.s
    guardar(m => ({ ...m, extra: [...m.extra, { id, texto: 'Nuevo nodo', forma: 'caja', tono: 'morado', tamano: 'm', acciones: [], mano: true }], nodos: { ...m.nodos, [id]: { x: Math.round(cx / 8) * 8, y: Math.round(cy / 8) * 8 } } }))
    setSel({ tipo: 'nodo', id })
  }, [area, e, guardar])

  const quitarNodo = useCallback((n: NodoD) => {
    guardar(m => n.mano
      ? { ...m, extra: m.extra.filter(x => x.id !== n.id), nodos: Object.fromEntries(Object.entries(m.nodos).filter(([k]) => k !== n.id)), aristas: m.aristas.filter(a => a.desde !== n.id && a.hacia !== n.id) }
      : { ...m, nodos: { ...m.nodos, [n.id]: { ...m.nodos[n.id], oculto: true } } })
    setSel(null)
  }, [guardar])
  const restablecerNodo = useCallback((id: string) => guardar(m => ({ ...m, nodos: Object.fromEntries(Object.entries(m.nodos).filter(([k]) => k !== id)) })), [guardar])
  const restablecerTodo = useCallback(() => { guardar(() => manoVacia()); setSel(null) }, [guardar])

  const ajustarArista = useCallback((a: AristaD, cambio: { tipo?: TipoArista; texto?: string }) => guardar(m => {
    const k = claveArista(a.desde, a.hacia)
    if (a.mano) return { ...m, aristas: m.aristas.map(x => (claveArista(x.desde, x.hacia) === k ? { ...x, ...(cambio.tipo ? { tipo: cambio.tipo } : {}), ...(cambio.texto !== undefined ? { texto: cambio.texto || undefined } : {}) } : x)) }
    return { ...m, ajusteAristas: { ...m.ajusteAristas, [k]: { ...m.ajusteAristas[k], ...cambio } } }
  }), [guardar])
  const quitarArista = useCallback((a: AristaD) => {
    const k = claveArista(a.desde, a.hacia)
    guardar(m => (a.mano ? { ...m, aristas: m.aristas.filter(x => claveArista(x.desde, x.hacia) !== k) } : { ...m, quitadas: [...new Set([...m.quitadas, k])] }))
    setSel(null)
  }, [guardar])

  const hayMano = !!manoAqui && !vaciaLaMano(manoAqui)
  const seleccionado = sel?.tipo === 'nodo' ? nodoDe(sel.id) : null
  const aristaSel = sel?.tipo === 'arista' ? d.aristas.find(a => claveArista(a.desde, a.hacia) === sel.id) ?? null : null

  return <div className={c.diagrama} data-editando={editando || undefined} data-cabina={cabina || undefined} data-ruta={paso !== null || undefined}
    data-plantilla={enPlantilla || undefined}>
    {/* ── la cabeza: qué es y sus controles ── */}
    <header className={c.cabeza} data-angosto={angosto || undefined} style={{ height: CABEZA - 24 }}>
      <div className={c.titulos}>
        {nivel.migas.length > 1
          ? <nav className={c.migas} aria-label="Dónde estás">{nivel.migas.map((m, k) => <span key={k}>
            {k > 0 && <i aria-hidden>›</i>}
            {k < nivel.migas.length - 1 ? <button type="button" data-control="" onClick={() => salirA(k)}>{m.texto}</button> : <b>{m.texto}</b>}
          </span>)}</nav>
          : d.ceja && <p className={c.ceja}>{d.ceja}</p>}
        {d.titulo && <h2 className={c.titulo}>{nivel.migas.length > 1 ? `Adentro de «${nivel.migas.at(-1)!.texto}»` : d.titulo}</h2>}
        {d.pregunta && <p className={c.pregunta}>{d.pregunta}</p>}
      </div>
      <div className={c.controles}>
        {nivel.migas.length > 1 && <button type="button" className={c.boton} data-control="" onClick={() => salirA(nivel.migas.length - 2)}>← Volver</button>}
        {!editando && <button type="button" className={c.boton} data-control="" data-activo={paso !== null || undefined} onClick={() => setPaso(paso === null ? 0 : null)}>
          {paso === null ? '▸ Recorrer' : '■ Recorriendo'}</button>}
        {!editando && <button type="button" className={c.boton} data-control="" data-activo={cabina || undefined} onClick={() => setCabina(x => !x)}
          title="Cabina: dato vivo, meta y acción a un clic. Lo que no los tiene es museo.">
          <span className={c.pips} aria-hidden>{Array.from({ length: resumen.total }, (_, i) => <i key={i} data-lleno={i < resumen.pasan || undefined} />)}</span>
          Cabina {resumen.pasan} de {resumen.total}</button>}
        {p.plantilla && p.modo !== 'plantilla' && <div className={c.segmento} role="group" aria-label="Qué se enseña">
          <button type="button" data-control="" data-activo={vista === 'vivo' || undefined} onClick={() => setVista('vivo')}>Mi sistema</button>
          <button type="button" data-control="" data-activo={vista === 'plantilla' || undefined} onClick={() => setVista('plantilla')}>Plantilla</button>
        </div>}
        {editando && <button type="button" className={c.boton} data-control="" onClick={agregarNodo}>+ Nodo</button>}
        {editando && hayMano && <button type="button" className={c.boton} data-control="" data-tono="suave" onClick={restablecerTodo} title="Quita todo lo que hizo la mano en este diagrama">Restablecer</button>}
        {!editando && <button type="button" className={c.boton} data-control="" data-activo={leyenda || undefined} onClick={() => setLeyenda(x => !x)}
          title="Qué significa cada línea, color y forma">Leyenda</button>}
        <button type="button" className={c.boton} data-control="" data-activo={editando || undefined} disabled={host.candado}
          title={host.candado ? 'Este diagrama tiene candado: quítalo para editar.' : 'Mover, cambiar forma, color y destino, agregar y conectar'}
          onClick={() => { setEditando(x => !x); setPaso(null); setCabina(false); setSel(null) }}>{editando ? '✓ Listo' : host.candado ? 'Con candado' : '✎ Editar'}</button>
        {completo
          ? <button type="button" className={c.boton} data-control="" onClick={alCerrarCompleto} aria-label="Cerrar la pantalla completa">✕ Cerrar</button>
          : <button type="button" className={c.boton} data-control="" onClick={() => setGrande(true)} title="Abrirlo a toda la pantalla (para el teléfono o para presentarlo)" aria-label="Pantalla completa">⤢</button>}
      </div>
    </header>

    {/* ── el diagrama: una capa en el espacio del diagrama, escalada una vez ── */}
    <div className={c.lienzo} onClick={ev => { if (ev.target === ev.currentTarget) setSel(null) }}>
      <div className={c.capa} data-entrando={entrando || undefined} key={claveMano}
        style={{ transform: `translate(${e.ox}px, ${e.oy}px) scale(${e.s})`, transition: entrando ? 'transform 460ms cubic-bezier(.6,0,.2,1)' : undefined }}>
        <div ref={regla} className={c.regla} aria-hidden />
        {geo.centro && d.centro && <div className={c.centro} data-tenue={foco !== null || undefined}
          style={{ left: geo.centro.x - geo.centro.rx, top: geo.centro.y - geo.centro.ry, width: geo.centro.rx * 2, height: geo.centro.ry * 2 }}>
          <svg className={c.centroAnillo} viewBox={`0 0 ${geo.centro.rx * 2} ${geo.centro.ry * 2}`} aria-hidden>
            <ellipse cx={geo.centro.rx} cy={geo.centro.ry} rx={geo.centro.rx - 2} ry={geo.centro.ry - 2} />
            <ellipse className={c.centroInterior} cx={geo.centro.rx} cy={geo.centro.ry} rx={Math.max(1, geo.centro.rx - 16)} ry={Math.max(1, geo.centro.ry - 16)} />
          </svg>
          {d.centro.sub && <span className={c.centroSub}>{d.centro.sub}</span>}
          <span className={c.centroTexto}>{d.centro.texto}</span>
          {nodoCuello && <button type="button" className={c.centroCuello} data-control="" onClick={ev => { ev.stopPropagation(); setSel({ tipo: 'nodo', id: nodoCuello.id }) }}
            data-estado={lecturas.get(nodoCuello.id)?.estado}>
            <span>Hoy se frena en</span> <b>{nodoCuello.texto}</b>
            {(() => { const l = lecturas.get(nodoCuello.id); return l ? <em>{l.texto}{nodoCuello.dato?.meta !== undefined && l.valor !== null ? ` de ${nodoCuello.dato.meta}` : ''}{nodoCuello.dato?.unidad && l.valor !== null ? ` ${nodoCuello.dato.unidad}` : ''}</em> : null })()}
          </button>}
        </div>}
        <Aristas geo={geo} d={d} foco={foco} previo={previo} sel={aristaSel ? claveArista(aristaSel.desde, aristaSel.hacia) : null} editando={editando}
          conexion={conexion} vivo={host.vivo} paso={paso} lecturas={lecturas}
          alElegir={k => setSel({ tipo: 'arista', id: k })} />
        {d.nodos.map((n, i) => {
          const g = geo.nodos.get(n.id)
          if (!g) return null
          return <Nodo key={n.id} n={n} g={g} i={i} dato={lecturas.get(n.id) ?? null} claveDiagrama={claveMano}
            elegido={sel?.tipo === 'nodo' && sel.id === n.id} foco={foco === n.id} tenue={foco !== null && foco !== n.id}
            entrando={entrando === n.id} apagado={!!entrando && entrando !== n.id}
            editando={editando} cabina={cabina}
            alAbrir={lado => setSel({ tipo: 'nodo', id: n.id, lado })} alIr={ir} alEntrar={() => entrar(n.id)}
            alArrastrar={ev => empezarArrastre(ev, n, g)} alConectar={ev => empezarConexion(ev, n)} />
        })}
      </div>
    </div>

    {leyenda && <Leyenda alCerrar={() => setLeyenda(false)} />}

    <footer className={c.pie}>
      {enPlantilla ? <span className={c.ejemplo}>Ejemplo: un negocio inventado. Ningún número tuyo.</span> : d.pie && <span>{d.pie}</span>}
      {editando && <span className={c.ayuda}>Arrastra para mover · el punto de abajo conecta · toca un nodo o una flecha para cambiarlo · Esc para terminar</span>}
    </footer>

    {/* ── en pantalla, fuera de la escala del lienzo ── */}
    {seleccionado && !editando && <Panel n={seleccionado} dato={lecturas.get(seleccionado.id) ?? null} plantilla={enPlantilla} lado={sel?.lado ?? 'der'}
      alCerrar={() => setSel(null)} alIr={ir} alEntrar={() => entrar(seleccionado.id)} />}
    {seleccionado && editando && <Inspector n={seleccionado} hayMano={!!manoAqui?.nodos[seleccionado.id]} alCerrar={() => setSel(null)}
      alCambiar={cambio => ajustarNodo(seleccionado.id, cambio)} alQuitar={() => quitarNodo(seleccionado)} alRestablecer={() => restablecerNodo(seleccionado.id)} />}
    {aristaSel && editando && <InspectorArista a={aristaSel} d={d} alCerrar={() => setSel(null)} alCambiar={cambio => ajustarArista(aristaSel, cambio)} alQuitar={() => quitarArista(aristaSel)} />}
    {paso !== null && !editando && <Recorrido d={d} ruta={ruta} paso={paso} alPaso={setPaso} alSalir={() => setPaso(null)} alIr={ir} lecturas={lecturas} />}
    {grande && !completo && <PantallaCompleta p={p} clave={clave} alCerrar={() => setGrande(false)} />}
    {chico && !grande && !completo && <EnPantalla><button type="button" className={c.abrirGrande} onClick={() => setGrande(true)}>⤢ Ver «{d.titulo ?? 'el diagrama'}» a pantalla completa</button></EnPantalla>}
  </div>
}

/**
 * El diagrama a toda la pantalla (11 dic 2026): en el teléfono, el bloque del lienzo se ve chico; aquí el mismo diagrama
 * se acomoda a la forma de la pantalla (el lazo se para en vertical) y se lee a tamaño real. También sirve para presentarlo.
 * Es otra instancia del mismo componente: misma receta, misma mano y mismas fuentes.
 */
function PantallaCompleta({ p, clave, alCerrar }: { p: DiagramaP; clave: string; alCerrar: () => void }) {
  const [vp, setVp] = useState(() => ({ w: typeof window === 'undefined' ? 1280 : window.innerWidth, h: typeof window === 'undefined' ? 800 : window.innerHeight }))
  useEffect(() => {
    const medir = () => setVp({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', medir)
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') alCerrar() }
    window.addEventListener('keydown', tecla)
    return () => { window.removeEventListener('resize', medir); window.removeEventListener('keydown', tecla) }
  }, [alCerrar])
  const telefono = vp.w < 700
  const W = telefono ? 600 : vp.w < 1300 ? 1500 : 2000
  const k = vp.w / W
  // En el teléfono: una sola columna, de arriba abajo, a tamaño de lectura; el alto sale del diagrama y se desplaza.
  const pc = useMemo(() => (telefono ? enColumna(p) : p), [p, telefono])
  const H = useMemo(() => {
    const visible = Math.round(W * (vp.h / vp.w))
    if (!telefono) return visible
    const g = disponer(pc)
    const s = Math.min(1.15, (W - 96) / Math.max(1, g.limites.w))
    return Math.max(visible, Math.round(470 + g.limites.h * s + 120))
  }, [W, vp, telefono, pc])
  return <EnPantalla>
    <div className={c.completa} role="dialog" aria-label={p.titulo ?? 'Diagrama'} data-desplaza={telefono || undefined}>
      <div style={{ position: 'relative', width: W * k, height: H * k }}>
        <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, transform: `scale(${k})`, transformOrigin: '0 0' }}>
          <BloqueDiagrama.Provider value={{ clave, w: W, h: H }}><Diagrama p={pc} completo alCerrarCompleto={alCerrar} /></BloqueDiagrama.Provider>
        </div>
      </div>
    </div>
  </EnPantalla>
}

/** El mismo diagrama en una columna (y lo de adentro también): lo que cabe en el ancho de un teléfono. */
function enColumna<T extends DiagramaD & { plantilla?: DiagramaD }>(d: T): T {
  return { ...d, disposicion: 'flujo', direccion: 'abajo',
    nodos: d.nodos.map(n => (n.dentro ? { ...n, dentro: enColumna(n.dentro) } : n)),
    ...(d.plantilla ? { plantilla: enColumna(d.plantilla) } : {}) }
}

/** Qué significa cada cosa (para el experto y para el que llega por primera vez). */
function Leyenda({ alCerrar }: { alCerrar: () => void }) {
  const linea = (tipo: TipoArista, porConstruir = false) => <svg viewBox="0 0 64 14" aria-hidden><path className={c.leyLinea} data-tipo={tipo} data-por-construir={porConstruir || undefined} d="M 2 7 L 62 7" /></svg>
  return <div className={c.leyenda} data-control="" role="note" aria-label="Leyenda">
    <button type="button" className={c.leyCerrar} onClick={alCerrar} aria-label="Cerrar la leyenda">×</button>
    <p className={c.leyTitulo}>Cómo se lee</p>
    <ul>
      <li>{linea('flujo')}<span><b>Opera:</b> por aquí corre la señal hoy</span></li>
      <li>{linea('agente')}<span><b>La opera una IA</b> (Levy o tu asistente)</span></li>
      <li>{linea('fragil')}<span><b>Frágil:</b> opera, pero se rompe</span></li>
      <li>{linea('hueco')}<span><b>Por construir:</b> existe en el plan, no corre nada</span></li>
      <li>{linea('vuelta')}<span><b>La vuelta:</b> lo de abajo regresa arriba y el lazo se cierra</span></li>
    </ul>
    <ul className={c.leyColores}>
      <li><i data-estado="en-meta" />en meta</li><li><i data-estado="cerca" />cerca</li><li><i data-estado="fuera" />lejos</li><li><i data-estado="sin-medir" />sin medir (nunca es 0)</li>
    </ul>
    <p className={c.leyNota}><b>Cabina:</b> un nodo con dato vivo, meta y acción a un clic; si le falta algo es museo y se ve punteado. <b>⊕ adentro:</b> el nodo abre otro diagrama completo.</p>
  </div>
}

// ── las aristas y la señal que viaja por ellas ──

function Aristas({ geo, d, foco, previo, sel, editando, conexion, vivo, paso, lecturas, alElegir }: {
  geo: DiagramaGeo; d: DiagramaD; foco: string | null; previo: string | null; sel: string | null; editando: boolean
  conexion: { desde: string; x: number; y: number } | null; vivo: boolean; paso: number | null; lecturas: Map<string, DatoLeido | null>; alElegir: (clave: string) => void
}) {
  const L = geo.limites
  const raiz = useRef<SVGSVGElement>(null)
  const senales = useRef(new Map<string, SVGGElement>())
  const cometa = useRef<SVGGElement>(null)
  const visible = useRef(true)

  // La señal: un solo bucle por diagrama; se detiene fuera de la vista, con la pestaña oculta o con movimiento reducido.
  useEffect(() => {
    const el = raiz.current
    if (!el || !vivo || reducido()) return
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(es => { visible.current = es.some(x => x.isIntersecting) }) : null
    io?.observe(el)
    let raf = 0
    const t0 = performance.now()
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick)
      if (!visible.current || document.hidden) return
      const s = (t - t0) / 1000
      for (const a of geo.aristas) {
        const g = senales.current.get(a.clave)
        if (!g) continue
        const { cuantas, velocidad } = senalesDe(a.tipo, a.largo, a.porConstruir)
        const hijos = g.children
        for (let i = 0; i < hijos.length && i < cuantas; i++) {
          const dist = (s * velocidad + (i * a.largo) / cuantas) % a.largo
          const q = enTrazo(a, dist)
          // Nace y se apaga en los extremos: la señal sale del nodo y entra al siguiente.
          const borde = Math.min(dist, a.largo - dist)
          const op = Math.min(1, borde / 40)
          const h = hijos[i] as SVGGElement
          h.setAttribute('transform', `translate(${q.x.toFixed(1)} ${q.y.toFixed(1)})`)
          h.setAttribute('opacity', op.toFixed(2))
        }
      }
      const cm = cometa.current
      if (cm) {
        const k = cm.dataset.clave
        const a = k ? geo.aristas.find(x => x.clave === k) : null
        const ini = Number(cm.dataset.t0 || 0)
        if (a && ini) {
          const u = Math.min(1, (t - ini) / 1100)
          const q = enTrazo(a, a.largo * (1 - Math.pow(1 - u, 3)))
          cm.setAttribute('transform', `translate(${q.x.toFixed(1)} ${q.y.toFixed(1)})`)
          cm.setAttribute('opacity', u >= 1 ? '0' : '1')
        }
      }
    }
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); io?.disconnect() }
  }, [geo, vivo])

  // El cometa del recorrido: del paso anterior al actual, por su arista (si la hay).
  const aristaPaso = previo && foco ? geo.aristas.find(a => a.desde === previo && a.hacia === foco) ?? geo.aristas.find(a => a.hacia === foco && a.desde === previo) : null
  useEffect(() => {
    const cm = cometa.current
    if (!cm) return
    cm.dataset.clave = aristaPaso?.clave ?? ''
    cm.dataset.t0 = aristaPaso ? String(performance.now()) : ''
    if (!aristaPaso) cm.setAttribute('opacity', '0')
  }, [aristaPaso, paso])

  const desde = conexion ? geo.nodos.get(conexion.desde) : null
  return <svg ref={raiz} className={c.aristas} width={L.w} height={L.h} viewBox={`${L.x} ${L.y} ${L.w} ${L.h}`}
    style={{ left: L.x, top: L.y }} aria-hidden={!editando}>
    <defs>
      <radialGradient id="dg-senal"><stop offset="0" stopColor="#fff" stopOpacity="1" /><stop offset=".35" stopColor="var(--dg-senal)" stopOpacity=".95" /><stop offset="1" stopColor="var(--dg-senal)" stopOpacity="0" /></radialGradient>
      <radialGradient id="dg-senal-oro"><stop offset="0" stopColor="#fff" stopOpacity="1" /><stop offset=".35" stopColor="var(--oro)" stopOpacity=".95" /><stop offset="1" stopColor="var(--oro)" stopOpacity="0" /></radialGradient>
    </defs>
    {geo.aristas.map(a => {
      const n = d.aristas.find(x => claveArista(x.desde, x.hacia) === a.clave)
      const enFoco = foco !== null && (a.hacia === foco && a.desde === previo)
      const tenue = foco !== null && !enFoco
      const { cuantas } = senalesDe(a.tipo, a.largo, a.porConstruir)
      return <g key={a.clave} className={c.arista} data-tipo={a.tipo} data-mano={n?.mano || undefined} data-por-construir={a.porConstruir || undefined} data-elegida={sel === a.clave || undefined}
        data-foco={enFoco || undefined} data-tenue={tenue || undefined}>
        <path className={c.halo} d={a.d} />
        <path className={c.linea} d={a.d} />
        <path className={c.punta} d={trazoPunta(a.punta)} />
        {editando && <path className={c.toque} d={a.d} data-control="" onPointerDown={ev => { ev.stopPropagation(); alElegir(a.clave) }} />}
        {!editando && cuantas > 0 && <g ref={el => { if (el) senales.current.set(a.clave, el); else senales.current.delete(a.clave) }}>
          {Array.from({ length: cuantas }, (_, i) => <g key={i} opacity="0"><circle r={a.tipo === 'vuelta' ? 11 : 9} fill={a.tipo === 'vuelta' ? 'url(#dg-senal-oro)' : 'url(#dg-senal)'} /></g>)}
        </g>}
      </g>
    })}
    <g ref={cometa} className={c.cometa} opacity="0"><circle r="26" fill="url(#dg-senal-oro)" /><circle r="7" fill="#fff" /></g>
    {desde && conexion && <path className={c.conectando} d={`M ${desde.cx} ${desde.caja.y + desde.caja.h} L ${conexion.x} ${conexion.y}`} />}
    {/* Las sinapsis: donde cada arista toca su nodo. */}
    {geo.aristas.map(a => { const q = a.puntos[0], z = a.puntos[a.puntos.length - 1]; const tenue = foco !== null && !(a.hacia === foco && a.desde === previo)
      return <g key={`s-${a.clave}`} className={c.sinapsis} data-tipo={a.tipo} data-tenue={tenue || undefined}><circle cx={q.x} cy={q.y} r={5} /><circle cx={z.x} cy={z.y} r={3.5} /></g> })}
    {/* Las etiquetas, encima de las líneas. */}
    {geo.aristas.map(a => {
      const tasa = a.tasa ? tasaEntre(lecturas.get(a.desde) ?? null, lecturas.get(a.hacia) ?? null) : null
      if (!a.texto && !tasa) return null
      return <g key={`t-${a.clave}`} className={c.etiqueta} data-tipo={a.tipo}
        data-tenue={foco !== null && !(a.hacia === foco && a.desde === previo) || undefined} transform={`translate(${a.ancla.x} ${a.ancla.y})`}>
        <foreignObject x={-150} y={-40} width={300} height={80}><div className={c.etiquetaCaja}><span>{a.texto}{a.texto && tasa ? <br /> : null}{tasa && <b>{tasa}</b>}</span></div></foreignObject>
      </g>
    })}
  </svg>
}

// ── un nodo ──

function Nodo({ n, g, i, dato, claveDiagrama, elegido, foco, tenue, entrando, apagado, editando, cabina, alAbrir, alIr, alEntrar, alArrastrar, alConectar }: {
  n: NodoD; g: NodoGeo; i: number; dato: DatoLeido | null; claveDiagrama: string; elegido: boolean; foco: boolean; tenue: boolean; entrando: boolean; apagado: boolean
  editando: boolean; cabina: boolean
  alAbrir: (lado: 'izq' | 'der') => void; alIr: (d: string) => void; alEntrar: () => void
  alArrastrar: (ev: RPointerEvent<HTMLElement>) => void; alConectar: (ev: RPointerEvent<HTMLElement>) => void
}) {
  const prueba = pruebaCabina(n)
  // El panel sale del lado contrario al nodo: nunca tapa lo que explica.
  const ladoDe = (el: HTMLElement): 'izq' | 'der' => { const r = el.getBoundingClientRect(); return r.left + r.width / 2 > window.innerWidth / 2 ? 'izq' : 'der' }
  const area = areaTexto(n.forma, g.w, g.h)
  const tonoNombre = n.tono.startsWith('#') ? 'libre' : n.tono
  const etiquetaAccion = n.accion ?? (n.destino?.startsWith('doc:') ? 'Leer' : n.destino?.startsWith('lienzo:') ? 'Ir' : 'Abrir')
  const aria = [n.texto, n.detalle, dato ? `${dato.texto}${n.dato?.unidad ? ` ${n.dato.unidad}` : ''}, ${ESTADO_TEXTO[dato.estado]}` : null, n.cuello ? 'aquí se frena' : null, n.porConstruir ? 'por construir' : null].filter(Boolean).join('. ')
  return <div className={c.nodo} data-nodo={n.id} data-diagrama={claveDiagrama} data-forma={n.forma} data-tono={tonoNombre} data-control=""
    data-elegido={elegido || undefined} data-foco={foco || undefined} data-tenue={tenue || undefined} data-cuello={n.cuello || undefined}
    data-por-construir={n.porConstruir || undefined} data-museo={cabina && !prueba.pasa ? '' : undefined} data-mano={n.mano || undefined}
    data-entrando={entrando || undefined} data-apagado={apagado || undefined} data-estado={dato?.estado}
    style={{ left: g.caja.x, top: g.caja.y, width: g.w, height: g.h, ['--i' as string]: i, ...estiloTono(n.tono) } as CSSProperties}
    role="button" tabIndex={0} aria-label={aria}
    onPointerDown={editando ? alArrastrar : undefined}
    onClick={editando ? undefined : ev => { ev.stopPropagation(); alAbrir(ladoDe(ev.currentTarget)) }}
    onKeyDown={ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); alAbrir(ladoDe(ev.currentTarget)) } }}>
    {n.cuello && <span className={c.cuelloHalo} aria-hidden />}
    <svg className={c.forma} width={g.w} height={g.h} viewBox={`0 0 ${g.w} ${g.h}`} aria-hidden>
      <path className={c.relleno} d={trazoForma(n.forma, g.w, g.h)} />
      {trazoDetalle(n.forma, g.w, g.h) && <path className={c.detalleForma} d={trazoDetalle(n.forma, g.w, g.h)} />}
    </svg>
    <div className={c.contenido} style={{ left: area.x, top: area.y, width: area.w, height: area.h }} data-centro={n.forma === 'circulo' || n.forma === 'rombo' || undefined}>
      {(n.sello || n.icono || n.cuello) && <div className={c.fila}>
        {n.icono && <svg className={c.icono} viewBox="0 0 24 24" aria-hidden><path d={ICONO_D[n.icono]} /></svg>}
        {n.cuello && <span className={c.sello} data-estado="cuello">aquí se frena</span>}
        {n.sello && !n.cuello && <span className={c.sello} data-estado={n.sello.estado} title={n.sello.texto}>{SELLO_TEXTO[n.sello.estado]}</span>}
      </div>}
      <span className={c.texto}>{n.texto}</span>
      {dato
        ? <span className={c.dato} data-estado={dato.estado} title={dato.error}>
          <b>{dato.texto}</b>{dato.valor !== null && (n.dato?.unidad || n.dato?.meta !== undefined) && <small>{n.dato?.meta !== undefined ? (n.dato.meta === 0 && n.dato.mejor !== 'menos' ? `· meta ≥ 0 ` : `de ${n.dato.meta.toLocaleString('en-US')} `) : ''}{n.dato?.unidad ?? ''}</small>}
          {dato.avance !== null && <i className={c.barra} aria-hidden><i style={{ width: `${Math.min(100, dato.avance * 100)}%` }} /></i>}
        </span>
        : n.detalle && <span className={c.detalle}>{n.detalle}</span>}
      {cabina
        ? <span className={c.prueba} aria-label={`Dato ${prueba.dato ? 'sí' : 'no'}, meta ${prueba.meta ? 'sí' : 'no'}, acción ${prueba.accion ? 'sí' : 'no'}`}>
          <i data-ok={prueba.dato || undefined}>{prueba.dato ? '✓' : '✗'} dato</i><i data-ok={prueba.meta || undefined}>{prueba.meta ? '✓' : '✗'} meta</i><i data-ok={prueba.accion || undefined}>{prueba.accion ? '✓' : '✗'} acción</i>
        </span>
        : n.destino && <span className={c.pieNodo}>
          <button type="button" className={c.ir} data-control="" disabled={editando} tabIndex={editando ? -1 : 0}
            onClick={ev => { ev.stopPropagation(); if (!editando) alIr(n.destino!) }} title={`Ir a ${n.destino.replace(/^url:/, '')}`}>{etiquetaAccion}<i aria-hidden>↗</i></button>
        </span>}
    </div>
    {!editando && n.dentro && <button type="button" className={c.adentro} data-control="" onClick={ev => { ev.stopPropagation(); alEntrar() }}
      title="Ver lo que vive adentro">⊕ adentro</button>}
    {editando && <span className={c.puerto} data-control="" onPointerDown={ev => alConectar(ev)} title="Arrastra hasta otro nodo para conectarlos" />}
  </div>
}

// ── el panel de un nodo (en pantalla) ──

function EnPantalla({ children }: { children: ReactNode }) {
  const [montado, setMontado] = useState(false)
  useEffect(() => setMontado(true), [])
  return montado ? createPortal(children, document.body) : null
}

function Serie({ valores }: { valores: number[] }) {
  if (valores.length < 2) return null
  const Wd = 320, Hd = 64, min = Math.min(...valores), max = Math.max(...valores), span = max - min || 1
  const pts = valores.map((v, i) => [(i / (valores.length - 1)) * Wd, Hd - 6 - ((v - min) / span) * (Hd - 12)] as [number, number])
  const dd = monotono(pts)
  const u = pts[pts.length - 1]
  const cero = min < 0 && max > 0 ? Hd - 6 - ((0 - min) / span) * (Hd - 12) : null
  return <svg className={c.serie} viewBox={`0 0 ${Wd} ${Hd}`} preserveAspectRatio="none" aria-hidden>
    <path className={c.serieArea} d={`${dd} L ${Wd} ${Hd} L 0 ${Hd} Z`} />{cero !== null && <line className={c.serieCero} x1={0} x2={Wd} y1={cero} y2={cero} />}
    <path className={c.serieLinea} d={dd} /><circle cx={u[0]} cy={u[1]} r={4} />
  </svg>
}

function Panel({ n, dato, plantilla, lado, alCerrar, alIr, alEntrar }: {
  n: NodoD; dato: DatoLeido | null; plantilla: boolean; lado: 'izq' | 'der'; alCerrar: () => void; alIr: (d: string) => void; alEntrar: () => void
}) {
  const prueba = pruebaCabina(n)
  const falta = [!prueba.dato && 'un dato vivo de su fuente', prueba.dato && !prueba.meta && 'una meta: sin ella el dato no dice si vas bien', !prueba.accion && 'una acción a un clic'].filter(Boolean) as string[]
  return <EnPantalla>
    <aside className={c.panel} data-lado={lado} data-tono={n.tono.startsWith('#') ? 'libre' : n.tono} style={estiloTono(n.tono)} role="dialog" aria-label={n.texto}>
      <button type="button" className={c.cerrar} onClick={alCerrar} aria-label="Cerrar">×</button>
      <p className={c.panelCeja}>{n.sello ? <span className={c.sello} data-estado={n.sello.estado}>{SELLO_TEXTO[n.sello.estado]}</span> : null}
        {n.porConstruir && <span className={c.sello} data-estado="por-construir">por construir</span>}
        {n.cuello && <span className={c.sello} data-estado="cuello">aquí se frena</span>}</p>
      <h3 className={c.panelTitulo}>{n.texto}</h3>
      {n.detalle && <p className={c.panelDetalle}>{n.detalle}</p>}
      {n.destino && <button type="button" className={c.accionPrincipal} onClick={() => alIr(n.destino!)}>{n.accion ?? 'Abrir'} ↗</button>}
      {dato && n.dato && <section className={c.ahora} data-estado={dato.estado}>
        <p className={c.panelEtiqueta}>{plantilla ? 'Ejemplo' : 'Ahora'}</p>
        <p className={c.ahoraCifra}><b>{dato.texto}</b>{n.dato.unidad && dato.valor !== null && <span>{n.dato.unidad}</span>}</p>
        <p className={c.ahoraEstado}><i aria-hidden /><span>{lineaMeta(n, dato)}</span></p>
        {dato.avance !== null && <i className={c.barra} aria-hidden><i style={{ width: `${Math.min(100, dato.avance * 100)}%` }} /></i>}
        <Serie valores={dato.serie} />
        <p className={c.fuente}>{plantilla ? 'Un número inventado para enseñar: no sale de ninguna fuente.' : [dato.como && `Se lee como ${dato.como}.`, `Fuente: ${nombreFuente(n.dato.fuente, dato.nombre)}.`, dato.senal === 'dolor' ? 'El BI marca dolor: salió de su corredor del lado malo.' : dato.senal === 'placer' ? 'El BI marca placer: salió de su corredor del lado bueno.' : null, dato.error].filter(Boolean).join(' ')}</p>
      </section>}
      {n.simple && <section><p className={c.panelEtiqueta}>En simple</p><p className={c.simple}>{n.simple}</p></section>}
      {(n.acciones.length > 0 || n.dentro) && <section className={c.acciones}>
        {n.acciones.map((a, k) => <button key={k} type="button" className={c.accion} onClick={() => alIr(a.destino)}>{a.texto} ↗</button>)}
        {n.dentro && <button type="button" className={c.accion} onClick={alEntrar}>⊕ Ver lo que vive adentro</button>}
      </section>}
      <section className={c.cabinaPanel}>
        <p className={c.panelEtiqueta}>Prueba de cabina</p>
        <ul>
          <li data-ok={prueba.dato || undefined}>Dato vivo de su fuente</li>
          <li data-ok={prueba.meta || undefined}>Estado contra su meta</li>
          <li data-ok={prueba.accion || undefined}>Acción a un clic</li>
        </ul>
        <p className={c.fuente}>{prueba.pasa ? 'Cabina: se usa todos los días.' : `Museo por ahora: le falta ${falta.join(', ')}.`}</p>
        {n.sello?.texto && <p className={c.fuente}>Estado de la decisión: {n.sello.texto}.</p>}
      </section>
    </aside>
  </EnPantalla>
}

// ── el inspector de la mano ──

function Inspector({ n, hayMano, alCerrar, alCambiar, alQuitar, alRestablecer }: {
  n: NodoD; hayMano: boolean; alCerrar: () => void; alCambiar: (c: Partial<ManoDiagrama['nodos'][string]>) => void; alQuitar: () => void; alRestablecer: () => void
}) {
  const [hex, setHex] = useState(n.tono.startsWith('#') ? n.tono : '')
  return <EnPantalla>
    <aside className={c.panel} data-inspector="" role="dialog" aria-label={`Editar ${n.texto}`}>
      <button type="button" className={c.cerrar} onClick={alCerrar} aria-label="Cerrar">×</button>
      <p className={c.panelCeja}><span className={c.sello} data-estado="propuesta">{n.mano ? 'lo agregaste tú' : 'editas encima del dibujo de Levy'}</span></p>
      <label className={c.campo}><span>Texto</span><input key={`t-${n.id}`} defaultValue={n.texto} maxLength={120} onBlur={ev => { const v = ev.target.value.trim(); if (v && v !== n.texto) alCambiar({ texto: v }) }} onKeyDown={ev => { if (ev.key === 'Enter') (ev.target as HTMLInputElement).blur() }} /></label>
      <label className={c.campo}><span>Detalle</span><input key={`d-${n.id}`} defaultValue={n.detalle ?? ''} maxLength={240} onBlur={ev => { const v = ev.target.value.trim(); if (v !== (n.detalle ?? '')) alCambiar({ detalle: v }) }} onKeyDown={ev => { if (ev.key === 'Enter') (ev.target as HTMLInputElement).blur() }} /></label>
      <label className={c.campo}><span>A dónde lleva</span><input key={`u-${n.id}`} defaultValue={n.destino ?? ''} maxLength={600} placeholder="Pega un enlace: https://tu-pagina.com"
        onBlur={ev => { const v0 = ev.target.value.trim(); const v = /^https:\/\//i.test(v0) ? `url:${v0}` : v0; if (v !== (n.destino ?? '')) alCambiar({ destino: v }) }} onKeyDown={ev => { if (ev.key === 'Enter') (ev.target as HTMLInputElement).blur() }} /></label>
      <div className={c.campo}><span>Forma</span><div className={c.opciones}>{FORMAS.map(f => <button key={f} type="button" title={FORMA_TEXTO[f]} aria-label={FORMA_TEXTO[f]} data-activo={n.forma === f || undefined} onClick={() => alCambiar({ forma: f })}>
        <svg viewBox="0 0 64 40" aria-hidden><path d={trazoForma(f, f === 'circulo' ? 40 : 60, f === 'circulo' ? 40 : 36)} transform={f === 'circulo' ? 'translate(12 0)' : 'translate(2 2)'} /></svg></button>)}</div></div>
      <div className={c.campo}><span>Color</span><div className={c.opciones}>{TONOS.map(t => <button key={t} type="button" title={t} data-tono={t} data-activo={n.tono === t || undefined} className={c.muestra} onClick={() => alCambiar({ tono: t })} />)}
        <input className={c.hex} value={hex} placeholder="#ff9101" maxLength={7} onChange={ev => setHex(ev.target.value)} onBlur={() => { const t = leerTono(hex); if (t) alCambiar({ tono: t }) }} /></div></div>
      <div className={c.campo}><span>Tamaño</span><div className={c.opciones}>{(Object.keys(TAMANOS) as TamanoNombre[]).map(t => <button key={t} type="button" data-activo={n.tamano === t && n.w === undefined || undefined} onClick={() => alCambiar({ tamano: t, w: undefined, h: undefined })}>{t.toUpperCase()}</button>)}</div></div>
      <section className={c.acciones}>
        {hayMano && !n.mano && <button type="button" className={c.accion} onClick={alRestablecer}>Restablecer este nodo</button>}
        <button type="button" className={c.accion} data-peligro="" onClick={alQuitar}>{n.mano ? 'Borrar este nodo' : 'Quitar del diagrama'}</button>
      </section>
      <p className={c.fuente}>{n.mano ? 'Este nodo vive en tu mano: la receta no lo conoce.' : 'Lo que cambias es tuyo: si Levy vuelve a generar el diagrama, tu cambio se queda. «Quitar» lo oculta y se puede restablecer.'}</p>
    </aside>
  </EnPantalla>
}

function InspectorArista({ a, d, alCerrar, alCambiar, alQuitar }: { a: AristaD; d: DiagramaD; alCerrar: () => void; alCambiar: (c: { tipo?: TipoArista; texto?: string }) => void; alQuitar: () => void }) {
  const nombre = (id: string) => d.nodos.find(n => n.id === id)?.texto ?? id
  return <EnPantalla>
    <aside className={c.panel} data-inspector="" role="dialog" aria-label="Editar la flecha">
      <button type="button" className={c.cerrar} onClick={alCerrar} aria-label="Cerrar">×</button>
      <h3 className={c.panelTitulo}>{nombre(a.desde)} → {nombre(a.hacia)}</h3>
      <div className={c.campo}><span>Qué dice de la relación</span><div className={c.opcionesLista}>{TIPOS_ARISTA.map(t => <button key={t} type="button" data-activo={a.tipo === t || undefined} onClick={() => alCambiar({ tipo: t })}>{TIPO_TEXTO[t]}</button>)}</div></div>
      <label className={c.campo}><span>Etiqueta</span><input key={claveArista(a.desde, a.hacia)} defaultValue={a.texto ?? ''} maxLength={80} onBlur={ev => { const v = ev.target.value.trim(); if (v !== (a.texto ?? '')) alCambiar({ texto: v }) }} onKeyDown={ev => { if (ev.key === 'Enter') (ev.target as HTMLInputElement).blur() }} /></label>
      <section className={c.acciones}><button type="button" className={c.accion} data-peligro="" onClick={alQuitar}>Quitar esta flecha</button></section>
    </aside>
  </EnPantalla>
}

// ── la ruta guiada ──

function Recorrido({ d, ruta, paso, alPaso, alSalir, alIr, lecturas }: {
  d: DiagramaD; ruta: ReturnType<typeof rutaDe>; paso: number; alPaso: (k: number) => void; alSalir: () => void; alIr: (d: string) => void; lecturas: Map<string, DatoLeido | null>
}) {
  const [solo, setSolo] = useState(false)
  const p = ruta[paso]
  const n = p ? d.nodos.find(x => x.id === p.nodo) : null
  const dato = n ? lecturas.get(n.id) ?? null : null
  useEffect(() => {
    if (!solo) return
    const t = window.setTimeout(() => { if (paso < ruta.length - 1) alPaso(paso + 1); else setSolo(false) }, 6500)
    return () => window.clearTimeout(t)
  }, [solo, paso, ruta.length, alPaso])
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, [contenteditable]')) return
      if (e.key === 'ArrowRight' && paso < ruta.length - 1) { e.preventDefault(); alPaso(paso + 1) }
      if (e.key === 'ArrowLeft' && paso > 0) { e.preventDefault(); alPaso(paso - 1) }
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [paso, ruta.length, alPaso])
  if (!n) return null
  const texto = p.texto ?? n.simple ?? n.detalle ?? ''
  return <EnPantalla>
    <div className={c.recorrido} role="region" aria-label="Recorrido paso a paso">
      <div className={c.recPuntos} aria-hidden>{ruta.map((_, k) => <i key={k} data-hecho={k < paso || undefined} data-hoy={k === paso || undefined} />)}</div>
      <p className={c.recCeja}>Paso {paso + 1} de {ruta.length}</p>
      <h3 className={c.recTitulo}>{n.texto}{dato && <span className={c.recDato} data-estado={dato.estado}>{dato.texto}{n.dato?.unidad && dato.valor !== null ? ` ${n.dato.unidad}` : ''}</span>}</h3>
      {texto && <p className={c.recTexto}>{texto}</p>}
      <div className={c.recBotones}>
        <button type="button" onClick={() => alPaso(Math.max(0, paso - 1))} disabled={paso === 0} aria-label="Paso anterior">←</button>
        <button type="button" onClick={() => setSolo(x => !x)} aria-label={solo ? 'Pausar' : 'Reproducir'}>{solo ? '❚❚' : '▶'}</button>
        <button type="button" onClick={() => (paso < ruta.length - 1 ? alPaso(paso + 1) : alSalir())} aria-label={paso < ruta.length - 1 ? 'Siguiente paso' : 'Terminar'}>{paso < ruta.length - 1 ? '→' : '✓'}</button>
        {n.destino && <button type="button" className={c.recIr} onClick={() => alIr(n.destino!)}>{n.accion ?? 'Abrir'} ↗</button>}
        <button type="button" className={c.recSalir} onClick={alSalir}>Salir</button>
      </div>
    </div>
  </EnPantalla>
}
