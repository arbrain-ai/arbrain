/**
 * Herramienta `mapa` de la Cabina (obra docs/builds/2026-12-02-modelo-del-mundo, CONTRATO §3): Levy mueve el mapa del
 * mundo que Daniel ve en Arbrain mientras le explica (volar, año, iluminar, capas, 2D/3D) y lee qué está viendo.
 *
 * Camino: la herramienta valida la orden aquí (pura), la deja en el bus del panel como comando `mapa` (panel-bus.ts ›
 * emitirMapa, solo para una web que declara `sabe: ['mapa']`) y responde con lo que la app confirmó (informeMapa). La app
 * (arbrain/src/features/cabina/panel/bus.ts › atenderMapa) abre la vista `mundo` en el panel si no hay mapa montado, aplica la
 * orden con `features/mundo/control.ts` y acusa con el resultado y el estado legible.
 *
 * La forma de la orden es la de `OrdenMapa` del contrato (control.ts); este módulo la repite del lado del servidor porque
 * el daemon no importa código de la web. Una prueba de la web (tests/cabina/mapa-contrato.test.ts) vigila que no se separen.
 */
import { DUENO } from '../dueno.js'

export const ACCIONES_MAPA = ['volar', 'anio', 'iluminar', 'capas', 'modo', 'piel', 'leer'] as const
export type AccionMapa = typeof ACCIONES_MAPA[number]
/**
 * El juego sobre el globo (3 dic 2026, pendiente 4 de la etapa 2): las partidas del modelo del mundo. listar_partidas lo
 * contesta el servidor (lee los índices del disco; no hace falta la app); marcador abre la vista `marcador` como `mostrar`;
 * las demás viajan a la app como `OrdenJuego` de control.ts.
 */
export const ACCIONES_JUEGO = ['listar_partidas', 'reproducir', 'saltar', 'pausar', 'seguir', 'salir_partida', 'marcador'] as const
export type AccionJuego = typeof ACCIONES_JUEGO[number]
export const CAPAS_MAPA = ['relieve', 'rios', 'lagos', 'fronteras', 'ciudades', 'fisico', 'etiquetas'] as const
export type CapaMapa = typeof CAPAS_MAPA[number]
/** Las pieles del planeta (2 dic 2026, noche): la misma forma que `Piel` de control.ts. */
export const PIELES_MAPA = ['noche', 'satelite', 'papel'] as const
export type PielMapa = typeof PIELES_MAPA[number]

/** La orden que viaja por el bus: la misma forma que `OrdenMapa` de arbrain/src/features/mundo/control.ts. */
export type OrdenMapa =
  | { que: 'volar'; lugar?: string; lon?: number; lat?: number; zoom?: number; duracionMs?: number }
  | { que: 'anio'; anio: number }
  | { que: 'iluminar'; lugares: string[]; nota?: string; limpiar?: boolean }
  | { que: 'capas'; prender?: CapaMapa[]; apagar?: CapaMapa[] }
  | { que: 'modo'; modo: '2d' | '3d' }
  | { que: 'piel'; piel: PielMapa }
  | { que: 'leer' }

/** La orden del juego que viaja por el bus: la misma forma que `OrdenJuego` de control.ts (turno y paso desde 1). */
export type OrdenJuego =
  | { que: 'partida'; id: string; turno?: number; paso?: number; reproducir?: boolean }
  | { que: 'turno'; turno: number; paso?: number }
  | { que: 'reproducir' } | { que: 'pausar' } | { que: 'salir_partida' }
/** Lo que lleva un comando `mapa` del bus: una orden del mapa o una del juego. */
export type OrdenBus = OrdenMapa | OrdenJuego
const QUE_JUEGO = new Set(['partida', 'turno', 'reproducir', 'pausar', 'salir_partida'])
export const esOrdenJuego = (o: OrdenBus | undefined): o is OrdenJuego => !!o && QUE_JUEGO.has(o.que)

/** Lo que pidió Levy con una acción del juego: listar (lo contesta el servidor), el marcador (una vista) o una orden para la app. */
export type PedidoJuego = { tipo: 'listar' } | { tipo: 'marcador' } | { tipo: 'orden'; orden: OrdenJuego; consulta?: string }

