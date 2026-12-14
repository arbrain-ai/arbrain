/**
 * El bloque `diagrama` · el DIBUJO LIGERO (11 dic 2026). Una isla con diagrama vive siempre como su componente
 * (`islas/modelo.ts › prepararIsla` le pone `vida: siempre`), así que el lienzo casi nunca lo usa: es el respaldo para
 * quien lo pinte sin el componente. Misma geometría (`geometria.ts`), mismos datos (el almacén), sin animación.
 */
import type { LecturaFuente } from '../../fuentes'
import { leerDatoNodo, type DiagramaP } from './modelo'
import { areaTexto, disponer, encajar, trazoForma, trazoPunta } from './geometria'
import { ICONO_D } from './iconos'

interface Paleta { arriba: string; abajo: string; borde: string; texto: string; muted: string; tinta: string; brand: string; oro: string; dolor: string; card: string }
interface Caja { x: number; y: number; w: number; h: number }

const TONO: Record<string, string> = { morado: '#8C27F1', oro: '#ff9101', esmeralda: '#12a37a', cielo: '#1f86e0', rosa: '#d6409a', acero: '#64748b', rojo: '#e0484d' }
const SANS = 'system-ui, -apple-system, sans-serif'
const SERIF = "ui-serif, 'New York', 'Iowan Old Style', Georgia, serif"

function linea(ctx: CanvasRenderingContext2D, t: string, x: number, y: number, w: number, font: string, color: string, alinear: CanvasTextAlign = 'left') {
  ctx.font = font
  let s = t
  while (s.length > 1 && ctx.measureText(s).width > w) s = s.slice(0, -2) + '…'
  ctx.fillStyle = color; ctx.textAlign = alinear; ctx.textBaseline = 'top'
  ctx.fillText(s, alinear === 'center' ? x + w / 2 : x, y)
  ctx.textAlign = 'left'
}

export function pintarDiagrama(ctx: CanvasRenderingContext2D, P: Paleta, leer: (f: string) => LecturaFuente | undefined, p: DiagramaP, c: Caja) {
  const titulado = !!(p.titulo || p.pregunta || p.ceja)
  const CABEZA = titulado ? 172 : 96, PIE = 64
  if (p.titulo) linea(ctx, p.titulo, c.x + 48, c.y + 30 + (p.ceja ? 26 : 0), c.w * 0.6, `600 50px ${SERIF}`, P.texto)
  if (p.pregunta) linea(ctx, p.pregunta, c.x + 48, c.y + 92 + (p.ceja ? 26 : 0), c.w * 0.6, `italic 600 27px ${SERIF}`, P.muted)
  const g = disponer(p)
  const area = { x: c.x + 48, y: c.y + CABEZA, w: Math.max(100, c.w - 96), h: Math.max(100, c.h - CABEZA - PIE) }
  const e = encajar(g.limites, area)
  ctx.save()
  ctx.translate(e.ox, e.oy); ctx.scale(e.s, e.s)
  for (const a of g.aristas) {
    const color = a.tipo === 'vuelta' || a.tipo === 'fragil' ? P.oro : a.tipo === 'hueco' ? P.muted : P.tinta
    ctx.strokeStyle = color; ctx.lineWidth = a.tipo === 'vuelta' ? 3.4 : 2.6; ctx.lineCap = 'round'
    ctx.setLineDash(a.tipo === 'agente' ? [1, 8] : a.tipo === 'fragil' ? [11, 7] : a.tipo === 'hueco' ? [7, 9] : a.tipo === 'vuelta' ? [2, 11] : [])
    ctx.globalAlpha = a.tipo === 'hueco' ? 0.6 : 0.8
    ctx.stroke(new Path2D(a.d))
    ctx.setLineDash([])
    ctx.fillStyle = color; ctx.fill(new Path2D(trazoPunta(a.punta)))
    ctx.globalAlpha = 1
  }
  for (const n of p.nodos) {
    const q = g.nodos.get(n.id)
    if (!q) continue
    const t = n.tono.startsWith('#') ? n.tono : TONO[n.tono] ?? TONO.morado
    ctx.save()
    ctx.translate(q.caja.x, q.caja.y)
    const forma = new Path2D(trazoForma(n.forma, q.w, q.h))
    ctx.fillStyle = P.card; ctx.fill(forma)
    ctx.globalAlpha = 0.1; ctx.fillStyle = t; ctx.fill(forma); ctx.globalAlpha = 1
    ctx.strokeStyle = t; ctx.lineWidth = 2.4
    if (n.porConstruir) ctx.setLineDash([8, 7])
    ctx.stroke(forma); ctx.setLineDash([])
    const ar = areaTexto(n.forma, q.w, q.h)
    const centro = n.forma === 'circulo' || n.forma === 'rombo'
    let y = ar.y + ar.h / 2 - (n.dato || n.detalle ? 26 : 12)
    if (n.icono) {
      ctx.save(); ctx.translate(centro ? ar.x + ar.w / 2 - 11 : ar.x, y - 30); ctx.strokeStyle = t; ctx.lineWidth = 1.9; ctx.stroke(new Path2D(ICONO_D[n.icono])); ctx.restore()
    }
    linea(ctx, n.texto, ar.x, y, ar.w, `760 22px ${SANS}`, P.texto, centro ? 'center' : 'left')
    y += 30
    if (n.dato) {
      const d = leerDatoNodo(n.dato, leer(n.dato.fuente), p.modo === 'plantilla')
      const color = d.estado === 'en-meta' ? '#14976a' : d.estado === 'cerca' ? P.oro : d.estado === 'fuera' ? P.dolor : d.valor === null ? P.muted : P.texto
      linea(ctx, `${d.texto}${n.dato.unidad && d.valor !== null ? ` ${n.dato.unidad}` : ''}`, ar.x, y, ar.w, `800 26px ${SANS}`, color, centro ? 'center' : 'left')
    } else if (n.detalle) linea(ctx, n.detalle, ar.x, y, ar.w, `500 15px ${SANS}`, P.muted, centro ? 'center' : 'left')
    ctx.restore()
  }
  ctx.restore()
  if (p.pie) linea(ctx, p.pie, c.x + 48, c.y + c.h - 40, c.w - 96, `500 15px ${SANS}`, P.muted)
}
