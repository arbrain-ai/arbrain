/**
 * Entrega fiable de páginas (17 dic 2026, frente «Manos · voz y entrega fiable»; informe /tmp/manos-astra.prMk/informe.md).
 * El caso: «abre tres juegos en el monitor izquierdo». Cada bloque es un defecto que el informe reprodujo:
 *   §4.3 `web_verificar` sin criterio respondía «cumple» (falso positivo);
 *   §4.2/§4.7 «no me lo muestres» encendía el permiso de foco por un patrón suelto;
 *   §4.5 la llave de la sesión eran las 4 primeras palabras: dos encargos compartían ventana y grupo;
 *   §4.4 la limpieza cerraba TODAS las propias de la extensión (también de otro encargo) y lo entregado desaparecía;
 *   §4.6 el monitor: elección por disposición, sin permisos nuevos, y comprobación después de limpiar;
 * y el acuse temprano y la parada al instante para la voz (encargar).
 * Nada toca Chrome ni la pantalla: la extensión es un doble en memoria con la misma semántica de propias/entregadas.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

vi.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: () => { throw new Error('esta prueba no llama a ningún modelo') },
  createSdkMcpServer: () => ({}), tool: () => ({}),
}))

import { SesionWeb, ejecutarWeb, entregarSesion, grupoDe, pideMostrar, pideReproducir } from './web/herramientas-web.js'
import { aCoordenadasChrome, cobertura, elegirPantalla, limitesPara, monitorDelPedido, mismaPantalla, type Pantalla } from './web/pantallas.js'
import { paginasDelPedido, recetaWebDelPedido } from './web/recetas-web.js'
import { ACUSE, ejecutarEncargar } from './encargar.js'
import type { CanalWeb } from './web/cliente.js'

const previo = { ...process.env }
beforeAll(() => {
  const d = mkdtempSync(join(tmpdir(), 'manos-entrega-'))
  Object.assign(process.env, { MANOS_BITACORA_DIR: d, MANOS_ENCARGOS_DIR: d, MANOS_RECETAS_DIR: d, ARBRAIN_EDICION: '' })
})
afterAll(() => { process.env = previo })

/** Las dos pantallas del Studio el 17 dic (AppKit): principal a la izquierda con barra de menús, otra a su derecha. */
const STUDIO = aCoordenadasChrome([{ f: [0, 0, 2560, 1440], v: [0, 0, 2560, 1410], e: 2 }, { f: [2560, 0, 2560, 1440], v: [2560, 0, 2560, 1440], e: 2 }])

type Tab = { id: number; url: string; sesion: string; ventana: number; activa: boolean; indice: number; grupo: number; silenciada: boolean; estado: 'propia' | 'entregada' | 'reclamada' }

