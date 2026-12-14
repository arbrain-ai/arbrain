/**
 * El panel del cerebro (30 nov 2026): el modelo puro. El dueño rechazó dos versiones ese día (nueve cajas «muy cuadradas»
 * y un cerebro «con tanto movimiento» que de lejos no decía nada) y pidió el punto medio: «visualizar todo el negocio desde
 * afuera… simétrico, creativo, bien segmentado». Su composición (08:43): «conservamos lo del foco, el norte, números, etc.
 * como esto (el cerebro vivo), pero a las afueras tenemos los múltiples campos de cada parte». En anillos:
 *
 *   centro      El foco, con el embudo de punta a punta debajo y su cuello (lo único que late de lejos).
 *   anillo 1    las siete piezas: Mi para qué, Mis principios, Mi tiempo, Arquitectura de Marketing, Números, Cuerpo, Dinero.
 *   anillo 2    lo de cada pieza desplegado y legible desde afuera (los perfiles, la oferta y su escalera, los principios…).
 *   afuera      el árbol del conocimiento: la realidad abajo, el tronco de la filosofía y cinco ramas que abrazan todo.
 *
 * Aquí vive lo que no depende de React: la lectura tolerante de los datos del dueño (que NO viven en el código), la
 * geometría de los anillos y del árbol, el nivel de detalle según el zoom, la cascada de objetivos, el siguiente bloque
 * del calendario y los once campos de la oferta. Probado en tests/panel-cerebro/modelo.test.ts.
 */

// ── Lectura tolerante ──

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const txt = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x.trim() : null)
const lista = (x: unknown): unknown[] => (Array.isArray(x) ? x : [])
const textos = (x: unknown): string[] => lista(x).map(txt).filter((s): s is string => !!s)

export const ESQUEMA_PANEL = 'arbrain.panel-cerebro/v1'
export const RUTA_PANEL = '.claude/memory/project/mi-negocio/panel-cerebro.json'
export const RUTA_OFERTA = '.claude/memory/project/mi-negocio/02-oferta.md'
export const URL_PANEL = '/api/negocio/panel-cerebro'

/** Estado de una afirmación: lo firmado en oro, lo dicho a media luz, lo abierto punteado, la propuesta de Levy tenue. */
export type Estado = 'firmado' | 'dicho' | 'revision' | 'opera' | 'abierto' | 'propuesta' | 'adoptado' | 'idea'
const ESTADOS: readonly Estado[] = ['firmado', 'dicho', 'revision', 'opera', 'abierto', 'propuesta', 'adoptado', 'idea']
const estadoDe = (x: unknown): Estado => ((ESTADOS as readonly unknown[]).includes(x) ? x as Estado : 'propuesta')

/** Paneles propios de este lienzo que un botón puede abrir encima (la capa honda). */
export type Hondo = 'principios' | 'terminos' | 'nicho' | 'oferta' | 'foco' | 'calendario' | 'pulso' | 'salud' | 'finanzas' | 'nova'
const HONDOS: readonly Hondo[] = ['principios', 'terminos', 'nicho', 'oferta', 'foco', 'calendario', 'pulso', 'salud', 'finanzas', 'nova']
/** Secciones de la app a las que un botón puede llevar (las de `Vista` que tienen sentido desde aquí). */
const VISTAS = ['bi', 'estrategia', 'contenido', 'calendario', 'objetivos', 'finanzas', 'salud', 'cohorte', 'reporte', 'equipo', 'lienzo'] as const
export type VistaDestino = (typeof VISTAS)[number]

/**
 * Un botón y a dónde lleva: un sitio (`url`, solo https), una sección de Arbrain (`vista`), El pulso en una sección
 * (`negocio`), un archivo del cerebro (`doc`), un panel de este lienzo (`hondo`) o el Taller (`casa`). `privado`: se
 * esconde en Modo en vivo (dinero, cobros).
 */
export type Destino = { texto: string; privado?: boolean } & (
  | { tipo: 'url'; url: string }
  | { tipo: 'vista'; vista: VistaDestino }
  | { tipo: 'negocio'; seccion: 'avatar' | 'canal-levy' | 'embudo' }
  | { tipo: 'doc'; ruta: string }
  | { tipo: 'hondo'; hondo: Hondo }
  | { tipo: 'casa'; casa: 'taller' })