// Dieta de contexto: esta descripción viaja en CADA turno (dieta.test.ts, TOPE_CABINA). El detalle vive en ayuda {tema:"mapa"}.
// 3 dic 2026: para que entraran las partidas sin estirar el tope, el detalle pasó a ayuda {tema:"mapa"}: «(lo abre en su panel
// si falta)», y los campos finos (nota, limpiar, paso) se aceptan sin anunciarse; lugares/prender/apagar van como texto con comas.
export const MAPA_DESCRIPTION = `El mapa del mundo de ${DUENO} y sus partidas; afirma solo lo que su app confirmó. Detalle: ayuda {tema:"mapa"}.`

/** El texto largo, a demanda (ayuda {tema:"mapa"}). */
export const textoMapaLargo = (quien: string) => `El mapa del mundo de Arbrain (sección Mundo y pestaña «Mundo» del panel): el planeta real con relieve de tierra y fondo marino, ríos, lagos, fronteras y ciudades, con fronteras históricas por año. Úsalo para enseñar geopolítica mientras conversas: mueve el mapa y luego explica lo que ${quien} está viendo. Una orden por llamada; cada respuesta trae lo que la app confirmó y el estado nuevo (centro, zoom, año, iluminados, países y ciudades en pantalla). Si no tiene el mapa abierto, la app abre la pestaña Mundo en su panel principal y espera a que cargue (leer no abre nada). accion:
· volar: lugar (país, ciudad o rasgo físico por su nombre en español o inglés, o ISO3: «Corea del Sur», «Himalaya», «Golfo Pérsico») o lon y lat en grados; zoom opcional 0–12 (1.5 el planeta, 3–4 una región, 5–6 un país chico, 7+ una ciudad); duracionMs opcional. Si no encuentra el lugar, pásale lon/lat.
· anio: fronteras políticas de ese año, de 1000 a. C. a hoy: un número (negativo = antes de Cristo, astronómico: 0 = 1 a. C., −499 = 500 a. C.) o texto («117», «500 a. C.», «44 a.C.», «1550 d. C.»); un intervalo («1547-1551», «146 a. C.–117») pone su primer año. Antes de 1886 el dato viene por tramos (Cliopatria; Mesoamérica y otras regiones reconstruidas por Arbrain con sus fuentes): la respuesta dice de qué año a qué año vale ese mapa; dilo así («este mapa vale de 117 a 126»). Desde 1886, CShapes año por año. Fuera del rango usa el más cercano y lo dice. El año en curso o uno futuro = las de hoy.
· iluminar: lugares = países a iluminar, en lista o texto separado por comas (nombre es/en o ISO3; las de ese año si hay año puesto), nota = una línea que se pinta junto a la luz; limpiar:true (o lugares vacío) apaga la luz. Iluminar reemplaza lo iluminado antes.
· capas: prender y/o apagar, en lista o texto separado por comas, de ${CAPAS_MAPA.join(', ')} (fisico = mares, cordilleras y desiertos; etiquetas = los nombres).
· modo: 2d (mapa plano) o 3d (globo).
· piel: cómo se viste el planeta, como el botón de capas de Google Maps: noche (la de siempre, relieve en la noche con oro), satelite (la Tierra como foto real de día, NASA) o papel (atlas grabado claro, crema, relieve a trazos; la natural para historia). No mueve la cámara ni cambia año, luz o capas.
· leer: qué ve ${quien} ahora, en una línea; úsalo antes de afirmar qué tiene en pantalla.
El juego del modelo del mundo (partidas simuladas de los jugadores del mundo, turno por turno, sobre el globo):
· listar_partidas: las partidas que hay (fase 1, motor v2 y motor v3) con su número, id, título, turnos y preguntas; la última de la lista es la más reciente. No necesita la app.
· reproducir: partida = su id, su número o «ultima»; abre el globo si hace falta, carga la partida y la echa a andar paso a paso. turno y paso opcionales (desde 1) para empezar ahí.
· saltar: turno (desde 1) y paso opcional, dentro de la partida cargada.
· pausar: detiene la reproducción en el paso a la vista.
· seguir: la reanuda desde ahí.
· salir_partida: cierra la partida; el globo vuelve a como estaba (año, luz, cámara).
· marcador: abre en su panel la vista del marcador: las 14 preguntas, mercado contra IA contra simulación, Brier al resolverse y la prueba del sello.
Si la respuesta dice «NO confirmado» o «NO lo hizo», no afirmes que el mapa se movió. El mapa vive en la ventana principal de Arbrain.`