/** Doble de la extensión: propias por sesión, entregadas legibles por id, nada más. Registra cada llamada. */
function extension(op: { sinInventario?: boolean; sinGrupo?: boolean; ventanaEn?: (l: any) => any; pantallaChrome?: any } = {}) {
  const tabs = new Map<number, Tab>()
  const llamadas: { metodo: string; args: any }[] = []
  let sig = 100
  const ventanas = new Map<number, any>()
  const perder: number[] = []
  const resumen = (t: Tab) => ({ pestana: t.id, url: t.url, titulo: `T${t.id}`, activa: t.activa, indice: t.indice, grupo: t.grupo, ventana: t.ventana, silenciada: t.silenciada })
  const canal: CanalWeb = {
    async llamar<T>(metodo: string, args: any = {}): Promise<T> {
      llamadas.push({ metodo, args })
      const propia = (id: number) => { const t = tabs.get(Number(id)); if (!t || t.estado !== 'propia') throw new Error(`la pestaña ${id} no es de Arbrain`); return t }
      switch (metodo) {
        case 'pestanas': return [...tabs.values()].filter(t => t.estado === 'propia' && (args.sesion === undefined || t.sesion === args.sesion)).map(resumen) as T
        case 'abrir': { const w = ++sig; const id = ++sig; tabs.set(id, { id, url: args.url, sesion: args.sesion, ventana: w, activa: true, indice: 0, grupo: 1, silenciada: true, estado: 'propia' }); return { ...resumen(tabs.get(id)!), ventana_nueva: true } as T }
        case 'grupo_nuevo': {
          if (op.sinGrupo) throw new Error('método desconocido: grupo_nuevo')
          const w = ++sig
          const l = args.limites ?? { left: 0, top: 30, width: 1200, height: 800 }
          ventanas.set(w, { id: w, ...(op.ventanaEn ? op.ventanaEn(l) : l), state: 'normal', focused: false })
          const ids = Array.from({ length: args.n }, (_, i) => { const id = ++sig; tabs.set(id, { id, url: 'about:blank', sesion: args.sesion, ventana: w, activa: i === 0, indice: i, grupo: w * 10, silenciada: true, estado: 'propia' }); return id })
          return { ventana: ventanas.get(w), pestanas: ids } as T
        }
        case 'cargar': { const t = propia(args.pestana); t.url = args.url; return { ...resumen(t), cargada: true } as T }
        case 'seleccionar': { const t = propia(args.pestana); for (const x of tabs.values()) if (x.ventana === t.ventana) x.activa = x.id === t.id; return { ...resumen(t), ventana_info: ventanas.get(t.ventana), pantalla: op.pantallaChrome ?? null } as T }
        case 'observar': { const t = propia(args.pestana); for (const x of tabs.values()) if (x.ventana === t.ventana) x.activa = x.id === t.id; return { url: t.url, titulo: 'x', nodos: Array.from({ length: 6 }, (_, i) => ({ b: i + 1, rol: 'button', nombre: `b${i}`, prof: 0 })), total_ax: 6, ms_ax: 1 } as T }
        case 'evaluar_estado': { const t = propia(args.pestana); return { url: t.url, titulo: 'Juego', texto: 'listo', medios: [] } as T }
        case 'cerrar': { const t = propia(args.pestana); tabs.delete(t.id); return { ok: true } as T }
        case 'soltar': { const t = tabs.get(Number(args.pestana)); if (t) t.estado = 'entregada'; return { ok: true } as T }
        case 'entregar': {
          if (op.sinGrupo) throw new Error('método desconocido: entregar')
          const sesiones = new Set([args.sesion, ...(args.sesiones ?? [])])
          const a = tabs.get(Number(args.activa)); if (a) for (const x of tabs.values()) if (x.ventana === a.ventana) x.activa = x.id === a.id
          const out = (args.pestanas as number[]).map(id => { const t = tabs.get(id); if (!t || t.estado !== 'propia' || !sesiones.has(t.sesion)) return { pestana: id, soltada: false }; t.estado = 'entregada'; (t as any).urlEntrega = t.url; return { pestana: id, soltada: true, desconectado: true, guarda: { desarmada: true } } })
          for (const id of perder) tabs.delete(id)
          return { entregadas: out } as T
        }
        case 'inventario': {
          if (op.sinInventario) throw new Error('inventario: sin respuesta en 8000 ms')
          // Como la extensión: de una entregada solo si existe y si sigue en su URL, nunca la URL de ahora.
          const filas = (args.pestanas as number[]).map(id => { const t = tabs.get(id); if (!t) return { pestana: id, existe: false }; if (t.estado === 'entregada') return { pestana: id, existe: true, conocida: 'entregada', misma_url: t.url === (t as any).urlEntrega, activa: t.activa, ventana: t.ventana }; return { ...resumen(t), existe: true, conocida: 'propia' } })
          const vs: Record<string, any> = {}
          for (const f of filas) if ((f as any).ventana) vs[(f as any).ventana] = ventanas.get((f as any).ventana) ?? { id: (f as any).ventana, left: 0, top: 0, width: 100, height: 100 }
          return { pestanas: filas, ventanas: vs } as T
        }
        case 'cancelar': case 'marco': return { ok: true } as T
      }
      throw new Error(`método desconocido: ${metodo}`)
    },
    async cerrar() {},
  }
  return { canal, tabs, llamadas, perder, ajena: (sesion: string, url = 'https://otro.test/') => { const id = ++sig; tabs.set(id, { id, url, sesion, ventana: 9, activa: true, indice: 0, grupo: 9, silenciada: true, estado: 'propia' }); return id } }
}

