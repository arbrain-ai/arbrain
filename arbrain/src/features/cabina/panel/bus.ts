'use client'
/**
 * Receptor del bus del panel (4 oct 2026). Levy ya no depende de que esta ventana pinte su mensaje en el
 * momento justo: `mostrar {fijar|soltar|guardar}` deja un comando en el Studio y ESTA ventana lo aplica
 * sobre el panel real, sin importar quién abrió cada pestaña, y responde con un acuse que lleva el estado
 * verdadero del panel. Cada pocos segundos (y al cambiar el panel) también reporta sus pestañas, así Levy
 * sabe si hay alguien conectado y qué ve Daniel. Contrato: arbrain/server/src/cabina/panel-bus.ts.
 */
import { SEGMENTOS_TALLER, useSegmentoTaller } from './taller-segmento'
import { useEffect } from 'react'
import { isDesktopRuntime } from '@/lib/local-first/runtime'
import type { MostrarInput } from '../model'
import { coincide, reportar, nombrePestana, type PestanaReporte } from './bus-puro'
import { usePanelFijadas } from './fijadas'
import { usePanelAjustes } from './panel-ajustes'
import { medirVentanas, mostrarPanel } from './ventanas'
import { normalizarAjustes } from './menu-orden'
import { describirDestino, elegirVentana } from './destino-levy'
import { dispositivoId, escrituras, sinSdk } from './presencia'
import { nombreVentana, PRINCIPAL, ventanaDe } from './pestanas-fuera'
import { useRecientesStore } from '@/features/chat/stores/recientes-store'
import { pedidoCompartido, recibirCompartido } from './compartido'
import type { RespuestaCompartido } from './compartido-puro'
import { SABE, atenderConversacion, type ConversacionNueva } from './conversacion-nueva'
import { atenderEditorBus } from '@/features/editor/ventana'
import { aplicarOrden, aplicarOrdenJuego, CAPAS, PIELES, type Piel, describirEstado, esperarMapa, estadoMapa, hayMapa, type CapaMundo, type OrdenJuego, type OrdenMapa, type ResultadoOrden, type EstadoMapa } from '@/features/mundo/control'
import { esEdicionCliente } from '@/lib/edicion'

interface Comando { id: string; accion: 'fijar' | 'soltar' | 'guardar' | 'conversacion' | 'editor' | 'mapa'; input: MostrarInput; conversacion?: string; sesion?: ConversacionNueva; /** `mapa` (2 dic 2026): la orden para el mapa del mundo. */ orden?: unknown }
interface Acuse { comando: string; ok: boolean; detalle: string; cerradas: string[]; abiertas: string[]; pestanas: PestanaReporte[]; /** En qué ventana quedó lo que abrió. */ donde?: string }
/** La ventana que recibe lo que Levy abre, y cómo decirlo. */
export interface DestinoLevy { ventana: string; texto: string }

/**
 * Comandos nuevos que esta web sabe atender (el servidor no le manda los que no declare; panel-bus.ts › COMANDOS_NUEVOS).
 * `mapa` (2 dic 2026, obra modelo-del-mundo): solo en la instalación original; en la del alumno el mapa no existe.
 */
// `mapa-piel` (2 dic 2026, noche): esta web sabe cambiar la piel del mapa; a una anterior el servidor no le manda `piel`.
// `mapa-juego` (3 dic 2026): sabe reproducir partidas en el globo (OrdenJuego); a una anterior no se le mandan.
export const SABE_BUS: readonly string[] = [...SABE, ...(esEdicionCliente() ? [] : ['mapa', 'mapa-piel', 'mapa-juego'])]

const URL_PANEL = '/api/cabina/panel'
const CADA_MS = 3000
const CLAVE_APLICADOS = 'arbrain.panelBus.aplicados'

