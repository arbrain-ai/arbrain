/**
 * Editor de .md estilo Notion (7 dic 2026). Contrato entre el núcleo (markdown ⇄ editor, fidelidad) y la interfaz.
 *
 * INVARIANTE: el archivo sigue siendo .md en disco. Abrir y guardar sin cambios deja los bytes iguales; editar un bloque
 * solo reescribe ese bloque (tablas, callouts `> [!levy]`, casillas, imágenes y frontmatter sobreviven).
 * Mecanismo («splice»): el .md se parte en bloques de nivel superior (mdast con posiciones). Cada nodo de nivel superior
 * del editor recuerda su texto original y la firma (su serialización al cargar). Al guardar, un nodo cuya serialización
 * sigue igual a su firma re-emite su texto ORIGINAL con su separador; solo lo cambiado o nuevo se serializa.
 *
 * Dueños: `markdown.ts` y `extensiones/*` son del núcleo; `EditorNotion.tsx` y `ui/*` de la interfaz. Nadie edita lo del otro.
 *
 * Nota del núcleo (7 dic, sin cambiar firmas), lo que la interfaz necesita saber:
 * - Nodos: `callout` (attrs `tipo`, `titulo`; HTML `div[data-callout][data-tipo][data-titulo]`; comandos `setCallout`,
 *   `toggleCallout`, `actualizarCallout`), `mdCrudo` (átomo de solo lectura para HTML/comentarios/definiciones:
 *   `div[data-md-crudo] > pre`), `image` de bloque (`src` = ruta del .md; pinta `img[data-ruta]` con la URL resuelta).
 * - Marcas: `highlight` con `color` ∈ COLORES_RESALTADO (`setHighlight({ color })`; amarillo sin `data-color`, los demás
 *   `mark[data-color="verde"]`: el color lo pone el CSS de la interfaz) y `underline` (`<u>`).
 * - Un párrafo nuevo vacío no se escribe al guardar. Copiar un bloque duplica su `mdId`: la copia se guarda como nueva.
 * - Pegar imagen: `POST /api/cabina/documento/imagen` `{ ruta, datos (base64), tipo }` → `{ relativa }`; insertar
 *   `{ type: 'image', attrs: { src: relativa } }`. `nombre` se acepta y no se usa (el archivo es `pegada-AAAAMMDD-HHMMSS.ext`).
 *
 * Fase 2 del núcleo (7 dic, sin cambiar firmas):
 * - Sugerencias (CriticMarkup): marcas `sugInserta` (`ins[data-sug][data-tipo]`) y `sugBorra` (`del[data-sug]`), attrs
 *   `id`, `autor`, `porque`, `cambio`. Comandos `aceptarSugerencia(id)`, `rechazarSugerencia(id)`, `aceptarTodas()`,
 *   `rechazarTodas()`. Pura: `sugerencias(doc)` → `{ id, tipo, viejo, nuevo, porque, autor, bloque, mdId }[]` (de markdown.ts).
 * - Propuestas: callout `tipo: 'propuesta'` tras el bloque que reemplaza. Pura: `propuestas(doc)` → `{ id, indice, original,
 *   originalNodo, alternativa, alternativaNodos, porque }[]`. Comandos `aceptarPropuesta(id)`, `descartarPropuesta(id)`,
 *   `mezclarPropuesta(id, textoFinal)` (textoFinal en markdown).
 * - Cambio externo: `bloquesCambiados(antes, despues)` y `esDeBloques(mdId, prefijos)` en `externo.ts`.
 * - Historial: `GET /api/cabina/documento/historial?ruta=` → `{ commits: [{ sha, fecha, autor, mensaje }] }`;
 *   ver una versión con `GET /api/cabina/documento?ruta=…&comparar=<sha>` (llega en `comparado`).
 */
import type { AnyExtension, JSONContent } from '@tiptap/core'

export interface OpcionesMarkdown {
  /** Carpeta real del archivo: las imágenes relativas se pintan desde ahí y se guardan relativas a ella. */
  carpeta: string
  /** Resuelve la URL con la que se pinta una imagen relativa (en la app, /api/local-image?path=…). */
  urlImagen: (rutaAbsoluta: string) => string
}

/** Lo que el núcleo recuerda del archivo cargado para coser el guardado. Opaco para la interfaz. */
export interface Cargado {
  /** Frontmatter crudo (con sus `---`), o '' si no hay. Se re-emite tal cual; la fase 3 lo muestra como propiedades. */
  frontmatter: string
  /** Documento inicial del editor: cada nodo de nivel superior lleva `attrs.mdId` (id del bloque original). */
  doc: JSONContent
  /** Estado opaco del splice (bloques originales, firmas, separadores). */
  estado: unknown
}

export interface NucleoMarkdown {
  /** Extensiones de TipTap: StarterKit ajustado + Callout + Highlight (`==x==`) + Underline (`<u>x</u>`) + Table + TaskList + Image + id de bloque. */
  extensiones(o: OpcionesMarkdown): AnyExtension[]
  /** .md → documento del editor. */
  cargar(md: string, o: OpcionesMarkdown): Cargado
  /** Documento del editor → .md cosido con el original (bytes iguales donde no hubo cambios). */
  guardar(doc: JSONContent, cargado: Cargado, o: OpcionesMarkdown): string
  /** Un trozo de .md (pegar markdown, comando «/») → nodos para insertar. */
  fragmento(md: string, o: OpcionesMarkdown): JSONContent[]
}