describe('§4.3 web_verificar: sin criterio no hay verificación', () => {
  it('sin ningún criterio responde «no cumple» y lo dice (antes: «cumple»)', async () => {
    const x = extension()
    const s = new SesionWeb(x.canal)
    await ejecutarWeb('web_abrir', { url: 'https://juegos.test/a', pedido: 'abre el juego' }, s)
    const r = JSON.parse((await ejecutarWeb('web_verificar', {}, s)).text)
    expect(r.cumple).toBe(false)
    expect(r.detalle).toMatch(/sin criterio/)
    expect(r.pestana).toBe(s.ultimaPestana)
    expect(JSON.parse((await ejecutarWeb('web_verificar', { url_contiene: 'juegos.test/a' }, s)).text).cumple).toBe(true)
  })
})

describe('§4.2 mostrar y reproducir: las palabras negadas no dan permiso de foco', () => {
  it.each([
    ['Abre tres juegos en el monitor izquierdo', false],
    ['Muéstrame los tres juegos', true],
    ['No me lo muestres, no quiero verlo', false],
    ['ábrelo sin mostrármelo, no hace falta que lo vea; no quiero verlo', false],
    ['ponme el video de Prankedy', true],
    ['quiero verlo ya', true],
  ])('«%s» → %s', (t, esperado) => { expect(pideMostrar(t)).toBe(esperado) })
  it('reproducir negado tampoco cuenta', () => {
    expect(pideReproducir('ábrelo pero no lo reproduzcas')).toBe(false)
    expect(pideReproducir('reprodúcelo')).toBe(true)
  })
  it('web_mostrar se niega con «no me lo muestres»', async () => {
    const x = extension()
    const s = new SesionWeb(x.canal)
    await ejecutarWeb('web_abrir', { url: 'https://juegos.test/a', pedido: 'ábrelo, no me lo muestres' }, s)
    const r = await ejecutarWeb('web_mostrar', {}, s)
    expect(r.error).toBe(true)
    expect(x.llamadas.some(l => l.metodo === 'mostrar')).toBe(false)
  })
})

describe('§4.5 la llave de la sesión es opaca', () => {
  it('dos encargos con el mismo inicio no comparten llave; el mismo pedido en la misma sesión sí', () => {
    const a = new SesionWeb(extension().canal, 's1'), b = new SesionWeb(extension().canal, 's1')
    a.pedido = 'abre tres juegos de Minijuegos en el monitor izquierdo'
    b.pedido = 'abre tres juegos de Minijuegos en el derecho'
    expect(grupoDe(a)).not.toBe(grupoDe(b))
    b.pedido = a.pedido
    expect(grupoDe(a)).not.toBe(grupoDe(b)) // otra sesión (otro sufijo al azar), aunque el pedido sea igual
    const k = grupoDe(a)
    expect(grupoDe(a)).toBe(k)
    expect(k).not.toMatch(/juegos|minijuegos/i) // el pedido no queda a la vista en el grupo
  })
  it('web_abrir manda un rótulo neutro aparte de la llave', async () => {
    const x = extension()
    const s = new SesionWeb(x.canal)
    await ejecutarWeb('web_abrir', { url: 'https://juegos.test/a', pedido: 'abre mi juego secreto' }, s)
    const a = x.llamadas.find(l => l.metodo === 'abrir')!.args
    expect(a.rotulo).toBeTruthy()
    expect(`${a.rotulo} ${a.sesion}`).not.toMatch(/secreto/)
  })
})