function idDeVentana(): string {
  try {
    let id = sessionStorage.getItem('arbrain.panelBus.cliente')
    if (!id) { id = `w-${Math.random().toString(36).slice(2, 10)}`; sessionStorage.setItem('arbrain.panelBus.cliente', id) }
    return id
  } catch { return `w-${Math.random().toString(36).slice(2, 10)}` }
}
function leerAplicados(): string[] {
  try { const v = JSON.parse(localStorage.getItem(CLAVE_APLICADOS) ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [] } catch { return [] }
}
function anotarAplicado(id: string) {
  try { localStorage.setItem(CLAVE_APLICADOS, JSON.stringify([...leerAplicados(), id].slice(-60))) } catch { /* sin almacenamiento */ }
}

/** El panel tal como está ahora. `casaEn` dice en qué ventana vive el Taller; `conversacion`, la que Daniel tiene abierta.
 *  `casa.tareas` queda siempre en false (la pestaña Tareas se retiró el 3 dic 2026; el servidor aún lee el campo). */
export function estadoReal() {
  const st = usePanelFijadas.getState()
  const casaEn = st.taller ? { taller: nombreVentana(ventanaDe(st.enVentana, 'taller')) } : {}
  const conversacion = useRecientesStore.getState().activaId
  return { pestanas: reportar(st.fijadas, st.activa, st.enVentana), casa: { tareas: false, taller: st.taller }, casaEn, activa: st.activa, ajustesRev: usePanelAjustes.getState().ajustes.rev, ...(conversacion ? { conversacion: sinSdk(conversacion) } : {}) }
}

/**
 * «Dónde abre Levy»: mide las ventanas de Arbrain donde están AHORA y elige según el ajuste (izquierda por defecto, 7 oct 2026).
 * Si no puede medir o la elegida no existe, el panel principal. Nunca lanza.
 */
export async function resolverDestino(): Promise<DestinoLevy> {
  const donde = usePanelAjustes.getState().ajustes.donde
  try {
    const medidas = await medirVentanas()
    const ventana = elegirVentana(donde, medidas)
    return { ventana, texto: describirDestino(donde, ventana, medidas) }
  } catch { return { ventana: PRINCIPAL, texto: `${nombreVentana(PRINCIPAL)} (no pude medir las ventanas)` } }
}

/** ¿Este pedido abre algo nuevo que deba ir a la ventana elegida? Fijar (y guardar con fijar), nunca soltar. */
export const abreAlgo = (cmd: Pick<Comando, 'accion' | 'input'>) => cmd.accion === 'fijar' || (cmd.accion === 'guardar' && !!cmd.input.fijar)

/** Aplica un comando de Levy sobre el panel real y dice qué pasó de verdad. */
export function aplicar(cmd: Comando, destino?: DestinoLevy): Acuse {
  const st = usePanelFijadas.getState()
  st.cargar()
  const input = cmd.input
  let ok = true, detalle = '', cerradas: string[] = [], abiertas: string[] = [], donde: string | undefined
  const cerrarVista = () => {
    const c = usePanelFijadas.getState().soltarVista(input)
    cerradas = c.map(f => nombrePestana(f.input))
    // Verdad, no esperanza: tras cerrar no puede quedar ninguna que coincida.
    const quedan = usePanelFijadas.getState().fijadas.filter(f => input.pestana ? f.id === input.pestana : coincide(f.input, input))
    if (!c.length) detalle = `no había ninguna pestaña que coincida con ${input.pestana ? `el id ${input.pestana}` : `${input.vista}${input.ruta ? ` · ${input.ruta}` : input.paginaId ? ` · ${input.paginaId}` : ''}`}; no cerré nada`
    if (quedan.length) detalle = `siguen abiertas: ${quedan.map(f => nombrePestana(f.input)).join(', ')}`
    return quedan.length === 0
  }
  try {
    if (cmd.accion === 'soltar') ok = cerrarVista()
    else if (cmd.accion === 'guardar' && !input.fijar) ok = cerrarVista()
    else {
      const antes = new Set(usePanelFijadas.getState().fijadas.map(f => f.id))
      const id = usePanelFijadas.getState().fijar(`levy-${cmd.id}`, input, true, { deLevy: true, conversacion: cmd.conversacion, guardada: cmd.accion === 'guardar', ventana: destino?.ventana })
      const existia = antes.has(id)
      mostrarPanel(id)
      const f = usePanelFijadas.getState().fijadas.find(x => x.id === id)
      // Dónde quedó de verdad (la pestaña que ya existía se queda donde Daniel la tenía).
      const real = ventanaDe(usePanelFijadas.getState().enVentana, id)
      donde = destino && real === destino.ventana ? destino.texto : `${nombreVentana(real)}${existia ? ' (ya estaba abierta ahí)' : ''}`
      // Servidores, Rutinas y Memoria no son pestaña propia: abren el Taller en su pestaña (fijadas.ts). Levy recibe cuál.
      if (id === 'taller') {
        ok = usePanelFijadas.getState().taller
        const seg = SEGMENTOS_TALLER.find(t => t.id === useSegmentoTaller.getState().segmento)
        if (ok) abiertas = [`Taller · ${seg?.etiqueta ?? 'Agentes'}`]; else detalle = 'el Taller no quedó abierto'
      }
      else {
        ok = !!f
        if (f) abiertas = [nombrePestana(f.input)]
        else detalle = 'la pestaña no quedó en el panel'
      }
    }
  } catch (e) { ok = false; detalle = e instanceof Error ? e.message : 'falló al aplicar' }
  return { comando: cmd.id, ok, detalle, cerradas, abiertas, pestanas: estadoReal().pestanas, ...(donde && abiertas.length ? { donde } : {}) }
}

// ── El mapa del mundo (2 dic 2026, CONTRATO §3 de docs/builds/2026-12-02-modelo-del-mundo) ──

/** Lo que `atenderMapa` toca: el control del mapa (features/mundo/control.ts) y el panel. Las pruebas pasan uno simulado. */
export interface ManosMapa {
  hayMapa: () => boolean
  esperarMapa: (ms: number) => Promise<boolean>
  aplicarOrden: (o: OrdenMapa) => Promise<ResultadoOrden>
  /** El juego sobre el globo (3 dic 2026): cargar y reproducir una partida, saltar de turno, pausar, salir. Sin él, el de control.ts. */
  aplicarOrdenJuego?: typeof aplicarOrdenJuego
  estadoMapa: () => EstadoMapa | null
  /** Abre (o enfoca) la pestaña Mundo en el panel PRINCIPAL: el mapa tiene que montar en esta ventana, la que atiende el bus. */
  abrirMundo: (cmd: Pick<Comando, 'id' | 'conversacion'>) => { ok: boolean; abiertas: string[]; donde?: string; detalle: string }
  /** Si el mapa activo vive en una pestaña del panel, la pone a la vista (Daniel ve moverse lo que Levy mueve). */
  alFrente: () => void
  /** ¿La pestaña Mundo vive en otra ventana? (su mapa monta allá, en otro documento, y desde aquí no se alcanza). */
  mundoEnOtraVentana: () => string | null
}

const ORDENES = new Set(['volar', 'anio', 'iluminar', 'capas', 'modo', 'piel', 'leer'])
/**
 * Duración de un vuelo cuando Levy no la pide. Va siempre explícita: Globo.tsx pasa `duration: duracionMs` a `flyTo` aunque
 * venga vacía, y MapLibre convierte esa llave sin valor en NaN («Invalid LngLat (NaN, NaN)»): la cámara no se mueve y el vuelo
 * se da por terminado (llamada real del 2 dic, nodos/levy/llamada-real.md). Tres segundos: se ve el viaje y no hace esperar.
 */
export const DURACION_VUELO_MS = 3000
/** La orden tal como llegó del Studio, revisada: forma de OrdenMapa o null. */
export function ordenDelBus(v: unknown): OrdenMapa | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (typeof o.que !== 'string' || !ORDENES.has(o.que)) return null
  const n = (x: unknown) => typeof x === 'number' && Number.isFinite(x) ? x : undefined
  const textos = (x: unknown) => Array.isArray(x) ? x.filter((y): y is string => typeof y === 'string').slice(0, 40) : undefined
  switch (o.que) {
    case 'leer': return { que: 'leer' }
    case 'volar': return { que: 'volar', ...(typeof o.lugar === 'string' ? { lugar: o.lugar.slice(0, 120) } : {}), ...(n(o.lon) != null && n(o.lat) != null ? { lon: n(o.lon), lat: n(o.lat) } : {}), ...(n(o.zoom) != null ? { zoom: n(o.zoom) } : {}), duracionMs: n(o.duracionMs) ?? DURACION_VUELO_MS }
    case 'anio': return n(o.anio) == null ? null : { que: 'anio', anio: n(o.anio)! }
    case 'iluminar': return { que: 'iluminar', lugares: textos(o.lugares) ?? [], ...(typeof o.nota === 'string' ? { nota: o.nota.slice(0, 120) } : {}), ...(o.limpiar === true ? { limpiar: true } : {}) }
    case 'capas': { const capas = (x: unknown) => textos(x)?.filter((c): c is CapaMundo => (CAPAS as readonly string[]).includes(c)); return { que: 'capas', ...(capas(o.prender)?.length ? { prender: capas(o.prender) } : {}), ...(capas(o.apagar)?.length ? { apagar: capas(o.apagar) } : {}) } }
    case 'modo': return o.modo === '2d' || o.modo === '3d' ? { que: 'modo', modo: o.modo } : null
    case 'piel': return (PIELES as readonly unknown[]).includes(o.piel) ? { que: 'piel', piel: o.piel as Piel } : null
  }
  return null
}

