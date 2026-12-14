/**
 * El clasificador de «Ver tu cerebro › Campos» (6 dic 2026). Daniel: «dele gas de una vez… sorpréndeme». Cada memoria se
 * engancha a 1 o 2 de los campos del conocimiento (`.claude/memory/user/campos-del-conocimiento.json`, que aquí solo se lee).
 *
 * Método (lexico-v1), elegido a propósito sobre un modelo:
 *  · Léxico ponderado por campo: raíces en español (sin acentos) y algunas frases, con peso 0.5 a 3. Una raíz de ≥ 4 letras
 *    cuenta toda palabra que empiece con ella («psicolog» → psicología, psicológico); las cortas (ia, llm, mrr) son exactas.
 *  · Cuatro secciones con distinto peso: nombre del archivo ×2 (los slugs de Daniel son descriptivos), título ×3,
 *    descripción curada del índice ×2 y cuerpo ×1 (primeros 8,000 caracteres). Repetir un término rinde log₂, no lineal.
 *  · Gana el campo con más puntaje; el segundo entra si llega al 45 % del primero. Sin señal (< 2 puntos) la memoria va al
 *    campo de respaldo (Computación e IA: este cerebro habla sobre todo de su propia máquina) y queda marcada «porDefecto».
 *  · Un campo nuevo del JSON sin léxico propio se reconoce por las palabras de su nombre: el cerebro no se rompe si Daniel
 *    agrega uno.
 * Por qué no un modelo: es determinista (la misma memoria cae siempre en el mismo campo), corre en milisegundos al abrir
 * la vista, funciona sin red en la edición del alumno y no gasta suscripción ni API de pago. La puerta queda abierta: una
 * entrada con «fijo»: true (a mano o de un clasificador mejor) nunca se vuelve a tocar.
 *
 * Incremental por huella: el servidor guarda `{ hash, campos }` por memoria; al cargar solo se clasifica lo nuevo o lo que
 * cambió (la huella incluye la versión del léxico y la lista de campos: si cambia cualquiera, se reclasifica todo).
 * Puro (sin fs ni crypto): probado en tests/cerebro/campos-clasificar.test.ts.
 */

export const METODO = 'lexico-v1'
export const ESQUEMA_CLASIFICACION = 'arbrain.campos-clasificacion/v1'
export const CAMPO_RESPALDO = 'computacion-ia'
const MINIMO = 2
const SEGUNDO = 0.45
const CUERPO_MAX = 8_000

/** término → peso. Raíz (≥ 4 letras, prefijo), palabra corta exacta o frase (con espacio, substring). Sin acentos. */
type Lexico = Record<string, number>