describe('§4.6 pantallas: monitor por disposición, sin permisos nuevos', () => {
  it('AppKit → coordenadas de Chrome (y hacia abajo, área útil sin la barra de menús)', () => {
    expect(STUDIO[0]).toMatchObject({ principal: true, marco: { x: 0, y: 0, w: 2560, h: 1440 }, util: { x: 0, y: 30, w: 2560, h: 1410 } })
    expect(STUDIO[1]).toMatchObject({ principal: false, marco: { x: 2560, y: 0 } })
    // Una pantalla arriba de la principal (y de AppKit positiva) queda con y negativa en Chrome.
    const arriba = aCoordenadasChrome([{ f: [0, 0, 1000, 800], v: [0, 0, 1000, 770] }, { f: [0, 800, 1000, 600], v: [0, 800, 1000, 600] }])
    expect(arriba[1].marco.y).toBe(-600)
  })
  it('izquierda = centro más a la izquierda; empates, una sola pantalla o sin lectura no se prometen', () => {
    expect(elegirPantalla(STUDIO, 'izquierda')).toMatchObject({ pantalla: { principal: true } })
    expect(elegirPantalla(STUDIO, 'derecha')).toMatchObject({ pantalla: { principal: false } })
    const izquierdaNegativa = aCoordenadasChrome([{ f: [0, 0, 1512, 982], v: [0, 0, 1512, 950] }, { f: [-2560, 0, 2560, 1440], v: [-2560, 0, 2560, 1440] }])
    expect((elegirPantalla(izquierdaNegativa, 'izquierda') as { pantalla: Pantalla }).pantalla.principal).toBe(false)
    expect(elegirPantalla([STUDIO[0]], 'izquierda')).toMatchObject({ motivo: expect.stringMatching(/un solo monitor/) })
    const apiladas = aCoordenadasChrome([{ f: [0, 0, 1000, 800], v: [0, 0, 1000, 800] }, { f: [0, 800, 1000, 600], v: [0, 800, 1000, 600] }])
    expect(elegirPantalla(apiladas, 'izquierda')).toMatchObject({ motivo: expect.stringMatching(/empatan/) })
    expect(elegirPantalla(null, 'izquierda', 'darwin')).toMatchObject({ motivo: expect.stringMatching(/no pude leer/) })
    expect(elegirPantalla(null, 'izquierda', 'win32')).toEqual({ motivo: 'en este equipo no puedo elegir monitor', sinSoporte: true })
  })
  it('el pedido nombra el monitor', () => {
    expect(monitorDelPedido('abre tres juegos en el monitor izquierdo')).toBe('izquierda')
    expect(monitorDelPedido('ponlo en la pantalla de la derecha')).toBe('derecha')
    expect(monitorDelPedido('en el monitor principal')).toBe('principal')
    expect(monitorDelPedido('abre tres juegos')).toBeNull()
  })
  it('cobertura y testigo de Chrome', () => {
    const l = limitesPara(STUDIO[0])
    expect(cobertura(l, STUDIO[0])).toBe(1)
    expect(cobertura({ ...l, left: 2560 }, STUDIO[0])).toBe(0)
    expect(mismaPantalla({ left: 0, top: 30, width: 2560, height: 1410 }, STUDIO[0])).toBe(true)
    expect(mismaPantalla({ left: 2560, top: 0, width: 2560, height: 1440 }, STUDIO[0])).toBe(false)
    expect(mismaPantalla(null, STUDIO[0])).toBeNull()
  })
})

const URLS = ['https://juegos.test/a', 'https://juegos.test/b', 'https://juegos.test/c']