/**
 * La orden del juego tal como llegó del Studio (herramienta `mapa`, acciones de partida; cabina/mapa.ts › parseMapa), revisada:
 * forma de OrdenJuego o null. Turno y paso cuentan desde 1.
 */
export function ordenJuegoDelBus(v: unknown): OrdenJuego | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const ent = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 999 ? x : undefined
  switch (o.que) {
    case 'partida': return typeof o.id === 'string' && o.id.trim() ? { que: 'partida', id: o.id.trim().slice(0, 160), ...(ent(o.turno) ? { turno: ent(o.turno) } : {}), ...(ent(o.paso) ? { paso: ent(o.paso) } : {}), ...(o.reproducir === true ? { reproducir: true } : {}) } : null
    case 'turno': return ent(o.turno) ? { que: 'turno', turno: ent(o.turno)!, ...(ent(o.paso) ? { paso: ent(o.paso) } : {}) } : null
    case 'reproducir': case 'pausar': case 'salir_partida': return { que: o.que }
  }
  return null
}

const manosReales: ManosMapa = {
  hayMapa, esperarMapa, aplicarOrden, aplicarOrdenJuego, estadoMapa,
  abrirMundo: (cmd) => {
    // Sin destino a propósito: en el panel principal, nunca en «la ventana de la izquierda» (otro documento, otro control).
    const a = aplicar({ id: cmd.id, accion: 'fijar', input: { vista: 'mundo', titulo: 'Mundo' } as MostrarInput, conversacion: cmd.conversacion })
    return { ok: a.ok, abiertas: a.abiertas, donde: a.donde, detalle: a.detalle }
  },
  alFrente: () => {
    if (estadoMapa()?.donde !== 'panel') return
    const st = usePanelFijadas.getState()
    const f = st.fijadas.find(x => x.input.vista === 'mundo' && ventanaDe(st.enVentana, x.id) === PRINCIPAL)
    if (f) mostrarPanel(f.id)
  },
  mundoEnOtraVentana: () => {
    const st = usePanelFijadas.getState()
    st.cargar()
    const f = st.fijadas.find(x => x.input.vista === 'mundo')
    const v = f ? ventanaDe(st.enVentana, f.id) : PRINCIPAL
    return v === PRINCIPAL ? null : nombreVentana(v)
  },
}

