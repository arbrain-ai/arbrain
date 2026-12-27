/**
 * Edición de Arbrain (empaquetado para alumnos, 11 oct 2026; docs/builds/empaquetado-2026-10-11/MAPA-WEB.md).
 *
 * Una sola llave: `ARBRAIN_EDICION=cliente`.
 *   - Servidor: la app de escritorio la fija al lanzar Next (se lee en tiempo de ejecución).
 *   - Navegador: `next.config.ts` la hornea como `NEXT_PUBLIC_ARBRAIN_EDICION` al construir.
 * Basta cualquiera de las dos para estar en cliente (falla del lado seguro). Sin ninguna (la instalación de Daniel),
 * todo funciona como siempre.
 *
 * Marcador del repo (carril O, red team A3, 11 oct 2026): la copia del alumno trae `arbrain/EDICION` con `cliente`
 * (lo escribe el generador; el repo de Daniel no lo tiene). En Node, al cargar este módulo, si no hay `ARBRAIN_EDICION`
 * explícita y el marcador existe en la carpeta de trabajo (`EDICION` o `arbrain/EDICION`), se fija
 * `process.env.ARBRAIN_EDICION=cliente`: `npm run dev`, `next start` o un script sobre esta copia nacen cliente sin
 * variables. `next.config.ts` hace lo mismo al construir y hornea el resultado. Un `env` sintético (pruebas) no se toca.
 * Prioridad: variable explícita > marcador > Daniel.
 *
 * Módulo puro (sin imports de node:*): lo importan el proxy, rutas, componentes y tests. El disco se consulta solo
 * con `process.getBuiltinModule` (Node); en el navegador o un runtime sin él, no hace nada.
 */

/** Valor de un marcador de edición: la primera línea que no es comentario (`#`) ni vacía, en minúsculas. */
export function valorMarcador(texto: string): string {
  const linea = texto.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'))
  return (linea ?? '').toLowerCase()
}

/** Rutas del marcador, relativas a la carpeta de trabajo de Next (`arbrain/`) o a la raíz de la copia. */
export const RUTAS_MARCADOR = ['EDICION', 'arbrain/EDICION'] as const

type FsMinimo = { readFileSync(ruta: string, cod: 'utf8'): string }

/** ¿El marcador de la copia dice `cliente`? Solo en Node; en otro runtime, false. `dir` y `fs` son para pruebas. */
export function marcadorCliente(dir?: string, fs?: FsMinimo): boolean {
  try {
    const p = typeof process === 'undefined' ? undefined : process
    const disco = fs ?? (p?.getBuiltinModule?.('node:fs') as FsMinimo | undefined)
    const base = dir ?? (typeof p?.cwd === 'function' ? p.cwd() : '')
    if (!disco || !base) return false
    return RUTAS_MARCADOR.some((r) => {
      try { return valorMarcador(disco.readFileSync(`${base}/${r}`, 'utf8')) === 'cliente' } catch { return false }
    })
  } catch {
    return false
  }
}

/** Sin `ARBRAIN_EDICION` explícita y con marcador `cliente`, la fija en `env`. Devuelve si la fijó. */
export function aplicarMarcador(env: Record<string, string | undefined> = process.env, dir?: string, fs?: FsMinimo): boolean {
  if ((env.ARBRAIN_EDICION ?? '').trim()) return false
  if (!marcadorCliente(dir, fs)) return false
  env.ARBRAIN_EDICION = 'cliente'
  return true
}

if (typeof process !== 'undefined' && typeof process.getBuiltinModule === 'function') aplicarMarcador()

/** Horneado al construir. Referencia literal para que Next la reemplace en el bundle del navegador. */
const EDICION_HORNEADA = (process.env.NEXT_PUBLIC_ARBRAIN_EDICION ?? '').trim().toLowerCase()

export function esEdicionCliente(env: Record<string, string | undefined> = process.env): boolean {
  if (EDICION_HORNEADA === 'cliente') return true
  return (env.ARBRAIN_EDICION ?? '').trim().toLowerCase() === 'cliente'
}

