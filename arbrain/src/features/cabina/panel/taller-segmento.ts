'use client'
/**
 * Qué segmento del Taller está a la vista, en una tienda y no en el
 * estado local del Taller (5 oct 2026). Así `mostrar {vista:"servidores"}`, la ruta /servidores y los avisos que aterrizan
 * con `?panel=taller&taller=servidores` cambian el segmento aunque el Taller ya esté abierto, y aunque viva en otra ventana
 * (el pedido viaja por el canal entre ventanas). Se recuerda en `arbrain.panelDerecho.taller`, el mismo lugar de antes.
 */
import { create } from 'zustand'
import { esEdicionCliente } from '@/lib/edicion'
import { escuchar, publicar } from './ventanas'
import { trMarca } from '@/shared/i18n'

// Catálogo de destinos históricos para las rutas y los acuses del panel. Operaciones se define aparte.
export type SegmentoTaller = 'terminales' | 'historia' | 'historial' | 'rutinas' | 'memoria' | 'maquina' | 'registro' | 'primer-dia' | 'operaciones' | 'git'
const TODOS: { id: SegmentoTaller; etiqueta: string; pregunta: string }[] = [
  { id: 'terminales', etiqueta: trMarca('Agentes'), pregunta: trMarca('¿Quién está trabajando para mí ahora?') },
  // Historia (28 oct 2026, Daniel: «cómo podemos obtener lo mejor de ambos mundos con vistas en el taller… así como VS Code, con
  // ramas y todo»): dejó de ser pestaña suelta del panel; arriba lo del dueño, debajo el historial de git para aprenderlo.
  { id: 'historia', etiqueta: trMarca('Historia'), pregunta: trMarca('¿Qué cambió en mi cerebro y quién lo hizo?') },
  { id: 'rutinas', etiqueta: trMarca('Rutinas'), pregunta: trMarca('¿Qué corre solo y cómo le fue?') },
  { id: 'memoria', etiqueta: trMarca('Memoria'), pregunta: trMarca('¿Qué sabe mi cerebro de mí?') },
  { id: 'maquina', etiqueta: trMarca('Computadora'), pregunta: trMarca('¿Está todo prendido?') },
]
/**
 * Edición cliente: Agentes, Rutinas, Memoria y Computadora. Revisado el 22 oct 2026 (prueba de Windows de Daniel: «no veo
 * Rutinas ni Máquina»). Rutinas volvió el 29 oct 2026 (T8 del inventario de la cohorte): en cliente pinta `RutinasCliente`,
 * que lee `/api/rutinas` (el `/schedule` de SU daemon) y no `/api/planning/crons` (sigue excluida: Studio y Supabase). Si las
 * rutinas no correrían (suscripción sin llave de tope, falta de llave, pausa), la pestaña lo dice arriba.
 * Computadora volvió el 29 oct 2026 (T16: un alumno con 8 GB, otro pidió «RAM y forzar salida», una Mac Mini dormida):
 * en cliente pinta `ComputadoraCliente`, que lee `/api/computadora` (SU daemon: memoria, disco, procesador, reposo y las apps
 * que más ocupan, con cerrar). La Máquina de Daniel (`/api/cabina/servidores`: sus servidores, launchd y la Casa) sigue fuera.
 * El resto sigue fuera:
 *  · Registro vive detrás de Máquina y Rutinas.
 *  · Historia lee el repo del Studio con git (`/api/historia` responde 404 en cliente).
 */
const CLIENTE = esEdicionCliente()
export const SEGMENTOS_CLIENTE: readonly SegmentoTaller[] = ['terminales', 'rutinas', 'memoria', 'maquina', 'historial']
/** En cliente, Computadora responde otra pregunta: la del alumno no es «¿está todo prendido?» sino si su máquina aguanta. */
const PREGUNTA_CLIENTE: Partial<Record<SegmentoTaller, string>> = { maquina: trMarca('¿Cómo va mi computadora?') }
export const SEGMENTOS_TALLER = CLIENTE
  ? TODOS.filter(t => SEGMENTOS_CLIENTE.includes(t.id)).map(t => ({ ...t, pregunta: PREGUNTA_CLIENTE[t.id] ?? t.pregunta }))
  : TODOS
/**
 * Tu primer día (5 nov 2026, encendido en la edición del alumno, ARBRAIN_PRIMER_DIA=0 lo apaga; features/primer-dia). No está en la lista fija: la
 * opción aparece en Operaciones solo cuando `/api/primer-dia` responde activo (bandera encendida, edición del alumno, sin ocultar).
 * Apagada, un pedido de este segmento cae en Agentes, como cualquier otro que no existe.
 */