const difLon = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180)
/**
 * ¿La cámara quedó donde se pidió? Con lon/lat, a más de 1.5° del destino es un vuelo que no llegó (fallo). Con un lugar por
 * nombre solo se sabe si se movió: si la cámara no cambió nada, puede que ya estuviera ahí o que el vuelo no se hiciera, y lo dice.
 */
export function revisarVuelo(o: Extract<OrdenMapa, { que: 'volar' }>, antes: EstadoMapa | null, despues: EstadoMapa): { fallo: boolean; nota: string } | null {
  const c = despues.centro
  if (o.lon != null && o.lat != null) {
    return Math.abs(c.lat - Math.max(-85, Math.min(85, o.lat))) > 1.5 || difLon(c.lon, o.lon) > 1.5 ? { fallo: true, nota: 'Pero la cámara no llegó ahí (mira «Ahora»): el vuelo no se hizo.' } : null
  }
  if (antes && Math.abs(antes.centro.lat - c.lat) < 0.01 && difLon(antes.centro.lon, c.lon) < 0.01 && Math.abs(antes.zoom - despues.zoom) < 0.01) return { fallo: false, nota: 'La cámara no cambió: ya estaba ahí o el vuelo no se hizo.' }
  return null
}

/**
 * Cuánto espera a que monte el mapa tras abrir la pestaña (cargar datos y teselas; en el Studio, unos segundos) y luego a que
 * tenga sus países. Mientras atiende, esta ventana no late: 12 + 5 s de carga más 8 s de vuelo quedan bajo los 30 s en que el
 * Studio la daría por ida.
 */