describe('web_abrir_grupo: una ventana nueva, en orden, en el monitor, con condiciones leídas', () => {
  it('pide la ventana con los límites del monitor izquierdo, carga las tres y deja la primera seleccionada', async () => {
    const x = extension({ pantallaChrome: { left: 0, top: 30, width: 2560, height: 1410 } })
    const s = new SesionWeb(x.canal)
    s.pantallas = async () => STUDIO
    const avances: string[] = []
    s.avance = m => avances.push(m)
    const r = await ejecutarWeb('web_abrir_grupo', { urls: URLS, monitor: 'izquierda', pedido: 'abre tres juegos en el monitor izquierdo' }, s)
    const j = JSON.parse(r.text)
    expect(r.error).toBeFalsy()
    expect(x.llamadas.find(l => l.metodo === 'grupo_nuevo')!.args).toMatchObject({ n: 3, limites: { left: 0, top: 30, width: 2560, height: 1410 } })
    expect(j.condiciones).toMatchObject({ abiertas: '3 de 3', orden: 'sí', silencio: 'sí', seleccionada: 'sí', monitor: 'sí', agrupadas: 'sí', foco: 'sin tocar el foco' })
    expect(j.pestanas.map((p: any) => p.url)).toEqual(URLS)
    expect(s.seleccionada).toBe(j.pestanas[0].pestana)
    expect([...s.entregadas]).toEqual(j.pestanas.map((p: any) => p.pestana))
    expect(avances[0]).toMatch(/monitor izquierda/)
    expect(avances).toContain('3 de 3 cargadas')
    // Nunca se pidió foco ni «mostrar».
    expect(x.llamadas.some(l => l.metodo === 'mostrar')).toBe(false)
  })
  it('si Chrome deja la ventana en otro monitor, la condición dice «no»', async () => {
    const x = extension({ ventanaEn: l => ({ ...l, left: 2560 }), pantallaChrome: { left: 2560, top: 0, width: 2560, height: 1440 } })
    const s = new SesionWeb(x.canal); s.pantallas = async () => STUDIO
    const j = JSON.parse((await ejecutarWeb('web_abrir_grupo', { urls: URLS, monitor: 'izquierda' }, s)).text)
    expect(j.condiciones.monitor).toBe('no')
    expect(j.ok).toBe(false)
  })
  it('un solo monitor: abre igual, sin límites, y dice por qué no hay monitor izquierdo', async () => {
    const x = extension()
    const s = new SesionWeb(x.canal); s.pantallas = async () => [STUDIO[0]]
    const j = JSON.parse((await ejecutarWeb('web_abrir_grupo', { urls: URLS, monitor: 'izquierda' }, s)).text)
    expect(x.llamadas.find(l => l.metodo === 'grupo_nuevo')!.args.limites).toBeUndefined()
    expect(j.condiciones).toMatchObject({ abiertas: '3 de 3', monitor: 'no' })
    expect(j.monitor.motivo).toMatch(/un solo monitor/)
  })
  it('paridad de freno: cada URL recibe el mismo juicio que web_abrir (la edición cliente lo cubre i8-todas)', async () => {
    for (const url of ['https://juegos.test/a', 'https://juegos.test/logout', 'chrome://settings']) {
      const uno = await ejecutarWeb('web_abrir', { url }, new SesionWeb(extension().canal))
      const x = extension()
      const lote = await ejecutarWeb('web_abrir_grupo', { urls: ['https://juegos.test/b', url] }, new SesionWeb(x.canal))
      const frenado = (r: { text: string; error?: boolean }) => !!r.error && /FRENO/.test(r.text)
      expect(frenado(lote)).toBe(frenado(uno))
      // Si el juicio frena una, no se crea ninguna ventana.
      if (frenado(lote)) expect(x.llamadas.some(l => l.metodo === 'grupo_nuevo')).toBe(false)
    }
  })
  it('cancelado antes de abrir: no crea nada', async () => {
    const x = extension()
    const s = new SesionWeb(x.canal)
    const c = new AbortController(); c.abort('detener'); s.senal = c.signal
    expect((await ejecutarWeb('web_abrir_grupo', { urls: URLS }, s)).error).toBe(true)
    expect(x.llamadas.some(l => l.metodo === 'grupo_nuevo')).toBe(false)
  })
  it('extensión anterior (sin grupo_nuevo): en serie, la elegida al frente de su ventana y el monitor no se promete', async () => {
    const x = extension({ sinGrupo: true })
    const s = new SesionWeb(x.canal); s.pantallas = async () => STUDIO
    const j = JSON.parse((await ejecutarWeb('web_abrir_grupo', { urls: URLS, monitor: 'izquierda', seleccionada: 2 }, s)).text)
    expect(j.via).toMatch(/en serie/)
    expect(j.condiciones.monitor).toBe('no')
    expect(x.llamadas.filter(l => l.metodo === 'abrir')).toHaveLength(3)
    expect(x.llamadas.find(l => l.metodo === 'observar')!.args.pestana).toBe(j.pestanas[1].pestana)
  })
})