export const LEXICO: Record<string, Lexico> = {
  marketing: {
    marketing: 3, oferta: 2, ofertas: 2, embudo: 3, funnel: 3, lead: 2, leads: 2, 'lead magnet': 3, copy: 2, copywrit: 3, vsl: 3,
    miniatur: 2, thumbnail: 2, youtube: 2, canal: 1, contenido: 1.5, audiencia: 1.5, posicionam: 3, marca: 1, lanzamient: 2,
    masterclass: 2, webinar: 2, anuncio: 1.5, ads: 2, ctr: 2, retencion: 1.5, venta: 1.5, ventas: 1.5, vender: 1.5, vendible: 2,
    cierre: 1, closer: 2, garantia: 2, hormozi: 2, brunson: 2, cta: 2, conversion: 1.5, suscriptor: 1.5, gancho: 2, hook: 2,
    guion: 1.5, video: 1, videos: 1, titulo: 1, titulos: 1, adquisicion: 2, outbound: 2, 'en frio': 2, prospect: 2,
    'alto ticket': 2, 'bajo ticket': 2, promesa: 1, testimoni: 2, 'caso de exito': 2, nate: 1, iman: 1, seo: 2, manychat: 2,
    instagram: 1.5, tiktok: 1.5, shorts: 1.5, viral: 1,
  },
  'psicologia-consumidor': {
    consumidor: 3, comprador: 3, 'voz del cliente': 3, objecion: 3, deseo: 2, deseos: 2, dolor: 1.5, dolores: 1.5, avatar: 2,
    'buyers remorse': 3, remordimiento: 2, persuasi: 3, sesgo: 2, sesgos: 2, cialdini: 3, 'prueba social': 3, escasez: 2,
    urgencia: 1.5, aspiraci: 2, compra: 1.5, compras: 1, comprar: 1, cliente: 1, clientes: 1, 'cliente ideal': 3,
    psicografic: 3, confianza: 1, emocion: 1, motivaci: 1, decision: 0.5, encaje: 1, calificar: 1, 'quien compra': 3,
    necesidad: 1, percepcion: 1.5, valor: 0.5,
  },
  'psicologia-masas': {
    masas: 3, masivo: 2, viralidad: 3, viral: 2, tribu: 3, comunidad: 1.5, movimiento: 1.5, multitud: 3, tendencia: 1.5,
    algoritmo: 2, alcance: 1.5, 'opinion publica': 3, propaganda: 3, bernays: 3, 'le bon': 3, memetic: 3, meme: 2, causa: 1,
    nosotros: 1, seguidores: 2, followers: 2, skool: 1, feed: 1, atencion: 1.5, 'saas factory': 0.5, engagement: 2,
    narrativa: 1, cultura: 1.5, identidad: 1, pertenencia: 3, rituales: 1, vistas: 1, views: 1, impresiones: 1.5,
  },
  mentalidad: {
    mentalidad: 3, habito: 2, habitos: 2, disciplina: 2, enfoque: 1.5, foco: 1.5, rutina: 2, 'monk mode': 3, proposito: 2.5,
    porque: 0.5, impostor: 3, miedo: 2, motivaci: 1.5, resistencia: 2, ansiedad: 3, paralisis: 3, diario: 1.5, meditaci: 2,
    autoimagen: 3, maltz: 3, estoic: 2, presion: 1.5, ego: 2, 'juego infinito': 3, libertad: 1.5, bajon: 3, autoestima: 3,
    creencia: 2, creencias: 2, duda: 1, dudas: 1, pereza: 2, comodidad: 2, valentia: 2, confianza: 0.5, procrastin: 3,
    animo: 2, rumbo: 1, norte: 1, meta: 1, metas: 1, sueno: 0.5, sermon: 1, epifania: 1, ambicion: 2, frustraci: 2,
  },
  cuerpo: {
    cuerpo: 2.5, gym: 3, gimnasio: 3, entrenamient: 2, ejercicio: 2, dormir: 2, sueno: 1.5, nutrici: 3, proteina: 3, ayuno: 3,
    sauna: 3, frio: 1, abs: 2, 'grasa corporal': 3, salud: 2, huberman: 3, attia: 3, outlive: 3, longevidad: 3, comida: 2,
    dieta: 3, macros: 3, cafeina: 3, 'luz solar': 3, respiraci: 2, peso: 1, musculo: 3, cardio: 3, energia: 0.5, vapor: 2,
    suplement: 3, creatina: 3, receta: 2, recetas: 2, menu: 1.5, alcohol: 2, cerebro: 0.3,
    neurocien: 3, cortisol: 2, testosteron: 2, cuadritos: 3, caminata: 2,
  },
  historia: {
    historia: 2, historic: 2.5, imperio: 2, imperios: 2, siglo: 2, roma: 3, romano: 3, revoluci: 2, 'nueva espana': 3,
    conquista: 3, civilizaci: 3, antiguo: 1.5, antigua: 1.5, medieval: 3, renacimiento: 2, biografia: 2, 'segunda guerra': 3,
    napoleon: 3, azteca: 3, mexica: 3, colonial: 2, virreinato: 3, dinastia: 3, faraon: 3, grecia: 3, cartago: 3,
    industrial: 1.5, '1500': 2, historiador: 3, cronica: 2,
  },
  literatura: {
    literatura: 3, libro: 2, libros: 2, novela: 3, lectura: 1.5, capitulo: 2, autor: 1.5, narrativa: 1.5, cuento: 2,
    escritura: 2, escribir: 1, poesia: 3, ficcion: 3, metafora: 2, relato: 2, storytelling: 2, biblioteca: 2, leer: 1,
    pergamino: 1, ensayo: 1.5, prosa: 3, personaje: 1.5, personajes: 1.5, dostoievski: 3, borges: 3, tolkien: 3,
    'millionaire fastlane': 2, resumen: 0.5,
  },
  fisica: {
    fisica: 3, 'velocidad de la luz': 3, cuantic: 3, particula: 3, particulas: 3, termodinam: 3, gravedad: 3, newton: 3,
    einstein: 3, relatividad: 3, atomo: 3, atomos: 3, fuerza: 1, fuerzas: 1, colision: 2, 'limite fisico': 3, entropia: 1.5,
    energia: 1, luz: 0.5, onda: 1.5, ondas: 1.5, electr: 1, magnet: 1.5, friccion: 2, inercia: 2, momento: 0.3, orbita: 1.5,
    cosmos: 2, universo: 1.5, lidar: 1, motor: 0.3,
  },
  quimica: {
    quimic: 3, molecul: 3, 'reaccion quimica': 3, compuesto: 2, elemento: 1, acido: 3, hormona: 3, hormonas: 3,
    enzima: 3, dopamina: 2, serotonina: 3, neurotransmisor: 3, cortisol: 1.5, testosteron: 1.5, metabolit: 3, oxidaci: 3,
    carbono: 3, cafeina: 1, sustancia: 2, sustancias: 2,
  },
  biologia: {
    biolog: 3, celula: 3, celulas: 3, genetic: 3, genoma: 2, evoluci: 2, darwin: 3, organismo: 2.5, adn: 3, especie: 2.5,
    especies: 2.5, neurona: 1, neuronas: 1, 'seleccion natural': 3, homeostasis: 1.5, autopoiesis: 1.5, animal: 2,
    animales: 2, naturaleza: 1.5, vida: 0.5, mitocondri: 3, inflamaci: 2, inmun: 3, bacteria: 3, virus: 2, microbio: 3,
  },
  filosofia: {
    filosof: 3, etica: 2.5, epistemolog: 3, ontolog: 3, nietzsche: 3, platon: 3, aristoteles: 3, kant: 3, socrates: 3,
    existencial: 3, 'sentido de la vida': 3, verdad: 1.5, 'primeros principios': 3, conocimiento: 1.5, virtud: 2.5,
    estoic: 2, seneca: 3, marco: 0.5, 'marco aurelio': 3, dialectic: 3, razon: 1, logica: 1.5, moral: 2, wittgenstein: 3,
    popper: 3, kuhn: 3, schopenhauer: 3, camus: 3, sartre: 3, cinco: 0.2, 'cinco preguntas': 3, realidad: 1, polimata: 2,
    'mapa del mundo': 1.5, paradigma: 2, cosmovision: 3,
  },
  metafisica: {
    metafisic: 3, conciencia: 2.5, consciencia: 3, alma: 3, existencia: 2, espiritual: 2.5,
    epifania: 2, universo: 1.5, mente: 1.5, 'que existe': 3, singularidad: 1.5, trascend: 2.5, ego: 0.5, yo: 0.2,
    simulacion: 0.5, misterio: 2, sentido: 1, infinito: 1, despertar: 1, meditaci: 1, qualia: 3,
  },
  religion: {
    religion: 3, religios: 3, dios: 3, dioses: 3, mito: 3, mitos: 3, mitolog: 3, biblia: 3, jesus: 2.5, iglesia: 3,
    sagrado: 3, fe: 1.5, budism: 3, cristian: 3, catolic: 3, islam: 3, judaism: 3, oracion: 2, templo: 2.5, profeta: 3,
    campbell: 2, 'viaje del heroe': 3, heroe: 1, culto: 2, creyente: 3,
  },
  economia: {
    economi: 3, dinero: 2, ingreso: 2, ingresos: 2, mrr: 3, finanza: 3, precio: 1.5, precios: 1.5, cobro: 2, cobros: 2,
    pago: 1.5, pagos: 1.5, polar: 2, factura: 2, gasto: 2, gastos: 2, ahorro: 2, inversion: 2, invertir: 2, runway: 3,
    margen: 2, ganancia: 2, costo: 1.5, costos: 1.5, presupuesto: 2, usd: 2, mxn: 2, pesos: 1, dolares: 2, mercado: 1.5,
    competencia: 1, microeconomi: 3, 'oferta y demanda': 3, impuesto: 2, iva: 2, balance: 2, patrimonio: 3, churn: 2.5,
    suscripci: 1.5, ltv: 3, cac: 3, roi: 3, facturaci: 3, rentab: 3, 'unit economics': 3, capital: 2, deuda: 2.5,
    'estado de cuenta': 3, banco: 2, tarjeta: 1.5, reembolso: 1.5, '100k': 2, ticket: 1, cohorte: 0.5, ventas: 0.5,
  },
  geopolitica: {
    geopolit: 3, guerra: 2.5, guerras: 2.5, 'estados unidos': 2, china: 2.5, rusia: 3, ucrania: 3, paises: 1.5, pais: 1,
    visa: 2.5, migraci: 2, arancel: 3, militar: 3, nacion: 2, naciones: 2, potencia: 1.5, trump: 2, taiwan: 3, israel: 3,
    europa: 1, mundial: 1, 'macro del mundo': 3, imperio: 0.5, conflicto: 2, sancion: 2.5, crueldad: 2, ejercito: 3,
    soberania: 1, 'orden mundial': 3, frontera: 1.5, chip: 1, chips: 1.5, nvidia: 1,
  },
  derecho: {
    derecho: 2, ley: 2.5, leyes: 2.5, legal: 3, contrato: 3, contratos: 3, licencia: 2.5, apache: 2, terminos: 2,
    privacidad: 2.5, 'datos personales': 3, juridic: 3, abogado: 3, acuerdo: 1.5, cumplimiento: 2, gdpr: 3,
    copyright: 3, 'derechos de autor': 3, sat: 1.5, fiscal: 2.5, demanda: 1, tos: 1, 'aviso de privacidad': 3,
    reembolsos: 1, estafa: 2, fraude: 2.5, denuncia: 3, propiedad: 1.5, patente: 3,
  },
  politica: {
    politic: 3, ideolog: 3, socialism: 3, capitalism: 3, comunism: 3, liberal: 2, libertari: 3,
    democraci: 3, eleccion: 2.5, elecciones: 3, presidente: 2.5, partido: 2, gobierno: 2, gobernar: 0.5, poder: 1,
    estado: 0.3, populism: 3, autoritar: 3, dictadura: 3, marx: 3, hayek: 3, milei: 3, sheinbaum: 3, amlo: 3,
    regulaci: 1.5, impuestos: 1, 'automatizar la economia': 1,
  },
  'computacion-ia': {
    codigo: 2, script: 2, scripts: 2, cron: 2.5, crons: 2.5, api: 2, deploy: 2.5, commit: 2, typescript: 3, nextjs: 3,
    supabase: 2, servidor: 2, claude: 2, opus: 2, sonnet: 2, haiku: 1.5, llm: 3, llms: 3, agente: 1.5,
    agentes: 1.5, subagente: 2, subagentes: 2, prompt: 2, prompts: 2, token: 1.5, tokens: 1.5, webview: 3, tauri: 3,
    rust: 3, git: 2, worktree: 3, build: 2, bug: 2, test: 1.5, tests: 1.5, launchd: 3, mcp: 3, skill: 1, skills: 1,
    ia: 1.5, ai: 1, modelo: 1, modelos: 1, gpt: 2, openai: 2, anthropic: 2, codex: 2, python: 3, sql: 2.5, base: 0.3,
    vps: 2.5, docker: 3, tunel: 2, hook: 0.5, hooks: 1.5, harness: 2.5, chromium: 2.5, playwright: 3, frontend: 3,
    backend: 3, react: 2.5, componente: 2, render: 1.5, pixel: 1, canvas: 1.5, app: 1, sqlite: 3, json: 1.5,
    endpoint: 3, daemon: 3, macbook: 1, studio: 0.5, mini: 0.3, gpu: 3, 'machine learning': 3, 'redes neuronales': 2,
    dataset: 3, entrenar: 2, inferencia: 3, automatiz: 1.5, grafo: 1.5, 'computer use': 3, extension: 1.5,
    navegador: 1.5, tts: 2, whisper: 2, terminal: 2, cli: 2.5, npm: 3, node: 1.5, swift: 3, compil: 2.5, rsi: 2,
  },
  cibernetica: {
    cibernetic: 3, beer: 3, vsm: 3, 'sistema viable': 3, ashby: 3, variedad: 2, homeostasis: 2.5, retroaliment: 3,
    'lazo cerrado': 3, lazo: 1.5, regulador: 2.5, entropia: 2, actuador: 2.5, sensor: 1.5, sensores: 1.5, algedon: 3,
    wiener: 3, autopoiesis: 2.5, recursi: 1.5, timonel: 3, kybernetes: 3, gobernar: 1.5, 'segundo orden': 3,
    'von foerster': 3, conant: 3, atenuar: 2.5, amplificar: 1.5, atenuador: 3, 'meta menos realidad': 3, error: 0.5,
    sistemas: 1, 'sistema 1': 2, 'sistema 3': 2, 'sistema 4': 2, 'sistema 5': 2, posiwid: 3, termostato: 3,
    organo: 1, organos: 1, 'corazon de la empresa': 3, deng: 1, estaciones: 1, goodhart: 2,
  },
  matematicas: {
    matematic: 3, estadistic: 3, probabil: 3, regresion: 3, ecuacion: 3, algebra: 3, derivada: 3, integral: 2,
    vector: 2.5, vectores: 2.5, matriz: 2.5, distribucion: 1.5, varianza: 3, correlaci: 2.5, percentil: 3, mediana: 3,
    promedio: 1.5, exponencial: 2, logaritm: 3, geometr: 3, backprop: 3, gradiente: 3, tensor: 3, bayes: 3,
    'interes compuesto': 2, porcentaje: 1, curva: 1, modelo: 0.3, 'scaling laws': 2, optimizaci: 1.5, funcion: 0.5,
    'ley de potencia': 3, pareto: 2, muestra: 1, significan: 2,
  },
}