export function leerDestino(x: unknown): Destino | null {
  if (!obj(x)) return null
  const texto = txt(x.texto)
  if (!texto) return null
  const privado = x.privado === true ? { privado: true } : {}
  const url = txt(x.url)
  if (url) return /^https:\/\//.test(url) ? { texto, tipo: 'url', url, ...privado } : null
  const vista = txt(x.vista)
  if (vista) return (VISTAS as readonly string[]).includes(vista) ? { texto, tipo: 'vista', vista: vista as VistaDestino, ...privado } : null
  const negocio = txt(x.negocio)
  if (negocio) return negocio === 'avatar' || negocio === 'canal-levy' || negocio === 'embudo' ? { texto, tipo: 'negocio', seccion: negocio, ...privado } : null
  const doc = txt(x.doc)
  if (doc) return !doc.includes('..') && !doc.startsWith('/') ? { texto, tipo: 'doc', ruta: doc, ...privado } : null
  const hondo = txt(x.hondo)
  if (hondo) return (HONDOS as readonly string[]).includes(hondo) ? { texto, tipo: 'hondo', hondo: hondo as Hondo, ...privado } : null
  const casa = txt(x.casa)
  if (casa === 'taller') return { texto, tipo: 'casa', casa, ...privado }
  // La pestaña Tareas se retiró el 3 dic 2026: un lienzo viejo que la pida abre el Calendario (el Día vive ahí).
  if (casa === 'tareas') return { texto, tipo: 'vista', vista: 'calendario', ...privado }
  return null
}
const destinos = (x: unknown) => lista(x).map(leerDestino).filter((d): d is Destino => !!d)
/** Lo que se ve: en Modo en vivo, sin los privados. */
export const visibles = (ds: readonly Destino[], enVivo: boolean) => ds.filter(d => !(enVivo && d.privado))

export interface Afirmacion { texto: string; estado: Estado; fecha: string | null }
const afirmacion = (x: unknown): Afirmacion | null => {
  if (!obj(x)) return null
  const texto = txt(x.texto)
  return texto ? { texto, estado: estadoDe(x.estado), fecha: txt(x.fecha) } : null
}

export interface Principio { titulo: string; linea: string | null; de: string; estado: Estado; ecuacion: { arriba: string[]; abajo: string[] } | null }
export interface Escalon { nombre: string; que: string; precio: string; estado: Estado; ancho: boolean }
export interface CapaReloj { sigla: string; nombre: string; formato: string; nota: string | null; cuello: boolean }
export interface Temporada { cuando: string; carril: string; texto: string; estado: Estado; fecha: string | null }
export type ClaveEstacion = 'adquisicion' | 'nutricion' | 'conversion' | 'bienvenida' | 'entrega' | 'expansion'
export const CLAVES_ESTACION: readonly ClaveEstacion[] = ['adquisicion', 'nutricion', 'conversion', 'bienvenida', 'entrega', 'expansion']
/** Qué número lleva cada estación: de qué fuente viva sale (nunca escrito a mano). */
export type NumeroEstacion = 'vistas' | 'suscriptores' | 'venta' | 'cerebros' | 'etapas' | 'mrr'
const NUMEROS: readonly NumeroEstacion[] = ['vistas', 'suscriptores', 'venta', 'cerebros', 'etapas', 'mrr']

export interface Panel {
  actualizado: string | null
  paraQue: {
    nombre: string
    juego: (Afirmacion & { rotulo: string }) | null
    meta: { rotulo: string; cifra: string; cuando: string; nota: string | null; cita: string | null; estado: Estado; fecha: string | null; objetivoUsd: number | null } | null
    ondas: { rotulo: string; cita: string | null; capas: { nombre: string; glosa: string }[]; tierra: string | null }
    temporada: Temporada[]
    destinos: Destino[]
  }
  principios: {
    nombre: string; bajada: string | null
    aLaVista: Principio[]
    algoritmo: { rotulo: string; de: string; pasos: string[]; estado: Estado } | null
    todos: { grupo: string; lineas: string[] }[]
    cita: { texto: string; de: string } | null
    destinos: Destino[]
  }
  calendario: { nombre: string; bajada: string | null; marcaGrabar: string; destinos: Destino[] }
  marketing: {
    nombre: string; bajada: string | null
    nicho: { titulo: string; cita: string | null; perfiles: string[]; perfilesCortos: string[]; une: Afirmacion | null; no: string[]; destinos: Destino[] }
    oferta: {
      producto: string; productoNota: string | null; pregunta: string | null; preguntaEstado: Estado
      promesa: Afirmacion | null
      afuera: { rotulo: string; bajada: string | null; lineas: string[] } | null
      adentro: { rotulo: string; bajada: string | null; lineas: string[] } | null
      escalera: Escalon[]; destinos: Destino[]
    }
    atencion: { show: Afirmacion | null; reloj: CapaReloj[]; relojEstado: Estado; relojNota: string | null; destinos: Destino[] }
    destinos: Destino[]
  }
  numeros: { nombre: string; bajada: string | null; destinos: Destino[] }
  cuerpo: { nombre: string; bajada: string | null; marcaGym: string; destinos: Destino[] }
  dinero: { nombre: string; bajada: string | null; destinos: Destino[] }
  foco: { destinos: Destino[] }
  embudo: { titulo: string; lazo: string | null; estaciones: Record<ClaveEstacion, { nombre: string; numero: NumeroEstacion | null; destinos: Destino[] }> }
}