const num = (v: unknown): number | undefined => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v)
  return undefined
}
const texto = (v: unknown, max: number, campo: string): string | undefined => {
  if (v == null || v === '') return undefined
  if (typeof v !== 'string') throw new Error(`${campo} debe ser texto.`)
  return v.trim().slice(0, max) || undefined
}
const sinAcentos = (s: string) => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().trim()

/**
 * Un año dicho como lo dice una persona, a numeración astronómica (la del globo: 0 = 1 a. C., −499 = 500 a. C.):
 * 117, -499, «117», «500 a. C.», «44 a.C.», «500 BC», «1550 d. C.», «AD 117», «año 800». Un intervalo («1547-1551»,
 * «146 a. C.–117», «del 1500 al 1520») vale por su primer año. null si no se entiende.
 */
export function anioDeTexto(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null
  if (typeof v !== 'string' || !v.trim()) return null
  const t = sinAcentos(v).replace(/[–—]/g, '-').replace(/\s+/g, ' ')
  // El primer año del texto con su era (a. C. / BC / antes de Cristo; d. C. / AD); si la era va solo al final de un
  // intervalo («500-300 a. C.»), vale para los dos extremos.
  const m = t.match(/^(?:del |de |entre )?(-?\d{1,5})\s*(a\.?\s*c\.?|a\.?\s*de\s*c\.?|antes de cristo|bc|bce|d\.?\s*c\.?|ad|ce)?(?:\s*(?:-|al|a|y)\s*(-?\d{1,5})\s*(a\.?\s*c\.?|a\.?\s*de\s*c\.?|antes de cristo|bc|bce|d\.?\s*c\.?|ad|ce)?)?\s*$/)
    ?? t.match(/^(?:ad|ano) (\d{1,5})()()()$/)
  if (!m) return null
  const n = Number(m[1])
  if (!Number.isFinite(n)) return null
  const era = m[2] || (m[3] != null ? m[4] : '') || ''
  const antes = /^(a|antes|bc|bce)/.test(era.replace(/\s/g, '')) && !/^ad/.test(era)
  return antes ? 1 - Math.abs(n) : n
}
/** Cómo se puede decir cada capa («ríos», «nombres», «mares»…). */
/** Cómo se puede decir cada piel («satélite», «foto», «atlas», «oscuro»…). */
const ALIAS_PIEL: Record<string, PielMapa> = {
  noche: 'noche', nocturna: 'noche', nocturno: 'noche', oscura: 'noche', oscuro: 'noche', luminorphism: 'noche', normal: 'noche',
  satelite: 'satelite', satelital: 'satelite', foto: 'satelite', fotografia: 'satelite', real: 'satelite', dia: 'satelite',
  papel: 'papel', atlas: 'papel', grabado: 'papel', clara: 'papel', claro: 'papel', antiguo: 'papel', pergamino: 'papel',
}
const ALIAS_CAPA: Record<string, CapaMapa> = { relieve: 'relieve', terreno: 'relieve', rios: 'rios', lagos: 'lagos', fronteras: 'fronteras', limites: 'fronteras', ciudades: 'ciudades', fisico: 'fisico', mares: 'fisico', cordilleras: 'fisico', etiquetas: 'etiquetas', nombres: 'etiquetas' }

/** «Corea del Norte, Corea del Sur» → ['Corea del Norte', 'Corea del Sur'] (las listas viajan como texto: dieta de contexto). */
const porComas = (v: string) => v.split(/[,;]/).map(x => x.trim()).filter(Boolean)

function capas(v: unknown, campo: string): CapaMapa[] | undefined {
  if (v == null) return undefined
  const lista = typeof v === 'string' ? porComas(v) : v
  if (!Array.isArray(lista)) throw new Error(`${campo} debe ser una lista de capas (${CAPAS_MAPA.join(', ')}).`)
  const fuera = lista.filter(x => typeof x !== 'string' || !ALIAS_CAPA[sinAcentos(x)])
  if (fuera.length) throw new Error(`${campo}: ${fuera.map(x => `«${String(x)}»`).join(', ')} no es una capa. Son: ${CAPAS_MAPA.join(', ')}.`)
  return [...new Set((lista as string[]).map(x => ALIAS_CAPA[sinAcentos(x)]))]
}

