/**
 * El ícono propio de un lienzo o un documento (22 dic 2026, el dueño: «el plan de hoy no me demuestra nada»): en la tira solo se ve
 * el ícono, y con el de su TIPO todas las pestañas de un tipo eran la misma. Manda, en orden: el elegido (clic derecho, o quien la abrió),
 * el que se deduce de su nombre, el de su clase de archivo y, al final, el de la vista. Las secciones fijas conservan el suyo.
 * El nombre del ícono viaja en `input.icono` y se sincroniza con la pestaña; uno desconocido se ignora.
 */
import {
  AppWindow, Bot, Brain, BriefcaseBusiness, Car, ChartSpline, ChessKnight, Clapperboard, Code2, Cpu, Dumbbell, FileText, Film, Flag, Folder, GraduationCap,
  Handshake, HardHat, Heart, House, Image as Imagen, Landmark, Lightbulb, ListChecks, Mail, Map as Mapa, Megaphone, Mic, Music, Network, NotebookPen,
  Orbit, Palette, Plane, Presentation, Rocket, Sailboat, Scale, Search, Shapes, ShieldCheck, Sparkles, Sprout, Store, Table2, Trophy, Users, Utensils, Wallet, Wrench,
  type LucideIcon,
} from 'lucide-react'
import { trMarca } from '@/shared/i18n'
import type { MostrarInput } from '../model'
import { tipoDocumento, type TipoDocumento } from '../documento/ruta'

interface Tema { icono: LucideIcon; nombre: string; /** Sobre el nombre en minúsculas y sin acentos. */ si?: RegExp }

/** Gana el primero que coincide: arriba lo más específico. */
export const TEMAS = {
  velero: { icono: Sailboat, nombre: trMarca('Velero'), si: /\b(mi juego|velero|barco|timonel|puerto)\b/ },
  bandera: { icono: Flag, nombre: trMarca('Bandera'), si: /\b(plan|planes|meta|metas|objetivos?|roadmap)\b/ },
  chip: { icono: Cpu, nombre: trMarca('Chip'), si: /\b(chips?|gpu|cpu|hardware|procesador)\b/ },
  auto: { icono: Car, nombre: trMarca('Auto'), si: /\b(vehiculos?|autos?|coches?)\b/ },
  mapa: { icono: Mapa, nombre: trMarca('Mapa'), si: /\b(mapas?|territorio|map)\b/ },
  orbita: { icono: Orbit, nombre: trMarca('Órbita'), si: /\b(supernovas?|novas?|calima|planetas?|espacio|galaxias?|orbital)\b/ },
  cohete: { icono: Rocket, nombre: trMarca('Cohete'), si: /\b(lanzamientos?|launch|cohetes?|evento)\b/ },
  trato: { icono: Handshake, nombre: trMarca('Trato'), si: /\b(propuestas?|contratos?|acuerdos?|ventas?|clientes?|proposal)\b/ },
  tienda: { icono: Store, nombre: trMarca('Tienda'), si: /\b(ofertas?|negocio|precios?|producto)\b/ },
  ajedrez: { icono: ChessKnight, nombre: trMarca('Ajedrez'), si: /\b(estrateg\w*|ajedrez|jugadas?|strategy)\b/ },
  dinero: { icono: Wallet, nombre: trMarca('Dinero'), si: /\b(finanzas?|dinero|gastos?|ingresos?|presupuestos?|facturas?|cobros?)\b/ },
  grafica: { icono: ChartSpline, nombre: trMarca('Gráfica'), si: /\b(metricas?|graficas?|analytics|resultados?|estadisticas?|numeros)\b/ },
  claqueta: { icono: Clapperboard, nombre: trMarca('Claqueta'), si: /\b(videos?|guion(es)?|youtube|miniaturas?|pelicula|rodaje)\b/ },
  clase: { icono: GraduationCap, nombre: trMarca('Clase'), si: /\b(clases?|cursos?|lecci(on|ones)|masterclass|modulos?)\b/ },
  megafono: { icono: Megaphone, nombre: trMarca('Megáfono'), si: /\b(marketing|anuncios?|post|posts|campanas?|copy)\b/ },
  carta: { icono: Mail, nombre: trMarca('Carta'), si: /\b(correos?|cartas?|mail|emails?|mensajes?)\b/ },
  presentacion: { icono: Presentation, nombre: trMarca('Presentación'), si: /\b(decks?|laminas?|presentaci(on|ones)|slides?)\b/ },
  cerebro: { icono: Brain, nombre: trMarca('Cerebro'), si: /\b(cerebro|anatomia|memorias?|mente|filosofia)\b/ },
  robot: { icono: Bot, nombre: trMarca('Robot'), si: /\b(agentes?|robots?|levy|humanoide)\b/ },
  red: { icono: Network, nombre: trMarca('Red'), si: /\b(sistemas?|arquitectura|flujos?|organigrama|embudos?|diagramas?)\b/ },
  obra: { icono: HardHat, nombre: trMarca('Obra'), si: /\b(ingenier\w*|construcci\w*|obras?)\b/ },
  pesa: { icono: Dumbbell, nombre: trMarca('Pesa'), si: /\b(gym|rutinas?|entrenamientos?|ejercicios?)\b/ },
  cubiertos: { icono: Utensils, nombre: trMarca('Cubiertos'), si: /\b(menus?|recetas?|nutricion|comidas?|cocina)\b/ },
  avion: { icono: Plane, nombre: trMarca('Avión'), si: /\b(viajes?|vuelos?|visa)\b/ },
  casa: { icono: House, nombre: trMarca('Casa'), si: /\b(casa|hogar|mansion|departamento)\b/ },
  corazon: { icono: Heart, nombre: trMarca('Corazón'), si: /\b(pareja|familia|amor|regalos?)\b/ },
  brote: { icono: Sprout, nombre: trMarca('Brote'), si: /\b(mi vida|vida|crecimiento|florecer|habitos?)\b/ },
  escudo: { icono: ShieldCheck, nombre: trMarca('Escudo'), si: /\b(seguridad|auditorias?|riesgos?|privacidad)\b/ },
  balanza: { icono: Scale, nombre: trMarca('Balanza'), si: /\b(comparativa|comparaci\w*|legal|decisi(on|ones)|versus)\b/ },
  lupa: { icono: Search, nombre: trMarca('Lupa'), si: /\b(investigaci\w*|analisis|diagnosticos?|research)\b/ },
  lista: { icono: ListChecks, nombre: trMarca('Lista'), si: /\b(listas?|tareas|pendientes|checklist)\b/ },
  idea: { icono: Lightbulb, nombre: trMarca('Idea'), si: /\b(ideas?|hipotesis)\b/ },
  notas: { icono: NotebookPen, nombre: trMarca('Notas'), si: /\b(notas?|diario|apuntes?|bitacora)\b/ },
  gente: { icono: Users, nombre: trMarca('Gente'), si: /\b(comunidad|equipo|fundadores|cohorte|alumnos)\b/ },
  paleta: { icono: Palette, nombre: trMarca('Paleta'), si: /\b(estilos?|disenos?|marca|paletas?|logos?)\b/ },
  historia: { icono: Landmark, nombre: trMarca('Historia'), si: /\b(historia|roma|napoleon|imperios?|libros?)\b/ },
  trofeo: { icono: Trophy, nombre: trMarca('Trofeo'), si: /\b(premios?|logros?|marcador|ranking)\b/ },
  musica: { icono: Music, nombre: trMarca('Música') }, microfono: { icono: Mic, nombre: trMarca('Micrófono') },
  maletin: { icono: BriefcaseBusiness, nombre: trMarca('Maletín') }, herramienta: { icono: Wrench, nombre: trMarca('Herramienta') },
  chispa: { icono: Sparkles, nombre: trMarca('Chispa') },
} satisfies Record<string, Tema>
export type IconoPropio = keyof typeof TEMAS