/**
 * Cuando el daemon no responde: en la instalación de Daniel es su Studio; en la del alumno es su propia Arbrain (la
 * edición cliente nunca nombra el Studio, 29 oct 2026).
 */
export function sinRespuestaDelServidor(cliente = esEdicionCliente()): string {
  return cliente ? 'Tu Arbrain no respondió.' : 'El Studio no respondió.'
}

/** Identidad de la persona en su propia instalación: no es Daniel ni nadie con datos reales. */
export const CORREO_LOCAL_CLIENTE = 'tu@arbrain.local'
export const NOMBRE_LOCAL_CLIENTE = 'Tú'

// ── Lista blanca de la edición cliente ────────────────────────────────────────────────────────────────────────────

/**
 * Páginas que existen en cliente. Lo demás de la app redirige a `/chat`. `/pantalla` (1 nov 2026): la pantalla virtual
 * del servidor, solo para mirar (sin pantalla virtual, la página lo dice y no pide nada al daemon). `/finanzas` (26 nov
 * 2026): en cliente pinta las finanzas DEL ALUMNO (features/finanzas-alumno), nunca la sección de Daniel; sus subpáginas
 * (`/finanzas/cobros`, Polar) quedan fuera (PAGINAS_CLIENTE_EXCLUIDAS).
 */
export const PAGINAS_CLIENTE = ['/chat', '/lienzo', '/calendar', '/panel', '/settings', '/bienvenida', '/sin-sesion', '/pantalla', '/negocio', '/estrategia', '/bi', '/extensiones', '/finanzas'] as const
/** Subpáginas de una página permitida que aun así no existen en cliente. */
export const PAGINAS_CLIENTE_EXCLUIDAS = ['/finanzas/cobros'] as const

/**
 * APIs que existen en cliente (prefijos exactos de segmento). Lo demás responde 404 desde el proxy: el negocio de
 * Daniel (finanzas, salud, Polar, comunidad, contenido…) y todo lo que solo tiene sentido en su Studio.
 */