/** Valida y normaliza lo que mandó Levy. Lanza con un texto que le dice cómo corregirlo. */
export function parseMapa(raw: unknown): OrdenMapa {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const accion = typeof o.accion === 'string' ? sinAcentos(o.accion) : ''
  if (!(ACCIONES_MAPA as readonly string[]).includes(accion)) throw new Error(`accion es obligatoria: ${[...ACCIONES_MAPA, ...ACCIONES_JUEGO].join(' | ')}.`)
  switch (accion as AccionMapa) {
    case 'leer': return { que: 'leer' }
    case 'volar': {
      const lugar = texto(o.lugar, 120, 'lugar')
      const lon = num(o.lon), lat = num(o.lat)
      if ((lon == null) !== (lat == null)) throw new Error('volar con coordenadas necesita lon y lat juntas.')
      if (lon != null && (lon < -180 || lon > 180)) throw new Error('lon va de -180 a 180.')
      if (lat != null && (lat < -90 || lat > 90)) throw new Error('lat va de -90 a 90.')
      if (!lugar && lon == null) throw new Error('volar necesita lugar (país, ciudad o rasgo por su nombre) o lon y lat.')
      const zoom = num(o.zoom)
      if (o.zoom != null && (zoom == null || zoom < 0 || zoom > 12)) throw new Error('zoom va de 0 (el planeta) a 12 (una ciudad).')
      const duracionMs = num(o.duracionMs)
      return { que: 'volar', ...(lugar ? { lugar } : {}), ...(lon != null ? { lon, lat } : {}), ...(zoom != null ? { zoom } : {}), ...(duracionMs != null && duracionMs >= 0 ? { duracionMs: Math.min(7500, Math.round(duracionMs)) } : {}) }
    }
    case 'anio': {
      const anio = anioDeTexto(o.anio ?? o.desde)
      if (anio == null || Math.abs(anio) > 10_000) throw new Error('anio necesita un año: 1950, -499 (= 500 a. C.), «117», «44 a. C.» o un intervalo «1547-1551» (vale su primer año); el año en curso = fronteras de hoy.')
      return { que: 'anio', anio }
    }
    case 'iluminar': {
      const limpiar = o.limpiar === true
      if (o.limpiar != null && typeof o.limpiar !== 'boolean') throw new Error('limpiar debe ser true o false.')
      let lugares: string[] = []
      if (o.lugares != null) {
        const crudos = typeof o.lugares === 'string' ? porComas(o.lugares) : o.lugares
        if (!Array.isArray(crudos) || crudos.some(x => typeof x !== 'string')) throw new Error('lugares debe ser una lista de países o un texto con comas (nombre en español o inglés, o ISO3).')
        lugares = (crudos as string[]).map(x => x.trim().slice(0, 80)).filter(Boolean).slice(0, 40)
      } else if (typeof o.lugar === 'string' && o.lugar.trim()) lugares = [o.lugar.trim().slice(0, 80)]
      if (!limpiar && !lugares.length && o.lugares == null) throw new Error('iluminar necesita lugares (países por nombre o ISO3) o limpiar:true.')
      const nota = texto(o.nota, 120, 'nota')
      return limpiar || !lugares.length ? { que: 'iluminar', lugares: [], limpiar: true } : { que: 'iluminar', lugares, ...(nota ? { nota } : {}) }
    }
    case 'capas': {
      const prender = capas(o.prender, 'prender'), apagar = capas(o.apagar, 'apagar')
      if (!prender?.length && !apagar?.length) throw new Error(`capas necesita prender o apagar (${CAPAS_MAPA.join(', ')}).`)
      const ambas = (prender ?? []).filter(c => apagar?.includes(c))
      if (ambas.length) throw new Error(`${ambas.join(', ')} no puede prenderse y apagarse a la vez.`)
      return { que: 'capas', ...(prender?.length ? { prender } : {}), ...(apagar?.length ? { apagar } : {}) }
    }
    case 'piel': {
      const piel = typeof o.piel === 'string' ? ALIAS_PIEL[sinAcentos(o.piel)] : undefined
      if (!piel) throw new Error(`piel debe ser ${PIELES_MAPA.join(', ')} (noche = la de siempre, satelite = foto real, papel = atlas grabado).`)
      return { que: 'piel', piel }
    }
    case 'modo': {
      const modo = typeof o.modo === 'string' ? sinAcentos(o.modo) : ''
      if (modo !== '2d' && modo !== '3d') throw new Error('modo debe ser 2d (mapa plano) o 3d (globo).')
      return { que: 'modo', modo }
    }
  }
}