const POR_TIPO: Partial<Record<TipoDocumento, LucideIcon>> = {
  imagen: Imagen, video: Film, audio: Music, xlsx: Table2, csv: Table2, carpeta: Folder, html: AppWindow, codigo: Code2, mermaid: Network,
}

export const llevaIconoPropio = (i: Pick<MostrarInput, 'vista'>) => i.vista === 'documento' || i.vista === 'lienzo'
export const esIconoPropio = (x: unknown): x is IconoPropio => typeof x === 'string' && Object.hasOwn(TEMAS, x)

const llano = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[_\-.]+/g, ' ')

/** El tema que dice su nombre; null si no dice ninguno. */
export function temaDelNombre(nombre: string): IconoPropio | null {
  const t = llano(nombre)
  for (const [id, tema] of Object.entries(TEMAS) as [IconoPropio, Tema][]) if (tema.si?.test(t)) return id
  return null
}

/** El ícono de un lienzo o documento y su clave (dos pestañas con la misma clave se ven iguales); null: el de su vista. */
export function iconoPropio(i: MostrarInput): { clave: string; icono: LucideIcon } | null {
  if (!llevaIconoPropio(i)) return null
  const id = esIconoPropio(i.icono) ? i.icono : temaDelNombre(i.titulo || (i.ruta ?? '').split(/[\\/]/).pop() || '')
  if (id) return { clave: id, icono: TEMAS[id].icono }
  if (i.vista === 'lienzo') return { clave: 'lienzo', icono: Shapes }
  const tipo = tipoDocumento(i.ruta ?? ''), icono = POR_TIPO[tipo]
  return icono ? { clave: `tipo:${tipo}`, icono } : { clave: 'documento', icono: FileText }
}