export const SEGMENTO_PRIMER_DIA = { id: 'primer-dia' as const, etiqueta: trMarca('Tu primer día'), pregunta: trMarca('¿Qué le falta a mi negocio para vivir en mi cerebro?') }
// En cliente el historial solo contiene las entregas del propio daemon. La ruta del repositorio sigue bloqueada.
const HISTORIAL = CLIENTE ? 'historial' : 'historia'
const OPERACIONES_TALLER = [
  { id: 'memoria', etiqueta: trMarca('Memoria'), detalle: trMarca('¿Qué sabe mi cerebro de mí?') },
  { id: HISTORIAL, etiqueta: trMarca('Historial'), detalle: trMarca('Entregas y actividad reciente') },
  { id: 'git', etiqueta: trMarca('Git'), detalle: trMarca('Cambios, ramas y autoría') },
  { id: 'rutinas', etiqueta: trMarca('Rutinas'), detalle: trMarca('Programación y últimas ejecuciones') },
  { id: 'maquina', etiqueta: CLIENTE ? trMarca('Computadora') : trMarca('Servidores'), detalle: CLIENTE ? PREGUNTA_CLIENTE.maquina! : trMarca('Recursos, servicios y procesos') },
  { id: 'registro', etiqueta: trMarca('Registro'), detalle: trMarca('Eventos de servicios y rutinas') },
] as const
export const operacionesDisponibles = OPERACIONES_TALLER.filter(t => !CLIENTE || SEGMENTOS_CLIENTE.includes(t.id))
export function opcionesTaller(conPrimerDia: boolean) {
  return conPrimerDia
    ? [{ ...SEGMENTO_PRIMER_DIA, detalle: SEGMENTO_PRIMER_DIA.pregunta }, ...operacionesDisponibles]
    : operacionesDisponibles
}

const ALIAS: Record<string, SegmentoTaller> = { misiones: 'terminales', historial: HISTORIAL, agentes: 'terminales', servidores: 'maquina', servicios: 'maquina', archivos: 'memoria' }
/** El segmento al que lleva un id (nuevo o viejo); null si no es del Taller. */
export function aSegmento(v: unknown): SegmentoTaller | null {
  if (typeof v !== 'string') return null
  const id = Object.hasOwn(ALIAS, v) ? ALIAS[v] : v
  if (id === 'operaciones' || id === SEGMENTO_PRIMER_DIA.id) return id
  const destino = TODOS.find(t => t.id === id) ?? OPERACIONES_TALLER.find(t => t.id === id)
  if (!destino) return null
  return CLIENTE && !SEGMENTOS_CLIENTE.includes(destino.id) ? 'terminales' : destino.id
}
export const esSegmentoTaller = (v: unknown): v is SegmentoTaller => aSegmento(v) != null

const CLAVE = 'arbrain.panelDerecho'
function leer(): SegmentoTaller {
  try { return aSegmento(JSON.parse(localStorage.getItem(CLAVE) ?? '{}')?.taller) ?? 'terminales' } catch { return 'terminales' }
}
function recordar(v: SegmentoTaller) {
  try { localStorage.setItem(CLAVE, JSON.stringify({ ...JSON.parse(localStorage.getItem(CLAVE) ?? '{}'), taller: v })) } catch { /* sin almacenamiento */ }
}

export const useSegmentoTaller = create<{ segmento: SegmentoTaller; seleccion: number; cargado: boolean; cargar: () => void; elegir: (v: SegmentoTaller, avisar?: boolean) => void }>((set, get) => ({
  segmento: 'terminales', seleccion: 0, cargado: false,
  cargar: () => {
    if (get().cargado || typeof window === 'undefined') return
    set({ segmento: leer(), cargado: true })
    escuchar(m => { const v = m.tipo === 'taller-segmento' ? aSegmento(m.segmento) : null; if (v) get().elegir(v, false) })
  },
  elegir: (v, avisar = false) => {
    recordar(v)
    // Volver a pedir Agentes desde la cabecera también sale de un detalle ya abierto.
    set({ segmento: v, seleccion: get().seleccion + 1 })
    if (avisar) publicar({ tipo: 'taller-segmento', segmento: v })
  },
}))

/** Pone un segmento del Taller en esta ventana y en la que tenga el Taller. Un valor desconocido no hace nada. */
export function pedirSegmentoTaller(v: string) {
  const seg = aSegmento(v)
  if (!seg) return
  const st = useSegmentoTaller.getState()
  st.cargar(); st.elegir(seg, true)
}