const nombreDe = (x: Record<string, unknown>, porOmision: string) => txt(x.nombre) ?? porOmision
const lado = (x: unknown) => (obj(x) ? x : {})

/** Lee `panel-cerebro.json` con tolerancia: lo que falta queda vacío (nunca se inventa) y se avisa en `errores`. */
export function leerPanel(x: unknown): { panel: Panel | null; errores: string[] } {
  if (!obj(x) || !obj(x.piezas)) return { panel: null, errores: ['panel-cerebro.json no trae «piezas».'] }
  const errores: string[] = []
  if (x.esquema !== ESQUEMA_PANEL) errores.push(`«esquema» debería ser «${ESQUEMA_PANEL}».`)
  const p = x.piezas
  const pq = lado(p.para_que), pr = lado(p.principios), ca = lado(p.calendario), mk = lado(p.marketing)
  const ni = lado(mk.nicho), of = lado(mk.oferta), at = lado(mk.atencion), nu = lado(p.numeros), cu = lado(p.cuerpo), di = lado(p.dinero)
  const juego = lado(pq.juego), meta = lado(pq.meta), ondas = lado(pq.ondas), alg = lado(pr.algoritmo), cita = lado(pr.cita)
  const bloque = (b: unknown) => { const o = lado(b); const r = txt(o.rotulo); return r ? { rotulo: r, bajada: txt(o.bajada), lineas: textos(o.lineas) } : null }
  const emb = lado(x.embudo), est = lado(emb.estaciones)
  const estaciones = Object.fromEntries(CLAVES_ESTACION.map(k => {
    const e = lado(est[k]); const n = txt(e.numero)
    return [k, { nombre: txt(e.nombre) ?? k, numero: n && (NUMEROS as readonly string[]).includes(n) ? n as NumeroEstacion : null, destinos: destinos(e.destinos) }]
  })) as Panel['embudo']['estaciones']
  const panel: Panel = {
    actualizado: txt(x.actualizado),
    paraQue: {
      nombre: nombreDe(pq, 'Mi para qué'),
      juego: txt(juego.texto) ? { rotulo: txt(juego.rotulo) ?? 'Mi juego infinito', ...afirmacion(juego)! } : null,
      meta: txt(meta.cifra) ? {
        rotulo: txt(meta.rotulo) ?? 'Mi meta finita', cifra: txt(meta.cifra)!, cuando: txt(meta.cuando) ?? '', nota: txt(meta.nota), cita: txt(meta.cita),
        estado: estadoDe(meta.estado), fecha: txt(meta.fecha), objetivoUsd: typeof meta.objetivo_usd === 'number' && meta.objetivo_usd > 0 ? meta.objetivo_usd : null,
      } : null,
      ondas: {
        rotulo: txt(ondas.rotulo) ?? 'Las ondas de mi porqué', cita: txt(ondas.cita),
        capas: lista(ondas.capas).filter(obj).map(c => ({ nombre: txt(c.nombre) ?? '', glosa: txt(c.glosa) ?? '' })).filter(c => c.nombre).slice(0, 6),
        tierra: txt(ondas.tierra),
      },
      temporada: lista(pq.temporada).filter(obj).map(t => ({ cuando: txt(t.cuando) ?? '', carril: txt(t.carril) ?? '', texto: txt(t.texto) ?? '', estado: estadoDe(t.estado), fecha: txt(t.fecha) })).filter(t => t.texto),
      destinos: destinos(pq.destinos),
    },
    principios: {
      nombre: nombreDe(pr, 'Mis principios'), bajada: txt(pr.bajada),
      aLaVista: lista(pr.a_la_vista).filter(obj).map(q => {
        const e = lado(q.ecuacion)
        return { titulo: txt(q.titulo) ?? '', linea: txt(q.linea), de: txt(q.de) ?? '', estado: estadoDe(q.estado), ecuacion: obj(q.ecuacion) ? { arriba: textos(e.arriba), abajo: textos(e.abajo) } : null }
      }).filter(q => q.titulo).slice(0, 7),
      algoritmo: textos(alg.pasos).length ? { rotulo: txt(alg.rotulo) ?? 'El algoritmo', de: txt(alg.de) ?? '', pasos: textos(alg.pasos), estado: estadoDe(alg.estado) } : null,
      todos: lista(pr.todos).filter(obj).map(g => ({ grupo: txt(g.grupo) ?? '', lineas: textos(g.lineas) })).filter(g => g.grupo && g.lineas.length),
      cita: txt(cita.texto) ? { texto: txt(cita.texto)!, de: txt(cita.de) ?? '' } : null,
      destinos: destinos(pr.destinos),
    },
    calendario: { nombre: nombreDe(ca, 'Mi tiempo'), bajada: txt(ca.bajada), marcaGrabar: txt(ca.marca_grabar) ?? 'grabar', destinos: destinos(ca.destinos) },
    marketing: {
      nombre: nombreDe(mk, 'Arquitectura de Marketing'), bajada: txt(mk.bajada),
      nicho: { titulo: txt(ni.titulo) ?? 'Nicho', cita: txt(ni.cita), perfiles: textos(ni.perfiles).slice(0, 7), perfilesCortos: textos(ni.perfiles_cortos).slice(0, 7), une: afirmacion(ni.une), no: textos(ni.no), destinos: destinos(ni.destinos) },
      oferta: {
        producto: txt(of.producto) ?? 'Oferta', productoNota: txt(of.producto_nota), pregunta: txt(of.pregunta), preguntaEstado: estadoDe(of.pregunta_estado),
        promesa: afirmacion(of.promesa), afuera: bloque(of.afuera), adentro: bloque(of.adentro),
        escalera: lista(of.escalera).filter(obj).map(e => ({ nombre: txt(e.nombre) ?? '', que: txt(e.que) ?? '', precio: txt(e.precio) ?? '', estado: estadoDe(e.estado), ancho: e.ancho === true })).filter(e => e.nombre).slice(0, 6),
        destinos: destinos(of.destinos),
      },
      atencion: {
        show: afirmacion(at.show),
        reloj: lista(at.reloj).filter(obj).map(r => ({ sigla: txt(r.sigla) ?? '', nombre: txt(r.nombre) ?? '', formato: txt(r.formato) ?? '', nota: txt(r.nota), cuello: r.cuello === true })).filter(r => r.nombre).slice(0, 5),
        relojEstado: estadoDe(at.reloj_estado), relojNota: txt(at.reloj_nota), destinos: destinos(at.destinos),
      },
      destinos: destinos(mk.destinos),
    },
    numeros: { nombre: nombreDe(nu, 'Números'), bajada: txt(nu.bajada), destinos: destinos(nu.destinos) },
    cuerpo: { nombre: nombreDe(cu, 'Cuerpo'), bajada: txt(cu.bajada), marcaGym: txt(cu.marca_gym) ?? 'gym', destinos: destinos(cu.destinos) },
    dinero: { nombre: nombreDe(di, 'Dinero'), bajada: txt(di.bajada), destinos: destinos(di.destinos) },
    foco: { destinos: destinos(lado(x.foco).destinos) },
    embudo: { titulo: txt(emb.titulo) ?? 'El vehículo', lazo: txt(emb.lazo), estaciones },
  }
  if (!panel.paraQue.juego) errores.push('Falta «Mi juego infinito».')
  if (!panel.marketing.nicho.perfiles.length) errores.push('Faltan los perfiles del nicho.')
  return { panel, errores }
}