/** ¿La acción es del juego (partidas y marcador)? */
export const esAccionJuego = (raw: unknown): boolean => {
  const a = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).accion : undefined
  return typeof a === 'string' && (ACCIONES_JUEGO as readonly string[]).includes(sinAcentos(a))
}

const entero = (v: unknown, campo: string, obligatorio: boolean): number | undefined => {
  const n = num(v)
  if (v == null || v === '') { if (obligatorio) throw new Error(`${campo} es obligatorio: un entero desde 1.`); return undefined }
  if (n == null || !Number.isInteger(n) || n < 1 || n > 999) throw new Error(`${campo} es un entero desde 1.`)
  return n
}

/** Valida una acción del juego. Lanza con un texto que dice cómo corregirla. `partida` se resuelve después contra el índice. */
export function parseJuego(raw: unknown): PedidoJuego {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const accion = typeof o.accion === 'string' ? sinAcentos(o.accion) : ''
  switch (accion as AccionJuego) {
    case 'listar_partidas': return { tipo: 'listar' }
    case 'marcador': return { tipo: 'marcador' }
    case 'reproducir': {
      const consulta = texto(o.partida ?? o.id, 160, 'partida')
      if (!consulta) throw new Error('reproducir necesita partida: su id, su número o «ultima» (mapa {accion:"listar_partidas"} las lista).')
      const turno = entero(o.turno, 'turno', false), paso = entero(o.paso, 'paso', false)
      return { tipo: 'orden', consulta, orden: { que: 'partida', id: consulta, ...(turno ? { turno } : {}), ...(paso ? { paso } : {}), reproducir: true } }
    }
    case 'saltar': {
      const turno = entero(o.turno, 'turno', true)!, paso = entero(o.paso, 'paso', false)
      return { tipo: 'orden', orden: { que: 'turno', turno, ...(paso ? { paso } : {}) } }
    }
    case 'pausar': return { tipo: 'orden', orden: { que: 'pausar' } }
    case 'seguir': return { tipo: 'orden', orden: { que: 'reproducir' } }
    case 'salir_partida': return { tipo: 'orden', orden: { que: 'salir_partida' } }
  }
  throw new Error(`accion del juego: ${ACCIONES_JUEGO.join(' | ')}.`)
}

/** Una línea para la bitácora y el título del comando: qué pidió Levy. */
export function resumenOrden(o: OrdenBus): string {
  switch (o.que) {
    case 'partida': return `reproducir la partida ${o.id}${o.turno ? ` desde el turno ${o.turno}${o.paso ? `, paso ${o.paso}` : ''}` : ''}`
    case 'turno': return `saltar al turno ${o.turno}${o.paso ? `, paso ${o.paso}` : ''}`
    case 'reproducir': return 'seguir la partida'
    case 'pausar': return 'pausar la partida'
    case 'salir_partida': return 'salir de la partida'
    case 'volar': return `volar a ${o.lugar ?? `${o.lat}, ${o.lon}`}${o.zoom != null ? ` (zoom ${o.zoom})` : ''}`
    case 'anio': return `año ${o.anio <= 0 ? `${1 - o.anio} a. C.` : o.anio}`
    case 'iluminar': return o.limpiar ? 'apagar la luz' : `iluminar ${o.lugares.join(', ')}`
    case 'capas': return [o.prender?.length ? `prender ${o.prender.join(', ')}` : '', o.apagar?.length ? `apagar ${o.apagar.join(', ')}` : ''].filter(Boolean).join(' y ')
    case 'modo': return `modo ${o.modo}`
    case 'piel': return `piel ${o.piel}`
    case 'leer': return 'leer'
  }
}