export const ESPERA_MONTAR_MS = 12_000
const ESPERA_DATOS_MS = 5_000
/** Lo que tarda el globo en pintar un cambio de estado de React (iluminar, capas) antes de leerlo. */
const PINTAR_MS = 150
const hasta = async (listo: () => boolean, ms: number) => { const fin = Date.now() + ms; while (!listo() && Date.now() < fin) await new Promise(r => setTimeout(r, 100)) }

/**
 * Atiende el comando `mapa` de Levy y dice qué pasó DE VERDAD (el acuse que lee la herramienta). Si no hay mapa montado, abre
 * la pestaña Mundo en el panel principal y espera a que monte (salvo `leer`: leer no abre nada). Si el mapa ya está, aplica la
 * orden; las que cambian algo traen la pestaña a la vista. El detalle lleva el resultado y, en una línea, lo que hay en pantalla.
 * Nunca lanza.
 */
export async function atenderMapa(cmd: Pick<Comando, 'id' | 'conversacion' | 'orden'>, manos: ManosMapa = manosReales, esperaMs = ESPERA_MONTAR_MS): Promise<{ ok: boolean; detalle: string; abiertas: string[]; donde?: string }> {
  const juego = ordenJuegoDelBus(cmd.orden)
  if (juego) return atenderJuego(juego, cmd, manos, esperaMs)
  const orden = ordenDelBus(cmd.orden)
  if (!orden) return { ok: false, detalle: 'La orden del mapa llegó incompleta; no hice nada.', abiertas: [] }
  let abiertas: string[] = [], donde: string | undefined
  try {
    if (!manos.hayMapa()) {
      if (orden.que === 'leer') return { ok: true, detalle: 'No tiene el mapa abierto (ni la sección Mundo ni la pestaña Mundo del panel): no hay nada en pantalla que leer.', abiertas: [] }
      const fuera = manos.mundoEnOtraVentana()
      if (fuera) return { ok: false, detalle: `La pestaña Mundo vive en ${fuera} y desde ahí todavía no la muevo; que la regrese al panel principal o abra la sección Mundo.`, abiertas: [] }
      const a = manos.abrirMundo(cmd)
      if (!a.ok) return { ok: false, detalle: `No pude abrir la pestaña Mundo${a.detalle ? `: ${a.detalle}` : ''}.`, abiertas: [] }
      abiertas = a.abiertas; donde = a.donde
      if (!(await manos.esperarMapa(esperaMs))) return { ok: false, detalle: `Abrí la pestaña Mundo, pero el mapa no terminó de cargar en ${Math.round(esperaMs / 1000)} s; no apliqué la orden (repítela en un momento).`, abiertas, ...(donde ? { donde } : {}) }
      // El globo se registra antes de tener sus países: sin ellos no encuentra «Taiwán» (llamada real, fase b). Se esperan.
      await hasta(() => (manos.estadoMapa()?.visibles.paises.length ?? 0) > 0, ESPERA_DATOS_MS)
    } else if (orden.que !== 'leer') manos.alFrente()
    const antes = orden.que === 'volar' ? manos.estadoMapa() : null
    const r = await manos.aplicarOrden(orden)
    // Iluminar y capas cambian el estado de React: el globo lo refleja un cuadro después. El «Ahora» se lee ya pintado.
    if (orden.que !== 'leer') await new Promise(res => setTimeout(res, PINTAR_MS))
    const estado = orden.que === 'leer' ? r.estado : manos.estadoMapa() ?? r.estado
    const ahora = estado ? describirEstado(estado) : ''
    // Verdad, no esperanza: un vuelo que el mapa da por hecho sin que la cámara llegue (o sin que se mueva) no se acusa como hecho.
    const v = orden.que === 'volar' && r.ok && estado && !/sigue tras/.test(r.detalle) ? revisarVuelo(orden, antes, estado) : null
    const detalle = orden.que === 'leer' || !ahora ? r.detalle : `${r.detalle}${v ? ` ${v.nota}` : ''} Ahora: ${ahora}.`
    return { ok: r.ok && !v?.fallo, detalle, abiertas, ...(donde ? { donde } : {}) }
  } catch (e) {
    return { ok: false, detalle: `El mapa no pudo: ${e instanceof Error ? e.message : String(e)}`.slice(0, 240), abiertas, ...(donde ? { donde } : {}) }
  }
}