// ── El árbol del conocimiento ──

export type EstadoFruto = 'estudia' | 'en-levy' | 'podado' | 'mapa'
export interface Rama { n: number; disciplina: string; pregunta: string; familia: string; ciencias: string[]; estantes: string[] }
export interface Arbol { suelo: string; tronco: string; troncoGlosa: string | null; ramas: Rama[] }
/** Lo que el árbol necesita de cada campo de `campos-del-conocimiento.json` (el mismo archivo de las neuronas). */
export interface CampoArbol { id: string; nombre: string; rama: number | null; estado: 'estudia' | 'en-levy' | 'podado'; nota: string; firma: 'dicho' | 'lectura' }
export interface Fruto { id: string; nombre: string; estado: EstadoFruto; nota: string; firma: 'dicho' | 'lectura' | null; rama: number }

/** Lee la parte `arbol` de `campos-del-conocimiento.json`: el suelo, el tronco y las cinco ramas con sus ciencias y estantes. */
export function leerArbol(x: unknown): Arbol | null {
  const a = obj(x) && obj(x.arbol) ? x.arbol : null
  if (!a) return null
  const ramas = lista(a.ramas).filter(obj).map(r => ({
    n: typeof r.n === 'number' ? r.n : 0, disciplina: txt(r.disciplina) ?? '', pregunta: txt(r.pregunta) ?? '', familia: txt(r.familia) ?? '',
    ciencias: textos(r.ciencias), estantes: textos(r.estantes).filter(e => /^[\w.-]+$/.test(e)),
  })).filter(r => r.n >= 1 && r.n <= 5 && r.pregunta).sort((p, q) => p.n - q.n)
  return ramas.length ? { suelo: txt(a.suelo) ?? 'La realidad', tronco: txt(a.tronco) ?? 'Filosofía', troncoGlosa: txt(a.tronco_glosa), ramas } : null
}