/** Tipos de bloque que ofrece el menú «/». La interfaz los inserta con comandos de TipTap del núcleo. */
export type BloqueSlash = 'texto' | 'h1' | 'h2' | 'h3' | 'lista' | 'numerada' | 'casilla' | 'tabla' | 'callout' | 'levy' | 'imagen' | 'separador' | 'cita' | 'codigo'

/** Colores de resaltado (como Notion). 'amarillo' es `==x==`; los demás `<mark data-color="…">x</mark>`. */
export const COLORES_RESALTADO = ['amarillo', 'verde', 'azul', 'morado', 'rosa', 'rojo', 'naranja', 'gris'] as const
export type ColorResaltado = typeof COLORES_RESALTADO[number]

/*
 * Fases 3 y 4 (7 dic 2026, backend; sin cambiar firmas de arriba). Módulos puros y endpoints para la interfaz:
 *
 * Fase 3
 * - `wikilinks.ts`: `enlaces(md)` → `{ texto, nota, seccion?, alias?, linea, desde, hasta }[]` (`[[nota]]`, `[[nota|alias]]`,
 *   `[[nota#sección]]`; fuera de código; `![[…]]` no cuenta). `resolverNota(nota, carpeta, archivos)`, `nombreNota(ruta)`.
 *   `GET /api/cabina/documento/enlaces?ruta=` → `{ salientes: [{ texto, destino: ruta | null }], entrantes: [{ ruta, linea, contexto }] }`
 *   (resuelve en la carpeta del doc y luego en el repo git que lo contiene; lista de .md cacheada 60 s; entrantes máx. 50).
 * - `frontmatter-props.ts`: `leerPropiedades(md)` → `{ clave, tipo: 'texto'|'numero'|'fecha'|'lista'|'booleano', valor, crudo, linea }[]`;
 *   `ponerPropiedad(md, clave, valor, tipo?)`, `quitarPropiedad`, `renombrarPropiedad`, `detectar(crudo)`. Cambiar reescribe
 *   solo la línea de esa clave; añadir va al final del bloque; sin frontmatter lo crea. Lo anidado se conserva y no se lista.
 * - Exportar: `GET /api/cabina/documento/exportar?ruta=&formato=docx` → descarga .docx (`exportar-docx.ts`, `mdADocx(md)`).
 *   PDF NO va al servidor: la interfaz usa `window.print()` con CSS de impresión (`@media print`) sobre la vista Limpio o el editor.
 *
 * Fase 4 (guion)
 * - `guion/critico.ts`: `criticar(md, { ppm = 150 })` → `{ linea, desde, hasta, regla: 'anuncia'|'resumen'|'tiempo'|'posicion'|'cta', mensaje }[]`
 *   (nunca reescribe; `desde/hasta` son desplazamientos en el .md: la interfaz los mapea a su bloque). `secciones(md)` da
 *   los 8 tiempos encontrados con sus palabras.
 * - `guion/alinear.ts`: `alinear(parrafos, segmentos)` → `{ inicio, fin, cobertura }[]` (null si el párrafo no se dijo);
 *   `diferencias(parrafo, textoDicho)` → `{ tipo: 'igual'|'improvisado'|'omitido', texto }[]`; `textoEntre(segmentos, a, b)`;
 *   transcripts: `parsearTranscriptIntel(md)`, `parsearSrt`, `parsearTranscriptJson`, `segmentosDe(nombre, contenido)`.
 *   Párrafos del guion = `textoLimpio(md).split('\n\n')` (la voz del dueño).
 * - `GET /api/cabina/guion/retencion?video=<id>` → `{ puntos: [{ ratio, retencion }], leidoEn, hasta? }` | `{ error: 'sin dato' }`.
 *   Retención sobre el guion: `ratio × duración` = segundo; con `alinear` se sabe qué párrafo sonaba.
 * - `GET /api/cabina/guion/transcript?video=<id>` → `{ video, fuente, segmentos }` | `{ error: 'sin dato' }`.
 * - Ensayo: `POST /api/cabina/guion/ensayo?ruta=<guion.md>&ext=m4a&fin=1` con el audio CRUDO como cuerpo (no FormData).
 *   Más de 20 MB: por trozos de ≤ 20 MB (el proxy corta cuerpos > 25 MB): el primero sin `fin` → `{ subida, recibidos }`;
 *   los siguientes `?ruta=&subida=<nombre>&offset=<recibidos>`; el último con `fin=1` → `{ audio, estado: 'transcribiendo' }`.
 *   Tope 200 MB. Sondear `GET /api/cabina/guion/ensayo?audio=<audio>` → `{ estado: 'transcribiendo'|'listo'|'error'|'sin transcripcion', segmentos? }`.
 * - `GET /api/cabina/guion/cita?q=` (3 a 200 caracteres) → `{ citas: [{ texto, fuente: 'ruta#línea', fecha }] }` (diario y
 *   estrellas, textual, máx. 10; 423 en directo).
 * - `GET /api/cabina/guion/dato?id=<consulta del BI>&ventana=7|30|90` → `{ valor, unidad, moneda?, como: 'total'|'ultimo', ventana,
 *   consulta, fuente, fecha, hasta }` | `{ error: 'sin dato' }` (simulado o sin días medidos también es «sin dato»).
 */