/** Quita acentos y pasa a minúsculas: el léxico y el texto se comparan igual. */
export function normalizar(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

const PALABRA = /[a-z0-9ñ_./]+/g

interface LexicoCompilado {
  /** raíz ≥ 4 letras: índice por sus primeras 4 letras */
  raices: Map<string, { raiz: string; campo: string; peso: number }[]>
  exactas: Map<string, { campo: string; peso: number }[]>
  frases: { frase: string; campo: string; peso: number }[]
}

/** Compila el léxico para los campos dados; un campo sin léxico propio toma las palabras de su nombre. */
export function compilarLexico(campos: readonly { id: string; nombre: string }[], lexico = LEXICO): LexicoCompilado {
  const out: LexicoCompilado = { raices: new Map(), exactas: new Map(), frases: [] }
  for (const c of campos) {
    const propio: Lexico = lexico[c.id] ?? Object.fromEntries(
      normalizar(c.nombre).split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 4).map((w) => [w.slice(0, Math.max(4, w.length - 2)), 3]),
    )
    for (const [termino, peso] of Object.entries(propio)) {
      const t = normalizar(termino)
      if (t.includes(' ')) out.frases.push({ frase: t, campo: c.id, peso })
      else if (t.length >= 4) {
        const k = t.slice(0, 4)
        out.raices.set(k, [...(out.raices.get(k) ?? []), { raiz: t, campo: c.id, peso }])
      } else out.exactas.set(t, [...(out.exactas.get(t) ?? []), { campo: c.id, peso }])
    }
  }
  return out
}