const llano = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
const ORDEN_FRUTO: Record<EstadoFruto, number> = { estudia: 0, 'en-levy': 1, mapa: 2, podado: 3 }

/**
 * Los frutos de una rama: sus campos (con su estado) y las ciencias de la clase que no son campo del dueño (tenues, «mapa»).
 * Una ciencia se omite si un campo ya la nombra o la afina («Psicología» ya vive en «Psicología del consumidor»). El campo
 * que se llama como el tronco (la filosofía) no es fruto: enciende el tronco. Orden: lo que estudia, lo que guarda Levy, el
 * mapa y lo podado.
 */
export function frutosDeRama(r: Rama, campos: readonly CampoArbol[], tronco = 'Filosofía'): Fruto[] {
  const propios = campos.filter(c => c.rama === r.n && llano(c.nombre) !== llano(tronco))
  const nombres = propios.map(c => llano(c.nombre))
  const mapa = r.ciencias.filter(c => { const l = llano(c); return !nombres.some(n => n === l || n.startsWith(`${l} `) || l.startsWith(`${n} `)) })
  const frutos: Fruto[] = [
    ...propios.map(c => ({ id: c.id, nombre: c.nombre, estado: c.estado as EstadoFruto, nota: c.nota, firma: c.firma, rama: r.n })),
    ...mapa.map(c => ({ id: `mapa-${r.n}-${llano(c).replace(/\W+/g, '-')}`, nombre: c, estado: 'mapa' as const, nota: '', firma: null, rama: r.n })),
  ]
  return frutos.map((f, i) => ({ f, i })).sort((a, b) => ORDEN_FRUTO[a.f.estado] - ORDEN_FRUTO[b.f.estado] || a.i - b.i).map(x => x.f)
}

/** El estado del tronco: el del campo que se llama como él, si existe. */
export const estadoTronco = (campos: readonly CampoArbol[], tronco = 'Filosofía'): CampoArbol['estado'] | null =>
  campos.find(c => llano(c.nombre) === llano(tronco))?.estado ?? null

// ── La geometría (unidades del lienzo; el foco está cerca de 0,0) ──

export interface Punto { x: number; y: number }
export interface Caja { x: number; y: number; w: number; h: number }
/** El mundo entero (16:9 holgado): de lejos se encuadra completo. */
export const MUNDO = { w: 3000, h: 2000 }
export const caja = (c: Caja) => ({ x0: c.x - c.w / 2, y0: c.y - c.h / 2, x1: c.x + c.w / 2, y1: c.y + c.h / 2 })

export type IdPieza = 'para_que' | 'principios' | 'calendario' | 'marketing' | 'numeros' | 'cuerpo' | 'dinero'
export type Tono = 'oro' | 'morado' | 'oro-hondo'
export interface DefPieza extends Punto { id: IdPieza; tono: Tono; lado: 'centro' | 'izq' | 'der'; privado?: boolean }

/**
 * El anillo 1: siete piezas en un heptágono simétrico (vértice arriba), estirado a lo ancho para la pantalla. Arriba, el
 * para qué; a la izquierda lo que él hace con su cabeza y su cuerpo (principios, marketing, cuerpo); a la derecha lo que la
 * máquina le lleva (su tiempo, los números, el dinero). Abajo al centro queda el hueco por donde sube el tronco.
 */
export const PIEZAS: readonly DefPieza[] = [
  { id: 'para_que', x: 0, y: -500, tono: 'oro', lado: 'centro' },
  { id: 'principios', x: -545, y: -300, tono: 'morado', lado: 'izq' },
  { id: 'calendario', x: 545, y: -300, tono: 'morado', lado: 'der' },
  { id: 'marketing', x: -594, y: 135, tono: 'morado', lado: 'izq' },
  { id: 'numeros', x: 594, y: 135, tono: 'oro', lado: 'der' },
  { id: 'cuerpo', x: -420, y: 565, tono: 'morado', lado: 'izq' },
  { id: 'dinero', x: 420, y: 565, tono: 'oro-hondo', lado: 'der', privado: true },
]
export const PIEZA = Object.fromEntries(PIEZAS.map(p => [p.id, p])) as Record<IdPieza, DefPieza>
export const R_ORBE = 58