export const APIS_CLIENTE = [
  // Chat con su Levy (daemon local + base local).
  '/api/chat/stream', '/api/chat/live', '/api/chat/turn', '/api/chat/interrupt', '/api/chat/answer', '/api/chat/ack',
  '/api/chat/active', '/api/chat/sessions', '/api/chat/complete', '/api/chat/commands', '/api/chat/model',
  '/api/chat/models', '/api/chat/modelos', '/api/chat/modelos-catalogo', '/api/chat/selection', '/api/chat/efforts',
  '/api/chat/limits', '/api/chat/title', '/api/chat/preferencia-motor', '/api/chat/despertadores',
  // Selector de modelos al estilo T3 (11 dic 2026; v0.2.32): reemplazó al selector anterior, así que sin esta línea el alumno
  // no podía elegir modelo. SU daemon ya filtra las fuentes de la edición cliente (proveedores/registro.ts).
  '/api/chat/proveedores',
  // Notas de voz desde el «+» (11 dic 2026; v0.2.32): la ruta ya transcribe por SU daemon con su llave de Groq y guarda
  // en su carpeta de datos (features/chat/server/audio-adjunto.ts); el proxy la cerraba con 404.
  '/api/chat/audio',
  // Quitar o editar un mensaje con fotos que espera en el servidor a que Levy termine (1 nov 2026).
  '/api/chat/inyeccion',
  // Ver y deshacer (v0.2.13): «Deshacer desde aquí» y Rehacer sobre el checkpoint de archivos de SU daemon; y los botones
  // de la meta (/goal) del hilo. La prueba real en modo alumno del 28 oct los encontró en 404.
  '/api/chat/deshacer', '/api/chat/meta',
  // Dictado (21 oct 2026): con la llave de Groq del alumno, que vive solo en su daemon. «Escuchar» (v0.2.10): con su
  // llave de LemonFox, `/api/chat/tts` pide el audio a SU daemon; sin ella responde 503 y suena la mejor voz del sistema.
  '/api/chat/transcribe', '/api/chat/tts',
  // Adjuntos del chat (v0.2.6, un fundador: «el servidor la rechazó (código 404…)»): subir y leer, en la carpeta de datos de
  // la web y no en Supabase (lib/adjuntos-locales.ts). Ambas piden sesión.
  '/api/storage/upload', '/api/storage/adjunto',
  // Archivos que Levy genera, abiertos y descargados desde el chat (29 oct 2026, T6): `?ruta=` firma con sesión; `/f/…` sirve
  // solo con la firma (lib/archivos-chat-server.ts), porque lo abre el navegador del sistema o Safari en el teléfono.
  '/api/chat/archivo',
  // Panel y Taller sobre su daemon y su workspace.
  '/api/cabina/memoria', '/api/cabina/contexto', '/api/cabina/archivos', '/api/cabina/explorador',
  '/api/cabina/documento', '/api/cabina/archivero', '/api/cabina/panel', '/api/cabina/panel-ajustes',
  '/api/cabina/panel-terminal', '/api/cabina/terminal',
  // Conversación nueva fijada que abre su Levy (31 oct 2026): la llama SU daemon con su token, no el navegador.
  '/api/cabina/conversacion',
  // Orquestar las que ya existen (6 nov 2026; abierta aquí en la v0.2.24): listar, renombrar, fijar y desfijar, también
  // desde SU daemon con su token. Sin esta línea el proxy respondía 404 y la herramienta `conversacion` fallaba.
  '/api/cabina/conversaciones',
  // Taller › Agentes (29 oct 2026, fundador en Windows: «El Studio no respondió · No disponible en esta edición»): SUS
  // subagentes (Agent del SDK, bajo su guardia) y la salida de cada uno, de solo lectura. Su daemon responde con su propio
  // registro (server/src/cabina/trabajos-cliente.ts), nunca el motor, los servidores ni los servicios del Studio.
  '/api/cabina/trabajos', '/api/cabina/salida',
  // Lienzo local.
  '/api/canvas',
  // Calendario local (21 oct 2026): objetivos, eventos y tareas sobre archivos de su cerebro (lib/planning/local.ts).
  // `/api/planning/crons` queda fuera (APIS_CLIENTE_EXCLUIDAS): es el scheduler de la instalación original.
  '/api/planning',
  // Hábitos locales (21 oct 2026): Calendario › Día, sobre .claude/plan/habitos.json (lib/sistema/habitos-local.ts).
  // `/api/sistema/inteligencia` queda fuera (APIS_CLIENTE_EXCLUIDAS).
  '/api/sistema',
  // Seguridad y primer arranque.
  '/api/manos', '/api/desktop', '/api/local-first/desktop-session', '/api/version', '/api/primer-arranque',
  '/api/confirmaciones', '/api/monitoreo', '/api/local-image', '/api/llaves',
  // Botón Play (v0.2.13): las reglas de «Permitir siempre», visibles y revocables en Ajustes › Permisos y seguridad.
  '/api/permisos',
  // Conectar con arbrain.ai (puente de seguimiento, 21 oct 2026): opcional, con token del alumno.
  '/api/progreso',
  // Seguridad del alumno (12 oct 2026): «Lo que hizo Levy», «Pausar todo», carpetas abiertas y tope de gasto.
  '/api/seguridad',
  // Resiliencia (12 oct 2026): «Preparando respuesta» consulta la salud del chat para explicar una espera larga.
  '/api/salud/chat',
  // Tu cerebro en el teléfono (23 oct 2026): estado, encender/apagar y códigos de entrada (scripts/servidor/telefono.mjs).
  '/api/telefono',
  // Sin Tailscale (3 nov 2026): tu Levy en el teléfono por el relay de Arbrain (scripts/servidor/conectar.mjs).
  '/api/conectar',
  // Modo espejo (5 nov 2026): Ajustes › Máquinas dice si tus conversaciones están en tus dos máquinas (solo lectura).
  '/api/espejo/conversaciones',
  // Mi marca (29 oct 2026): colores, logo y nombre del dueño desde `mi-marca/` (lib/mi-marca.ts).
  '/api/mi-marca',
  // Rutinas (T8, 29 oct 2026): Taller › Rutinas sobre el scheduler de SU daemon (lib/rutinas-cliente.ts). Distinta de
  // `/api/planning/crons`, que sigue fuera: esa lee el Studio y el historial en Supabase.
  '/api/rutinas',
  // Loops de negocio (3 nov 2026, detrás de ARBRAIN_LOOPS=1 en SU daemon; lib/loops.ts) y la bandeja de decisiones
  // (autonomía v2): su ruta ya tenía la rama del alumno (cookie de la app + secreto de confirmar al decidir), pero el
  // proxy la cerraba con 404 y la excepción de un loop no se podía decidir en la app del alumno.
  '/api/loops', '/api/decisiones',
  // Llave segura (24 nov 2026): la tarjeta de `pedir_llave` manda la llave a SU daemon, que la escribe en el .env del proyecto.
  '/api/llave-segura',
  // Tu primer día (5 nov 2026, encendido en la edición del alumno, ARBRAIN_PRIMER_DIA=0 lo apaga; features/primer-dia): el avance de los cinco
  // pasos leído de SU cerebro y SU daemon. Apagado responde { activo: false } y no cambia nada.
  '/api/primer-dia',
  // Cola por memoria (5 nov 2026; la v0.2.24 la abre aquí: sin esta línea el proxy respondía 404 y el bloque del Taller
  // nunca aparecía): Taller › Agentes › En cola por memoria sobre SU daemon (server/src/cliente/cola-memoria.ts).
  '/api/taller/cola-memoria',
  // Computadora (T16, 29 oct 2026): Taller › Computadora sobre SU daemon (lib/computadora-cliente.ts): memoria, disco,
  // procesador, reposo y cerrar apps. Distinta de `/api/cabina/servidores` (el Studio de Daniel), que sigue fuera.
  '/api/computadora',
  // «Esta pantalla tuvo un problema» y el hilo del chat que no se pintó (30 oct 2026): la línea va a SU carpeta de datos
  // (`<datos web>/logs`, rueda-log.ts › dirLogs), no a Supabase. Sin ellas, sus caídas no dejaban rastro para diagnosticarlas.
  '/api/error-pantalla', '/api/chat/hilo-error',
  // Bitácora del lector (31 oct 2026): primer audio, fallas y cambios de voz del alumno, a SU carpeta de datos.
  '/api/chat/lector-log',
  // Tu negocio y Business Intelligence (8 nov 2026, Daniel: «este mismo sistema les compartiré a mis alumnos»): el kit que el
  // alumno instala a su primer cliente, como motor vacío. Leen SU cerebro (embudo.json, voz-del-cliente.json, bi.json y
  // bi-fuentes.json en `.claude/memory/project/mi-negocio/`) y las fuentes que él conecte; nunca las del autor
  // (features/bi/servidor.ts: el catálogo del autor no viaja). `ARBRAIN_PANEL_NEGOCIO=0` los apaga.
  '/api/negocio', '/api/bi',
  // Avisos de Levy en tu teléfono (v0.2.18, un fundador con iPhone): suscribir este dispositivo y la prueba, con la
  // sesión del dueño; `send`, solo con el token de SU daemon (avisosAlumno.ts). Sin la campana del negocio original.
  '/api/notifications/subscribe', '/api/notifications/prueba', '/api/notifications/send',
  // Ajustes › Idioma (13 nov 2026): Español o English para la interfaz, las fechas, el agente y la voz (lib/idioma-servidor.ts).
  '/api/idioma',
  '/api/voz-idiomas',
  // Ajustes › Google. El proxy exige sesión y la ruta comprueba método, origen y cuerpo para cada operación.
  '/api/google/estado', '/api/google/conectar', '/api/google/cancelar', '/api/google/probar',
  '/api/google/credencial', '/api/google/desconectar',
  // Taller › Memoria › «Ver tu cerebro» (16 nov 2026, un fundador en Windows: «El servidor respondió 404»): el grafo y el
  // panel de cada neurona, de solo lectura, sobre SU cerebro (`ARBRAIN_HOME`, features/cerebro/server/graph.ts). La
  // síntesis (`/api/cerebro/synthesize`) sigue fuera: llama al CLI de Claude del equipo; la pantalla no ofrece el botón.
  '/api/cerebro/graph', '/api/cerebro/node',
  // «Ver tu cerebro › Campos» (6 dic 2026): sus campos del conocimiento y a cuáles se engancha cada memoria, sobre SU
  // cerebro. Sin su campos-del-conocimiento.json la vista lo dice en una frase (features/cerebro/server/campos.ts).
  '/api/cerebro/campos',
  // Extensiones (21 nov 2026, SPEC docs/builds/extensiones-2026-11-20): la tienda la resuelve SU daemon (catálogo curado,
  // instalar en su cerebro, sus tareas) y los paneles se sirven aislados por URL firmada (`/api/extensiones/crudo`).
  '/api/extensiones',
  // Finanzas del alumno (26 nov 2026, Daniel para Rumbo: «lo unico que debe hacer es subir sus estado de cuenta cada mes»):
  // el espejo por mes de SU cerebro (`.claude/memory/project/mi-rumbo/finanzas/`) y subir sus estados. `/api/finanzas`
  // (Polar y Finance OS de la instalación original) sigue fuera.
  '/api/mis-finanzas',
] as const