/** Puntaje crudo de un texto por campo: cada término rinde peso × (1 + log₂ veces). */
function puntuarTexto(texto: string, lx: LexicoCompilado, factor: number, acc: Map<string, number>) {
  if (!texto) return
  const t = normalizar(texto)
  const veces = new Map<string, { campo: string; peso: number; n: number }>()
  const sumar = (clave: string, campo: string, peso: number) => {
    const v = veces.get(clave)
    if (v) v.n++
    else veces.set(clave, { campo, peso, n: 1 })
  }
  for (const m of t.matchAll(PALABRA)) {
    // «computacion-ia.md» o «arbrain/src»: también cuentan sus piezas
    for (const w of m[0].split(/[./_]+/).filter(Boolean)) {
      for (const e of lx.exactas.get(w) ?? []) sumar(`${e.campo}=${w}`, e.campo, e.peso)
      if (w.length >= 4) for (const r of lx.raices.get(w.slice(0, 4)) ?? []) if (w.startsWith(r.raiz)) sumar(`${r.campo}^${r.raiz}`, r.campo, r.peso)
    }
  }
  for (const f of lx.frases) {
    let i = t.indexOf(f.frase), n = 0
    while (i !== -1 && n < 8) { n++; i = t.indexOf(f.frase, i + f.frase.length) }
    if (n) veces.set(`${f.campo}"${f.frase}`, { campo: f.campo, peso: f.peso, n })
  }
  for (const v of veces.values()) acc.set(v.campo, (acc.get(v.campo) ?? 0) + v.peso * (1 + Math.log2(v.n)) * factor)
}