/**
 * El juego sobre el globo (3 dic 2026, herramienta `mapa` de Levy: reproducir, saltar, pausar, seguir, salir de la partida).
 * Cargar una partida abre la pestaña Mundo si no hay globo, como cualquier orden del mapa; las demás necesitan una partida ya
 * cargada y, sin globo, dicen que no hay. Aplica con control.ts › aplicarOrdenJuego y acusa con lo que quedó en pantalla.
 */
async function atenderJuego(orden: OrdenJuego, cmd: Pick<Comando, 'id' | 'conversacion'>, manos: ManosMapa, esperaMs: number): Promise<{ ok: boolean; detalle: string; abiertas: string[]; donde?: string }> {
  let abiertas: string[] = [], donde: string | undefined
  try {
    if (!manos.hayMapa()) {
      if (orden.que === 'salir_partida') return { ok: true, detalle: 'No tiene el mapa abierto: no hay partida que cerrar.', abiertas: [] }
      if (orden.que !== 'partida') return { ok: false, detalle: 'No tiene el mapa abierto, así que no hay partida cargada: primero reproduce una (mapa {accion:"reproducir", partida}).', abiertas: [] }
      const fuera = manos.mundoEnOtraVentana()
      if (fuera) return { ok: false, detalle: `La pestaña Mundo vive en ${fuera} y desde ahí todavía no la muevo; que la regrese al panel principal o abra la sección Mundo.`, abiertas: [] }
      const a = manos.abrirMundo(cmd)
      if (!a.ok) return { ok: false, detalle: `No pude abrir la pestaña Mundo${a.detalle ? `: ${a.detalle}` : ''}.`, abiertas: [] }
      abiertas = a.abiertas; donde = a.donde
      if (!(await manos.esperarMapa(esperaMs))) return { ok: false, detalle: `Abrí la pestaña Mundo, pero el mapa no terminó de cargar en ${Math.round(esperaMs / 1000)} s; no cargué la partida (repítelo en un momento).`, abiertas, ...(donde ? { donde } : {}) }
    } else manos.alFrente()
    const r = await (manos.aplicarOrdenJuego ?? aplicarOrdenJuego)(orden)
    await new Promise(res => setTimeout(res, PINTAR_MS))
    const estado = manos.estadoMapa()
    const detalle = estado ? `${r.detalle} Ahora: ${describirEstado(estado)}.` : r.detalle
    return { ok: r.ok, detalle, abiertas, ...(donde ? { donde } : {}) }
  } catch (e) {
    return { ok: false, detalle: `El juego no pudo: ${e instanceof Error ? e.message : String(e)}`.slice(0, 240), abiertas, ...(donde ? { donde } : {}) }
  }
}

/** Los comandos `mapa` que esta ventana ya volvió a aplicar tras una recarga (cada uno una sola vez). */
const CLAVE_MAPA_REPETIDOS = 'arbrain.panelBus.mapaRepetidos'