describe('§4.4 la limpieza solo toca lo de ESTE encargo y recuenta lo entregado', () => {
  it('cierra solo la temporal propia; las entregadas y las de otro encargo siguen (antes: se cerraban todas)', async () => {
    const x = extension()
    const otra = x.ajena('otra-sesion')
    const s = new SesionWeb(x.canal); s.pantallas = async () => STUDIO; s.enEncargo = true
    await ejecutarWeb('web_abrir', { url: 'https://juegos.test/temporal', pedido: 'abre tres juegos' }, s)
    const temporal = s.ultimaPestana!
    const j = JSON.parse((await ejecutarWeb('web_abrir_grupo', { urls: URLS }, s)).text)
    const e = await entregarSesion(s)
    expect(e.cerradas).toEqual([temporal])
    expect(e.ok).toBe(true)
    expect(e.condiciones).toMatchObject({ siguen_abiertas: '3 de 3', en_su_url: '3 de 3', seleccionada: 'sí', depurador_suelto: 'sí', guarda_de_medios_retirada: 'sí' })
    for (const p of j.pestanas) expect(x.tabs.get(p.pestana)?.estado).toBe('entregada')
    expect(x.tabs.get(otra)?.estado).toBe('propia')
    // La entrega se pidió solo con las ids de este encargo, y la limpieza nunca listó «todas las propias».
    expect(x.llamadas.find(l => l.metodo === 'entregar')!.args.pestanas).toEqual(j.pestanas.map((p: any) => p.pestana))
    expect(x.llamadas.some(l => l.metodo === 'pestanas' && l.args?.sesion === undefined)).toBe(false)
  })
  it('si una entregada desaparece al soltarla, el recuento lo dice y no cumple', async () => {
    const x = extension()
    const s = new SesionWeb(x.canal); s.enEncargo = true
    const j = JSON.parse((await ejecutarWeb('web_abrir_grupo', { urls: URLS }, s)).text)
    x.perder.push(j.pestanas[1].pestana)
    const e = await entregarSesion(s)
    expect(e.ok).toBe(false)
    expect(e.condiciones.siguen_abiertas).toBe('2 de 3')
  })
  it('web_entregar no acepta una pestaña que no abrió este encargo', async () => {
    const x = extension()
    const otra = x.ajena('otra-sesion')
    const s = new SesionWeb(x.canal)
    await ejecutarWeb('web_abrir', { url: 'https://juegos.test/a', pedido: 'ábreme el juego' }, s)
    expect((await ejecutarWeb('web_entregar', { pestanas: [otra] }, s)).error).toBe(true)
    const r = JSON.parse((await ejecutarWeb('web_entregar', {}, s)).text)
    expect(r.entregadas).toEqual([s.ultimaPestana])
  })
})

describe('revisión del crítico (17 dic): herramientas sueltas, selección, recuento, privacidad y estado por encargo', () => {
  it('web_abrir_grupo suelto (MCP, fuera de un encargo) entrega en el momento y lo recuenta', async () => {
    const x = extension()
    const s = new SesionWeb(x.canal)
    const j = JSON.parse((await ejecutarWeb('web_abrir_grupo', { urls: URLS, seleccionada: 2 }, s)).text)
    expect(x.llamadas.some(l => l.metodo === 'entregar')).toBe(true)
    expect(j.tras_entregar).toMatchObject({ siguen_abiertas: '3 de 3', seleccionada: 'sí' })
    for (const p of j.pestanas) expect(x.tabs.get(p.pestana)?.estado).toBe('entregada')
  })
  it('web_entregar suelto con otro pedido (otra llave) entrega con la llave con que nació la pestaña', async () => {
    const x = extension()
    const s = new SesionWeb(x.canal)
    await ejecutarWeb('web_abrir', { url: 'https://juegos.test/a', pedido: 'abre el juego' }, s)
    const r = JSON.parse((await ejecutarWeb('web_entregar', { pedido: 'déjamelo abierto, porfa' }, s)).text)
    expect(r.ok).toBe(true)
    expect(x.tabs.get(s.ultimaPestana!)?.estado).toBe('entregada')
  })
  it('si el recuento no responde, la entrega es «desconocida», no «nada sobrevivió» ni «hecho»', async () => {
    const x = extension({ sinInventario: true })
    const s = new SesionWeb(x.canal); s.enEncargo = true
    await ejecutarWeb('web_abrir_grupo', { urls: URLS }, s)
    const e = await entregarSesion(s)
    expect(e.ok).toBe(false)
    expect(e.condiciones.siguen_abiertas).toBe('desconocido')
  })
  it('una entregada que la persona llevó a otra página no cumple «en su URL» (y su URL nueva no se lee)', async () => {
    const x = extension()
    const s = new SesionWeb(x.canal); s.enEncargo = true
    const j = JSON.parse((await ejecutarWeb('web_abrir_grupo', { urls: URLS }, s)).text)
    const orig = x.canal.llamar.bind(x.canal)
    x.canal.llamar = (async (m: string, a: any) => { const r: any = await orig(m, a); if (m === 'entregar') x.tabs.get(j.pestanas[2].pestana)!.url = 'https://banco.test/privado'; return r }) as any
    const e = await entregarSesion(s)
    expect(e.condiciones.en_su_url).toBe('2 de 3')
    expect(JSON.stringify(e)).not.toMatch(/banco/)
  })
  it('una sesión inyectada y reusada empieza cada encargo limpia (nada heredado del anterior)', async () => {
    const { pedir } = await import('./cerebro.js')
    const manos: any = { ventanas: async () => [], apps: async () => [], cerrar: async () => {} }
    const x = extension()
    const s = new SesionWeb(x.canal)
    s.entregadas.add(999); s.seleccionada = 999; s.monitorEntrega = { pedido: 'izquierda', pantalla: null, motivo: 'viejo' }
    const r = await pedir(`abre ${URLS.join(', ')}`, { web: () => s, manos, decisor: (() => ({})) as any, silencio: true, maxIntentos: 0, sinAprender: true, entregarWeb: true })
    expect(r.estado).toBe('hecho')
    expect(s.entregadas.has(999)).toBe(false)
    expect(s.enEncargo).toBe(false)
  })
  it('fuera de macOS, pedir un monitor no vuelve «aclaracion» un encargo hecho', async () => {
    const { pedir } = await import('./cerebro.js')
    const manos: any = { ventanas: async () => [], apps: async () => [], cerrar: async () => {} }
    const s = new SesionWeb(extension().canal); s.pantallas = async () => null
    const plataforma = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { value: 'win32' })
    try {
      const r = await pedir(`abre ${URLS.join(', ')} en el monitor izquierdo`, { web: () => s, manos, decisor: (() => ({})) as any, silencio: true, maxIntentos: 0, sinAprender: true, entregarWeb: true })
      expect(r.estado).toBe('hecho')
      expect(r.detalle).toContain('En este equipo no puedo elegir monitor; las páginas quedaron abiertas.')
    } finally { Object.defineProperty(process, 'platform', plataforma) }
  })
  it('sin entregarWeb, una sesión inyectada queda como antes (la demo sigue operando su pestaña)', async () => {
    const { pedir } = await import('./cerebro.js')
    const x = extension()
    const s = new SesionWeb(x.canal)
    await pedir(`abre ${URLS.join(', ')}`, { web: () => s, manos: { ventanas: async () => [], apps: async () => [], cerrar: async () => {} } as any, decisor: (() => ({})) as any, silencio: true, maxIntentos: 0, sinAprender: true })
    expect(x.llamadas.some(l => l.metodo === 'entregar' || l.metodo === 'cerrar')).toBe(false)
  })
  it('«ábreme X» es solo abrir; «ábrelo y dime qué dice» no', async () => {
    const { soloAbrir } = await import('./web/recetas-web.js')
    expect(soloAbrir('ábreme https://juegos.test/a')).toBe(true)
    expect(soloAbrir('Abre tres juegos de Minijuegos en el monitor izquierdo')).toBe(true)
    expect(soloAbrir('ábrelo y dime qué dice')).toBe(false)
    expect(pideReproducir('no le des play')).toBe(false)
  })
})