export interface EntradaMemoria {
  id: string
  titulo: string
  descripcion?: string | null
  contenido: string
}

export interface Clasificacion {
  campos: string[]
  /** Los tres mejores puntajes (redondeados): para auditar por qué cayó donde cayó. */
  puntajes: Record<string, number>
  porDefecto?: boolean
}

/** Engancha una memoria a 1–2 campos. `campos` son los ids vivos del JSON (el respaldo solo si existe). */
export function clasificar(m: EntradaMemoria, lx: LexicoCompilado, campos: readonly string[]): Clasificacion {
  const acc = new Map<string, number>()
  const archivo = m.id.split('/').pop()!.replace(/\.md$/, '').replace(/-\d{4}-\d{2}(-\d{2})?.*$/, '').replace(/-/g, ' ')
  puntuarTexto(archivo, lx, 2, acc)
  puntuarTexto(m.titulo, lx, 3, acc)
  puntuarTexto(m.descripcion ?? '', lx, 2, acc)
  puntuarTexto(m.contenido.slice(0, CUERPO_MAX), lx, 1, acc)
  const vivos = new Set(campos)
  const orden = [...acc.entries()].filter(([c, p]) => vivos.has(c) && p > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const puntajes = Object.fromEntries(orden.slice(0, 3).map(([c, p]) => [c, Math.round(p * 10) / 10]))
  if (!orden.length || orden[0][1] < MINIMO) {
    const respaldo = vivos.has(CAMPO_RESPALDO) ? CAMPO_RESPALDO : campos[0]
    return { campos: respaldo ? [respaldo] : [], puntajes, porDefecto: true }
  }
  const elegidos = [orden[0][0]]
  if (orden[1] && orden[1][1] >= orden[0][1] * SEGUNDO && orden[1][1] >= MINIMO) elegidos.push(orden[1][0])
  return { campos: elegidos, puntajes }
}

// ── El archivo generado ────────────────────────────────────────────────────────────────────────────────────────────

export interface EntradaArchivo extends Clasificacion {
  hash: string
  /** Fijada a mano (o por un clasificador mejor): el generador no la vuelve a tocar mientras sus campos existan. */
  fijo?: boolean
}

export interface ArchivoClasificacion {
  esquema: string
  metodo: string
  generado: string
  nota: string
  memorias: Record<string, EntradaArchivo>
}

export const NOTA_ARCHIVO =
  'Generado por Ver tu cerebro › Campos (arbrain/src/features/cerebro/campos/clasificar.ts). Es caché derivada: borrarlo solo cuesta reclasificar. ' +
  'Para fijar una memoria a mano, edita sus «campos» y pon «fijo»: true; el generador no la vuelve a tocar.'

/** La huella que decide si una memoria se reclasifica: contenido + versión del método + lista de campos. El hash lo pone el servidor. */
export const materialHuella = (m: EntradaMemoria, campos: readonly string[]) =>
  `${METODO}\u0000${[...campos].sort().join(',')}\u0000${m.titulo}\u0000${m.descripcion ?? ''}\u0000${m.contenido}`

/** Lee con tolerancia el archivo previo (o nada). Lo que no tenga forma se descarta: se reclasifica. */
export function leerArchivo(x: unknown): Record<string, EntradaArchivo> {
  if (!x || typeof x !== 'object' || (x as ArchivoClasificacion).esquema !== ESQUEMA_CLASIFICACION) return {}
  const mem = (x as ArchivoClasificacion).memorias
  if (!mem || typeof mem !== 'object') return {}
  const out: Record<string, EntradaArchivo> = {}
  for (const [id, e] of Object.entries(mem)) {
    if (!e || typeof e !== 'object' || typeof e.hash !== 'string' || !Array.isArray(e.campos)) continue
    out[id] = { hash: e.hash, campos: e.campos.filter((c): c is string => typeof c === 'string'), puntajes: e.puntajes ?? {}, ...(e.porDefecto ? { porDefecto: true } : {}), ...(e.fijo ? { fijo: true } : {}) }
  }
  return out
}

export interface Resumen { total: number; nuevas: number; cambiadas: number; conservadas: number; fijas: number; borradas: number; porDefecto: number }

/**
 * La pasada incremental: conserva lo que no cambió (misma huella) y lo fijado; clasifica lo nuevo o cambiado; olvida lo
 * que ya no existe. `hashDe` lo pone quien llama (sha1 en el servidor). Devuelve el archivo nuevo y si hay que escribirlo.
 */
export function reclasificar(
  previo: Record<string, EntradaArchivo>,
  memorias: readonly EntradaMemoria[],
  campos: readonly { id: string; nombre: string }[],
  hashDe: (material: string) => string,
  ahora = new Date().toISOString(),
): { archivo: ArchivoClasificacion; resumen: Resumen; cambio: boolean } {
  const ids = campos.map((c) => c.id)
  const vivos = new Set(ids)
  const lx = compilarLexico(campos)
  const r: Resumen = { total: memorias.length, nuevas: 0, cambiadas: 0, conservadas: 0, fijas: 0, borradas: 0, porDefecto: 0 }
  const memoriasOut: Record<string, EntradaArchivo> = {}
  let fijaMovida = false
  for (const m of memorias) {
    const hash = hashDe(materialHuella(m, ids))
    const antes = previo[m.id]
    let e: EntradaArchivo
    if (antes?.fijo && antes.campos.some((c) => vivos.has(c))) {
      e = { ...antes, campos: antes.campos.filter((c) => vivos.has(c)).slice(0, 2), hash }
      if (antes.hash !== hash) fijaMovida = true
      r.fijas++
    } else if (antes && antes.hash === hash && antes.campos.length && antes.campos.every((c) => vivos.has(c))) {
      e = antes
      r.conservadas++
    } else {
      e = { hash, ...clasificar(m, lx, ids) }
      if (antes) r.cambiadas++
      else r.nuevas++
    }
    if (e.porDefecto) r.porDefecto++
    memoriasOut[m.id] = e
  }
  const presentes = new Set(memorias.map((m) => m.id))
  r.borradas = Object.keys(previo).filter((id) => !presentes.has(id)).length
  const cambio = r.nuevas + r.cambiadas + r.borradas > 0 || fijaMovida
  return {
    archivo: { esquema: ESQUEMA_CLASIFICACION, metodo: METODO, generado: ahora, nota: NOTA_ARCHIVO, memorias: memoriasOut },
    resumen: r,
    cambio,
  }
}