/** El centro: el foco (un anillo), su siguiente bloque, el embudo en sonrisa y el titular de lo que duele. */
export const FOCO = { x: 0, y: -150, r: 150 }
export const EMBUDO = { x0: -470, x1: 470, y: 142, comba: 66 }
export const TITULAR: Caja = { x: 0, y: 388, w: 800, h: 196 }

/** El anillo 2: lo de cada pieza, hacia afuera de su orbe. */
export const BLOQUE = {
  juego: { x: -640, y: -690, w: 520, h: 310 },
  meta: { x: 640, y: -690, w: 520, h: 310 },
  principios: { x: -895, y: -288, w: 550, h: 464 },
  calendario: { x: 895, y: -288, w: 550, h: 464 },
  marketing: { x: -915, y: 292, w: 510, h: 684 },
  numeros: { x: 915, y: 292, w: 510, h: 684 },
  cuerpo: { x: -735, y: 715, w: 470, h: 150 },
  dinero: { x: 735, y: 715, w: 470, h: 150 },
} satisfies Record<string, Caja>
export type IdBloque = keyof typeof BLOQUE

/** Lo que encuadra la cámara al abrir una pieza: su orbe y su anillo 2. */
export function encuadreDe(id: IdPieza): Caja {
  const partes: Caja[] = [{ x: PIEZA[id].x, y: PIEZA[id].y, w: R_ORBE * 2 + 120, h: R_ORBE * 2 + 120 }]
  if (id === 'para_que') partes.push(BLOQUE.juego, BLOQUE.meta, { x: FOCO.x, y: FOCO.y, w: FOCO.r * 2, h: FOCO.r * 2 })
  else partes.push(BLOQUE[id])
  const cs = partes.map(caja)
  const x0 = Math.min(...cs.map(c => c.x0)), y0 = Math.min(...cs.map(c => c.y0)), x1 = Math.max(...cs.map(c => c.x1)), y1 = Math.max(...cs.map(c => c.y1))
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 }
}

/** El zoom que encuadra una caja en una pantalla (con aire). */
export const zoomPara = (c: Pick<Caja, 'w' | 'h'>, ancho: number, alto: number, aire = 0.9) => Math.min(ancho / c.w, alto / c.h) * aire

/**
 * El embudo en sonrisa: seis estaciones de izquierda a derecha sobre una curva que baja al centro (la gente cae de
 * marketing hacia la compra y sube hacia lo recurrente). Devuelve el trazo y dónde va cada estación.
 */
export function sonrisa(n = 6): { d: string; estaciones: Punto[] } {
  const { x0, x1, y, comba } = EMBUDO
  const c = { x: (x0 + x1) / 2, y: y + comba * 2 }
  const en = (t: number) => ({ x: (1 - t) ** 2 * x0 + 2 * (1 - t) * t * c.x + t * t * x1, y: (1 - t) ** 2 * y + 2 * (1 - t) * t * c.y + t * t * y })
  const estaciones = Array.from({ length: n }, (_, i) => en((i + 0.5) / n))
  return { d: `M ${x0} ${y} Q ${c.x} ${c.y} ${x1} ${y}`, estaciones }
}

/** El sol y sus ondas: arcos concéntricos sobre la tierra, uno por capa (yo, mi negocio, mi gente…). */
export const SOL = { r0: 100, paso: 40, abre: 78 }
export function arcoOnda(i: number, centro: Punto = PIEZA.para_que): { d: string; r: number; cima: Punto } {
  const r = SOL.r0 + i * SOL.paso, a = (SOL.abre * Math.PI) / 180
  const izq = { x: centro.x - Math.sin(a) * r, y: centro.y - Math.cos(a) * r }, der = { x: centro.x + Math.sin(a) * r, y: centro.y - Math.cos(a) * r }
  return { d: `M ${izq.x.toFixed(1)} ${izq.y.toFixed(1)} A ${r} ${r} 0 0 1 ${der.x.toFixed(1)} ${der.y.toFixed(1)}`, r, cima: { x: centro.x, y: centro.y - r } }
}

// ── El árbol en el lienzo ──

export const ARBOL = { suelo: 830, horquilla: 640, borde: 1470 }