/**
 * Un comando que esta ventana ya había empezado y cuyo acuse no llegó al Studio (falla 1 de docs/builds/2026-12-02-modelo-del-
 * mundo/fallas-1: con el mapa cerrado, `anio 1950` volvió como «aplicado antes de recargar la ventana» y el año se perdió).
 * Para las pestañas basta con acusarlo: el panel se recuerda entre recargas. El mapa no: el globo, su año y su cámara viven en
 * la página, y si la página volvió a nacer a media orden (recarga, o Safari del iPhone que tira la pestaña al volver del fondo)
 * lo pedido se perdió con ella. Por eso un comando `mapa` de una vida anterior se vuelve a aplicar (abrir el mapa si hace falta,
 * esperar y aplicar; las órdenes del mapa dan lo mismo aplicadas dos veces) y se acusa con lo que de verdad hay. Una sola vez:
 * si la página vuelve a caer en el reintento, se dice que no quedó.
 */
export async function acusarRepetido(cmd: Pick<Comando, 'id' | 'accion' | 'conversacion' | 'orden'>, deOtraVida: boolean, manos: ManosMapa = manosReales, esperaMs = ESPERA_MONTAR_MS): Promise<{ ok: boolean; detalle: string; abiertas: string[]; donde?: string }> {
  if (cmd.accion !== 'mapa' || !deOtraVida) return { ok: true, detalle: 'aplicado antes de recargar la ventana', abiertas: [] }
  const leer = (): string[] => { try { const v = JSON.parse(localStorage.getItem(CLAVE_MAPA_REPETIDOS) ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [] } catch { return [] } }
  if (leer().includes(cmd.id)) return { ok: false, detalle: 'La ventana se recargó dos veces mientras aplicaba esta orden del mapa; no quedó aplicada. Repítela.', abiertas: [] }
  try { localStorage.setItem(CLAVE_MAPA_REPETIDOS, JSON.stringify([...leer(), cmd.id].slice(-30))) } catch { /* sin almacenamiento */ }
  const r = await atenderMapa(cmd, manos, esperaMs)
  return { ...r, detalle: `La ventana se recargó a media orden; la apliqué de nuevo. ${r.detalle}` }
}

/**
 * El pulso del latido. Un `setTimeout` de una ventana oculta u ocluida lo frena el navegador (a uno por minuto o peor), y la app
 * «abierta y en uso» dejaba de latir: Levy la veía desconectada (7 oct 2026). Un Worker no se frena así; sin Worker, `setInterval`.
 */
function pulso(cada: number, latir: () => void): () => void {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${cada})`], { type: 'text/javascript' }))
    const w = new Worker(url)
    URL.revokeObjectURL(url)
    w.onmessage = latir
    return () => w.terminate()
  } catch {
    const t = setInterval(latir, cada)
    return () => clearInterval(t)
  }
}

/** Monta el latido y la atención de pedidos (solo la ventana principal). */
export function useAtenderPanel() {
  useEffect(() => {
    const clientId = idDeVentana()
    const etiqueta = isDesktopRuntime() ? 'App de escritorio de Arbrain' : 'Arbrain en el navegador'
    const dispositivo = dispositivoId()
    let vivo = true, enCurso = false, otraVez = false
    const acuses: Acuse[] = []
    const aplicados = new Set(leerAplicados())
    // Lo que una vida anterior de esta ventana empezó (recarga, o Safari del iPhone que la tira al volver del fondo).
    const deOtraVida = new Set(aplicados)
    usePanelAjustes.getState().cargar()

    const sincronizar = async () => {
      if (enCurso) { otraVez = true; return }
      enCurso = true
      const enviados = acuses.splice(0)
      try {
        const r = await fetch(URL_PANEL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
          body: JSON.stringify({ clientId, etiqueta, dispositivo, sabe: SABE_BUS, escribio: escrituras(), ...estadoReal(), acuses: enviados, compartido: pedidoCompartido() }) })
        if (!r.ok) throw new Error(String(r.status))
        const { comandos, ajustes, compartido } = await r.json() as { comandos?: Comando[]; ajustes?: { rev: number; orden: string[]; ocultas: string[]; donde?: string }; compartido?: RespuestaCompartido }
        // El panel compartido entre aparatos (14 oct 2026, compartido.ts): lo que cambió en otro aparato llega aquí. Va ANTES de
        // los comandos de Levy, para que lo que él abra caiga sobre el panel ya al día.
        recibirCompartido(compartido)
        // La config del «+» (Ajustes › Panel, o Levy) viaja en el latido: se aplica y la próxima vez se reporta su versión (el acuse).
        if (ajustes) usePanelAjustes.getState().recibir(normalizarAjustes(ajustes), true)
        for (const cmd of comandos ?? []) {
          if (aplicados.has(cmd.id)) {
            // Ya lo apliqué pero el servidor no tiene mi acuse (recargué antes de enviarlo): acuso con el estado de ahora. Un comando
            // `mapa` de otra vida se vuelve a aplicar (acusarRepetido): lo que hizo murió con la página.
            if (!acuses.some(a => a.comando === cmd.id)) { const r = await acusarRepetido(cmd, deOtraVida.has(cmd.id)); acuses.push({ comando: cmd.id, ...r, cerradas: [], pestanas: estadoReal().pestanas }); otraVez = true }
            continue
          }
          aplicados.add(cmd.id); anotarAplicado(cmd.id)
          // La conversación nueva que Levy abrió (31 oct 2026) no toca el panel: Fijadas la pinta y, si la pidió abierta, se abre.
          // Levy abre el editor (19 nov 2026, contrato del motor §12.3): su ventana en el otro monitor, en ese proyecto.
          // Levy mueve el mapa del mundo (2 dic 2026, herramienta `mapa`): si no hay mapa, abre la pestaña Mundo, espera y aplica.
          if (cmd.accion === 'mapa') { const r = await atenderMapa(cmd); acuses.push({ comando: cmd.id, ...r, cerradas: [], pestanas: estadoReal().pestanas }); otraVez = true; continue }
          if (cmd.accion === 'editor') { const r = await atenderEditorBus(cmd.input); acuses.push({ comando: cmd.id, ...r, cerradas: [], pestanas: estadoReal().pestanas }); otraVez = true; continue }
          if (cmd.accion === 'conversacion') { const r = await atenderConversacion(cmd.sesion); acuses.push({ comando: cmd.id, ...r, cerradas: [], abiertas: [], pestanas: estadoReal().pestanas }); otraVez = true; continue }
          // Lo que Levy abre cae en la ventana que Daniel eligió (por defecto la de la izquierda): se mide antes de aplicar.
          acuses.push(aplicar(cmd, abreAlgo(cmd) ? await resolverDestino() : undefined)); otraVez = true
        }
      } catch { acuses.unshift(...enviados) } // sin conexión con el Studio: el acuse sale en el próximo latido
      finally { enCurso = false }
      if (vivo && otraVez) { otraVez = false; void sincronizar() }
    }
    const latir = () => { void sincronizar() }
    latir()
    const parar = pulso(CADA_MS, latir)
    // Al volver a la ventana o a la red, late en el acto sin esperar al pulso.
    const alVolver = () => { if (!document.hidden) latir() }
    document.addEventListener('visibilitychange', alVolver); window.addEventListener('focus', latir); window.addEventListener('online', latir)
    // Cualquier cambio del panel (a mano o por Levy) se reporta enseguida, sin esperar al latido.
    let aviso: ReturnType<typeof setTimeout> | undefined
    const reportarYa = () => { clearTimeout(aviso); aviso = setTimeout(() => { void sincronizar() }, 400) }
    const sub1 = usePanelFijadas.subscribe(reportarYa)
    const sub2 = usePanelAjustes.subscribe((st, antes) => { if (st.ajustes.rev !== antes.ajustes.rev) reportarYa() })
    return () => { vivo = false; parar(); clearTimeout(aviso); sub1(); sub2(); document.removeEventListener('visibilitychange', alVolver); window.removeEventListener('focus', latir); window.removeEventListener('online', latir) }
  }, [])
}
