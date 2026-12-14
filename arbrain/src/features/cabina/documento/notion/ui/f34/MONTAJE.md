# Montaje de las piezas f34 (fases 3 y 4) en el editor

Nada de f34 cambia el .md salvo Propiedades (por `frontmatter-props`), «Traer al texto» del Ensayo y `/cita` y `/dato`, siempre con el clic del dueño.

## 1. Estado nuevo en `EditorNotion.tsx`
- `md`: el .md actual. Se actualiza en el mismo rebote que ya recalcula `cifras` (`mdActual()`). Lo usan Critico, Retencion, Ensayo, Teleprompter y Enlaces.
- `fm`: copia de `cargado.current.frontmatter` para pintar Propiedades.
- `masF34`: `'teleprompter' | 'retencion' | 'ensayo' | null`. `dialogo`: `IdComandoGuion | null`.
- Prop nueva `abrir?: (ruta: string) => void`. `Documento.tsx` la arma con el mismo `MostrarInput` (`{ vista: 'documento', ruta }`) con que el panel ya muestra un documento.

## 2. Extensiones de TipTap, en este orden
1. `const wiki = useBuscadorWikilinks()` (de `f34/Enlaces`) se llama ANTES de `useEditor`, porque no necesita el editor.
2. En el `useState` de `extensiones`: `[...nucleo.extensiones(opciones), extensionSlash(puente), extensionBuscar, extensionBloqueActual, extensionAtajos(puente), extensionRevision(puenteRevision), wiki.extension, ...extensionesF34, Placeholder…]`.
   - `extensionesF34` sale de `f34/extensiones` y trae `[extensionCapas, extensionPlegado]`. Sin `extensionCapas`, `ponerCapa` no hace nada.
   - `wiki.extension` va antes que Placeholder. Usa `[[` y no choca con «/» (otra `pluginKey`).
3. Después de `useEditor`: `useCapaWikilinks({ editor, ruta, texto: md, abrir: abrir ?? (() => {}) })`.

## 3. Dónde va cada pieza (props y su origen)
| Pieza | Lugar | Props |
|---|---|---|
| `Propiedades` | dentro de `.marco`, antes de `<EditorContent>` | `frontmatter={fm}`, `soloLectura={conflicto}`, `onCambiar={n => { cargado.current = { ...cargado.current, frontmatter: n }; setFm(n); cambios.current++; rebote.current.programar(); setProgramado(true) }}`. `guardar` ya re-emite `cargado.frontmatter`. |
| `EnlacesEntrantes` | dentro de `.marco`, después de `<EditorContent>` | `ruta`, `abrir`, `refresco={base.current}` |
| `wiki.menu` | junto a `<MenuSlash>` (va por portal) | ninguna |
| Plegado | ya es extensión | menú «Más»: «Plegar todo» o «Desplegar todo» con `plegarTodo(editor, !hayPlegado(editor))` (de `f34/plegado`) |
| `Exportar` | barra: portal en `ranura`, igual que «Sugerencias» | `ruta`, `hoja={() => hoja.current}` (el ref `hoja` ya existe) |
| `Critico` | barra: portal en `ranura`, solo si `secciones(md).length > 0` (guion) | `editor`, `texto={md}`, `ppm` (de `usePpm`) |
| `Teleprompter` | menú «Más» → `masF34 = 'teleprompter'` | `texto={md}`, `cerrar={() => setMasF34(null)}` |
| `Retencion` | menú «Más» → panel arriba de `.cuerpo` (antes del aviso de conflicto) | `editor`, `texto={md}`, `cerrar`. Al desmontarse quita sus marcas: dejarlo montado mientras se quieran ver. |
| `Ensayo` | menú «Más» → mismo hueco que Retencion | `editor`, `ruta`, `texto={md}`, `cerrar` |
| `Dividido` / `BotonDividir` | en `Documento.tsx`, envolviendo `<EditorNotion>`. El botón va en `.acciones`, antes de Historial. | `lado` y `setLado` en el estado de Documento. `texto` = el `texto` del disco que ya tiene Documento (`doc.texto`). |
| `DialogoGuion` | con `dialogo` puesto | `tipo={dialogo}`, `editor`, `insertarMd={m => insertarNodos(editor, nucleo.fragmento(m, opciones))}`, `cerrar={() => setDialogo(null)}` |

El menú «Más» no existe todavía. Va en la barra como un botón con un menú (mismo patrón que `Exportar`) y junta Teleprompter, Retención, Ensayo, Plegar todo y, a 390 px, Exportar.

## 4. Menú «/» (`/cita` y `/dato`)
`CATALOGO` está tipado con `BloqueSlash`, que es del núcleo, así que no se toca. En `extensionSlash`, a los items de `filtrarBloques(q)` se les suman al final `comandosGuion(q)` (de `f34/ComandosGuion`, con `nombre`, `ayuda` e `Icono`), con un discriminante (`{ guion: id }`). Al elegir uno se borra el rango «/consulta» y se hace `setDialogo(id)`. La selección se conserva y lo insertado cae donde estaba el «/». `/dato` sin dato no inserta nada y lo dice en el diálogo.

## 5. Márgenes, teléfono e impresión
- El crítico pone su nota en el margen derecho (190 px) desde 1280 px de ventana. Con menos ancho, o en táctil, la nota es un punto al borde que abre una hoja inferior. Si se abre el panel de Sugerencias al lado, conviene apagar el crítico o pasar a modo punto.
- La retención pinta una barra de 3 px a la izquierda del párrafo y su etiqueta en el margen derecho (desde 1280 px).
- En `pointer: coarse` el triángulo de plegar va en línea antes del título, porque el asa ocupa el margen.
- PDF: `imprimirHoja` cuelga de `body` una copia de la hoja, y `@media print` esconde todo lo demás y las capas (`f34.module.css`). WKWebView de escritorio: confirmar que `window.print()` abra el diálogo nativo. Si no, pedir el puente de Tauri.
- Ciclo de imports: `Dividido` importa `VistaDocumento`, y si `Documento.tsx` importa `Dividido`, se cierra el ciclo. Es seguro porque solo se usa al pintar.

## 6. Verificación tras montar
`npx tsc --noEmit`, `npx tsx --test tests/cabina/documento*.test.ts tests/diseno/lenguaje-unificado.test.ts` y un e2e a 390 px y a escritorio: Propiedades edita una línea, `[[` busca, plegar no cambia el hash, teleprompter con espacio, crítico, `/dato` sin dato, y PDF.