function coincidePrefijo(ruta: string, prefijo: string) {
  return ruta === prefijo || ruta.startsWith(`${prefijo}/`)
}

/** Subrutas de un prefijo permitido que aun así no existen en cliente. */
export const APIS_CLIENTE_EXCLUIDAS = ['/api/planning/crons', '/api/sistema/inteligencia'] as const

export function apiPermitidaEnCliente(ruta: string): boolean {
  if (APIS_CLIENTE_EXCLUIDAS.some((p) => coincidePrefijo(ruta, p))) return false
  return APIS_CLIENTE.some((p) => coincidePrefijo(ruta, p))
}

export function paginaPermitidaEnCliente(ruta: string): boolean {
  if (ruta === '/') return true
  if (PAGINAS_CLIENTE_EXCLUIDAS.some((p) => coincidePrefijo(ruta, p))) return false
  return PAGINAS_CLIENTE.some((p) => coincidePrefijo(ruta, p))
}

/**
 * Secciones del «+» del panel que existen en cliente. Calendario (21 oct 2026) lee su pluma local
 * (lib/planning/local.ts); Google Calendar se conecta después como otra fuente. Tareas pide Todoist (conectar después);
 * salud, contenido, equipo, reporte y centro son de Daniel. Tu negocio, Estrategia y Business Intelligence (8 nov 2026)
 * viajan como motor vacío: el pulso y las gráficas leen el cerebro y las fuentes del dueño. Finanzas (26 nov 2026) viaja
 * como la del alumno: sus meses cerrados y sus estados de cuenta (features/finanzas-alumno), nunca la de Daniel.
 */
export const SECCIONES_PANEL_CLIENTE = ['calendario', 'lienzo', 'negocio', 'estrategia', 'bi', 'finanzas', 'explorador', 'extensiones', 'taller'] as const

export function seccionPanelPermitida(id: string, cliente = esEdicionCliente()): boolean {
  return !cliente || (SECCIONES_PANEL_CLIENTE as readonly string[]).includes(id)
}

/** Vistas del panel (las que Levy puede abrir con `mostrar`) que existen en cliente. */
export const VISTAS_CLIENTE = ['calendario', 'objetivos', 'lienzo', 'explorador', 'documento', 'memoria', 'negocio', 'estrategia', 'bi', 'finanzas', 'extensiones'] as const

export function vistaPermitidaEnCliente(vista: string, cliente = esEdicionCliente()): boolean {
  return !cliente || (VISTAS_CLIENTE as readonly string[]).includes(vista)
}