/** Dónde vive cada rama: las dos de abajo en las esquinas inferiores, las dos de en medio en las superiores, la 3 arriba. */
export interface LugarRama { n: number; espina: Punto; titulo: Punto; ancla: 'start' | 'end' | 'middle'; dir: 'col' | 'fila'; paso: number }
export const LUGAR_RAMA: Record<number, LugarRama> = {
  1: { n: 1, espina: { x: -ARBOL.borde, y: 680 }, titulo: { x: -ARBOL.borde, y: 604 }, ancla: 'start', dir: 'col', paso: 40 },
  2: { n: 2, espina: { x: -ARBOL.borde, y: -884 }, titulo: { x: -ARBOL.borde, y: -958 }, ancla: 'start', dir: 'col', paso: 40 },
  3: { n: 3, espina: { x: 0, y: -906 }, titulo: { x: 0, y: -952 }, ancla: 'middle', dir: 'fila', paso: 37 },
  4: { n: 4, espina: { x: ARBOL.borde, y: -884 }, titulo: { x: ARBOL.borde, y: -958 }, ancla: 'end', dir: 'col', paso: 40 },
  5: { n: 5, espina: { x: ARBOL.borde, y: 680 }, titulo: { x: ARBOL.borde, y: 604 }, ancla: 'end', dir: 'col', paso: 40 },
}

/** La caja que ocupa una rama (su título y sus frutos): para saber si está a la vista y si vive. */
export function cajaRama(n: number, frutos: number): Caja {
  const l = LUGAR_RAMA[n]
  if (!l) return { x: 0, y: 0, w: 0, h: 0 }
  if (l.dir === 'fila') return { x: 0, y: l.espina.y - 10, w: 1300, h: 130 }
  const y0 = l.titulo.y - 30, y1 = l.espina.y + Math.max(0, frutos - 1) * l.paso + 20
  const x0 = l.ancla === 'start' ? l.espina.x - 20 : l.espina.x - 300
  return { x: x0 + 160, y: (y0 + y1) / 2, w: 320, h: y1 - y0 }
}

/** Ancho aproximado de un rótulo (Inter seminegrita): para acomodar la fila de la rama 3 sin encimarse. */
export const anchoTexto = (s: string, tam: number) => s.length * tam * 0.53

export interface FrutoEnLienzo extends Punto { f: Fruto; tam: number }
/**
 * Dónde cuelga cada fruto. En las esquinas, una columna junto a la espina (como la lámina 12 de la clase); arriba, la rama 3
 * en dos filas centradas: lo que estudia y lo que guarda Levy en la primera, el mapa y lo podado en la segunda.
 */
export function acomodarFrutos(n: number, frutos: readonly Fruto[]): FrutoEnLienzo[] {
  const l = LUGAR_RAMA[n]
  if (!l) return []
  const tamDe = (f: Fruto) => (f.estado === 'estudia' ? 28 : f.estado === 'en-levy' ? 23 : 19)
  if (l.dir === 'col') return frutos.map((f, i) => ({ f, tam: tamDe(f), x: l.espina.x, y: l.espina.y + i * l.paso }))
  const filas = [frutos.filter(f => f.estado === 'estudia' || f.estado === 'en-levy'), frutos.filter(f => f.estado === 'mapa' || f.estado === 'podado')]
  const out: FrutoEnLienzo[] = []
  filas.forEach((fila, k) => {
    const anchos = fila.map(f => anchoTexto(f.nombre, tamDe(f)) + 44)
    const total = anchos.reduce((a, b) => a + b, 0)
    let x = l.espina.x - total / 2
    fila.forEach((f, i) => { out.push({ f, tam: tamDe(f), x: x + 9, y: l.espina.y + k * l.paso }); x += anchos[i] })
  })
  return out
}

/** El trazo de una rama: de la horquilla (sobre el tronco) hasta su espina, abrazando el sistema por fuera. */
export function trazoRama(n: number): string {
  const h = { x: 0, y: ARBOL.horquilla }, l = LUGAR_RAMA[n]
  if (!l) return ''
  const e = l.espina, s = n <= 2 ? -1 : 1
  if (n === 3) return `M ${h.x} ${h.y} L 0 ${e.y + 62}`
  if (n === 1 || n === 5) return `M ${h.x} ${h.y} C ${s * 440} ${h.y + 40}, ${s * 1100} ${e.y - 110}, ${e.x} ${e.y - 22}`
  return `M ${h.x} ${h.y} C ${s * 640} ${h.y - 10}, ${s * 1460} ${h.y - 420}, ${e.x} ${e.y - 22}`
}

// ── El zoom semántico ──

export type Nivel = 'lejos' | 'medio' | 'cerca'
/** Según cuánto se acercó respecto del encuadre completo: de lejos la foto quieta; al acercarse, el detalle y la vida. */
export function nivelZoom(z: number, zEncuadre: number): Nivel {
  if (!Number.isFinite(z) || !Number.isFinite(zEncuadre) || zEncuadre <= 0) return 'lejos'
  const k = z / zEncuadre
  return k < 1.3 ? 'lejos' : k < 2.2 ? 'medio' : 'cerca'
}