describe('receta abrir_paginas: el pedido', () => {
  it('reconoce varias URLs para solo abrir, con monitor y selección', () => {
    expect(paginasDelPedido('abre https://a.test/1, https://a.test/2 y https://a.test/3 en el monitor izquierdo; deja la tercera seleccionada')).toEqual({ nombre: 'abrir_paginas', parametros: { urls: 'https://a.test/1\nhttps://a.test/2\nhttps://a.test/3', monitor: 'izquierda', seleccionada: '3' } })
    expect(recetaWebDelPedido('Ábreme https://a.test/1 en la pantalla de la derecha')?.parametros.monitor).toBe('derecha')
  })
  it('no aplica si además hay que hacer otra cosa, ni con una sola URL sin monitor', () => {
    expect(paginasDelPedido('abre https://a.test/1 y https://a.test/2 y busca gatos')).toBeNull()
    expect(paginasDelPedido('abre https://a.test/1 y https://a.test/2 y ponme el video')).toBeNull()
    expect(paginasDelPedido('abre https://a.test/1')).toBeNull()
    expect(paginasDelPedido('compara https://a.test/1 con https://a.test/2')).toBeNull()
  })
})

describe('el cerebro: receta sin modelo, entrega comprobada tras limpiar', () => {
  const manos: any = { ventanas: async () => [], apps: async () => [], observar: async () => { throw new Error('sin pantalla') }, actuar: async () => ({ ok: false }), cerrar: async () => {} }
  const decisor: any = () => ({ elegir: async () => { throw new Error('sin decisor') } })
  it('tres URLs en el monitor izquierdo: hecho, sin modelo, con la evidencia del recuento', async () => {
    const { pedir } = await import('./cerebro.js')
    const x = extension({ pantallaChrome: { left: 0, top: 30, width: 2560, height: 1410 } })
    const otra = x.ajena('otra-sesion')
    const s = new SesionWeb(x.canal); s.pantallas = async () => STUDIO
    const avances: string[] = []
    const r = await pedir(`abre ${URLS.join(', ')} en el monitor izquierdo`, { web: () => s, manos, decisor, silencio: true, maxIntentos: 0, sinAprender: true, entregarWeb: true, progreso: p => avances.push(p.mensaje) })
    expect(r).toMatchObject({ ok: true, estado: 'hecho', ruta: 'receta' })
    expect(r.intentos.map(i => i.modelo)).toEqual(['receta'])
    expect(r.evidencia).toMatch(/3 de 3 siguen abiertas después de limpiar/)
    expect(x.tabs.get(otra)?.estado).toBe('propia')
    expect([...x.tabs.values()].filter(t => t.estado === 'entregada')).toHaveLength(3)
    expect(avances.some(m => /3 de 3 cargadas/.test(m))).toBe(true)
  })
  it('con un solo monitor: quedan abiertas pero vuelve como aclaración (no «hecho»)', async () => {
    const { pedir } = await import('./cerebro.js')
    const x = extension()
    const s = new SesionWeb(x.canal); s.pantallas = async () => [STUDIO[0]]
    const r = await pedir(`abre ${URLS.join(', ')} en el monitor izquierdo`, { web: () => s, manos, decisor, silencio: true, maxIntentos: 0, sinAprender: true, entregarWeb: true })
    expect(r.estado).toBe('aclaracion')
    expect(r.ok).toBe(false)
    expect(r.detalle).toMatch(/NO en el monitor izquierda.*un solo monitor/)
    expect([...x.tabs.values()].filter(t => t.estado === 'entregada')).toHaveLength(3)
  })
})

describe('voz: acuse temprano y parada al instante (encargar)', () => {
  it('el primer avance sale antes de que arranque el cerebro y dice cómo pararlo', async () => {
    const eventos: string[] = []
    await ejecutarEncargar({ pedido: 'abre tres juegos', cita: 'abre tres juegos' }, {
      manos: {} as any, decisor: () => ({}) as any,
      progreso: p => eventos.push(`avance:${p.mensaje}`),
      pedir: async () => { eventos.push('cerebro'); return { ok: true, estado: 'hecho', intentos: [], id: 'x', ms: 1 } },
    })
    expect(eventos[0]).toBe(`avance:${ACUSE}`)
    expect(eventos[1]).toBe('cerebro')
  })
  it('detenido antes de empezar: el cerebro ni arranca', async () => {
    const c = new AbortController(); c.abort()
    let llamado = false
    const r = await ejecutarEncargar({ pedido: 'abre tres juegos', cita: 'abre tres juegos' }, { manos: {} as any, decisor: () => ({}) as any, senal: c.signal, pedir: async () => { llamado = true; return { ok: true, estado: 'hecho', intentos: [], id: 'x', ms: 1 } } })
    expect(llamado).toBe(false)
    expect(r.error).toBe(true)
    expect(r.text).toMatch(/antes de empezar/)
  })
  it('«Detener» del chat (<id>.detener) corta el encargo sin esperar el latido de 2 s', async () => {
    const dir = process.env.MANOS_ENCARGOS_DIR!
    process.env.MANOS_LATIDO_MARCO_MS = '60000' // sin latido: solo la vigilancia de la carpeta puede cortarlo
    let id = ''
    const t0 = Date.now()
    const fin = ejecutarEncargar({ pedido: 'abre tres juegos', cita: 'abre tres juegos' }, {
      manos: {} as any, decisor: () => ({}) as any,
      progreso: p => { if (!id) { id = p.encargo; setTimeout(() => writeFileSync(join(dir, `${id}.detener`), 'detener'), 50) } },
      pedir: async (_p, op) => { await new Promise<void>(ok => { op.senal?.addEventListener('abort', () => ok(), { once: true }); setTimeout(ok, 5000) }); return { ok: false, estado: 'fallo', intentos: [], id: 'x', ms: 1, detalle: op.senal?.aborted ? 'detenido' : 'sin corte' } },
    })
    const r = await fin
    delete process.env.MANOS_LATIDO_MARCO_MS
    expect(Date.now() - t0).toBeLessThan(1500)
    expect(JSON.parse(r.text).detenido_por).toBe('detenido_por_persona')
  })
})