/** ¿Una caja del mundo se ve en la pantalla? (transform de React Flow: [tx, ty, zoom]). */
export function enVista(c: Caja, t: readonly [number, number, number], ancho: number, alto: number, margen = 0): boolean {
  const [tx, ty, z] = t
  const { x0, y0, x1, y1 } = caja(c)
  const sx0 = x0 * z + tx, sx1 = x1 * z + tx, sy0 = y0 * z + ty, sy1 = y1 * z + ty
  return sx1 > -margen && sx0 < ancho + margen && sy1 > -margen && sy0 < alto + margen
}

// ── El tiempo: la cascada de objetivos y el siguiente bloque ──

export interface MetaPlan { scope: 'day' | 'week' | 'month'; start: string; end: string; title: string; status: string }
/** La cascada mes → semana → hoy: el objetivo vigente de cada horizonte (acordado primero; si no hay, el borrador). */
export function cascada(metas: readonly MetaPlan[], hoy: string): Record<'month' | 'week' | 'day', MetaPlan | null> {
  const de = (s: MetaPlan['scope']) => {
    const vig = metas.filter(m => m.scope === s && m.start <= hoy && m.end > hoy && m.status !== 'completed')
    return vig.find(m => m.status === 'agreed') ?? vig[0] ?? null
  }
  return { month: de('month'), week: de('week'), day: de('day') }
}

export interface Bloque { title: string; start: string; end: string; allDay?: boolean }
/** El siguiente bloque cuyo título trae la marca («grabar», «gym»), desde ahora; sin acentos ni mayúsculas. */
export function siguienteCon<T extends Bloque>(eventos: readonly T[], marca: string, ahora: number): T | null {
  const m = llano(marca)
  return [...eventos].filter(e => !e.allDay && llano(e.title).includes(m) && Date.parse(e.end) > ahora)
    .sort((a, b) => a.start.localeCompare(b.start))[0] ?? null
}

/** Quita emojis y espacios dobles del título de un bloque (el calendario trae 🎬, 👥…). */
export const tituloLimpio = (t: string) => t.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '').replace(/\s+/g, ' ').trim()

// ── La oferta: los once campos de 02-oferta.md ──

export interface CampoOferta { n: number; titulo: string; estado: string | null; cuerpo: string }
/**
 * Lee los campos de la oferta (`## N · Título · ESTADO`): su número, título, estado (lo que va después del segundo «·») y su
 * cuerpo en markdown tal cual. La escalera (tabla de arriba) y el registro no son campos.
 */
export function leerOferta(md: string): { titulo: string | null; campos: CampoOferta[] } {
  const titulo = /^#\s+(.+)$/m.exec(md)?.[1]?.trim() ?? null
  const campos: CampoOferta[] = []
  let actual: CampoOferta | null = null
  for (const linea of md.split(/\r?\n/)) {
    const h = /^##\s+(\d+)\s*·\s*(.+)$/.exec(linea)
    if (h) {
      if (actual) campos.push(actual)
      const partes = h[2].split('·').map(s => s.trim())
      actual = { n: Number(h[1]), titulo: partes[0], estado: partes.slice(1).join(' · ') || null, cuerpo: '' }
      continue
    }
    if (/^##\s/.test(linea)) { if (actual) campos.push(actual); actual = null; continue }
    if (actual) actual.cuerpo += `${linea}\n`
  }
  if (actual) campos.push(actual)
  return { titulo, campos: campos.map(c => ({ ...c, cuerpo: c.cuerpo.trim() })) }
}

// ── Modo en vivo ──

/** El avance hacia la meta (0..1) a partir de la cifra recurrente en texto; null si no se puede leer. */
export function avanceMeta(mrrTexto: string | null | undefined, objetivoUsd: number | null): number | null {
  if (!mrrTexto || !objetivoUsd) return null
  const n = Number(mrrTexto.replace(/[^\d.]/g, ''))
  return Number.isFinite(n) && n >= 0 ? Math.min(1, n / objetivoUsd) : null
}

// ── La respuesta de /api/negocio/panel-cerebro ──

export type RespuestaPanel =
  | { activo: false }
  | {
    activo: true
    panel: Panel | null
    /** Cuándo se tocó `panel-cerebro.json` (ISO). */
    panelEn: string | null
    arbol: Arbol | null
    campos: CampoArbol[]
    oferta: ReturnType<typeof leerOferta> | null
    ofertaEn: string | null
    errores: string[]
  }
