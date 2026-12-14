// Correcciones declaradas sobre las fuentes del planeta (nodo DATOS ronda 2, 2 dic 2026). Cada una dice qué traía la
// fuente, qué dice ahora y en qué se apoya (URL y fecha de consulta). Las aplica `descargar.mjs`; las prueba
// `verificar.mjs`; la tabla humana está en docs/builds/2026-12-02-modelo-del-mundo/nodos/datos2/CORRECCIONES.md.
//
// La clase que se buscó: CShapes 2.0 dibuja a veces la frontera FINAL (la de un armisticio o un tratado) desde que
// nace la entidad, aunque esa línea no existía todavía. Aquí se corrige lo que se pudo probar con fuente y geometría
// del propio CShapes; lo que no, queda en `PENDIENTES` con su motivo y una nota visible en el polígono.
import * as G from './geometria.mjs'

const CONSULTADO = '2026-12-02'
const wiki = (titulo, ruta, cita) => ({ titulo: `Wikipedia (en): ${titulo}`, url: `https://en.wikipedia.org/wiki/${ruta}`, consultado: CONSULTADO, cita })

// ---------------------------------------------------------------------------------------------------------------
// Fronteras históricas (CShapes 2.0)
// ---------------------------------------------------------------------------------------------------------------

export const CORRECCIONES_HISTORIA = [
  {
    id: 'corea-paralelo-38',
    region: 'Asia oriental',
    ventana: ['1945-08-15', '1953-07-26'],
    operacion: { tipo: 'partir_por_paralelo', norte: 731, sur: 732, lat: 38 },
    antes: 'CShapes 2.0 dibuja la línea de demarcación militar del armisticio (27 jul 1953) desde el 15 ago 1945: Kaesong y la península de Ongjin salen en Corea del Norte y la costa este entre el paralelo 38 y la DMZ en Corea del Sur.',
    despues: 'Del 15 ago 1945 al 26 jul 1953 la frontera entre las dos zonas (desde 1948, los dos estados) es el paralelo 38 N: Kaesong y Ongjin son del Sur; Sokcho y la costa este al norte del paralelo, del Norte. Desde el 27 jul 1953, la línea de demarcación de CShapes.',
    tolerancia: 'el corte es exactamente lat = 38.000°; los vértices de CShapes van redondeados a 0.001° (≈ 110 m)',
    fuentes: [
      wiki('38th parallel north', '38th_parallel_north', '«the 38th parallel was established as the boundary between Soviet and American occupation zones» · «formed the border between North and South Korea prior to the Korean War» · tras el armisticio del 27 jul 1953 «a new line was established to separate North Korea and South Korea»'),
      wiki('Kaesong', 'Kaesong', '«Between 1945 and 1950, Kaesong was under American, and later South Korean, control.» · «the 1953 Korean Armistice Agreement left the city under North Korean control»'),
      wiki('Ongjin Peninsula', 'Ongjin_Peninsula', '«lies below the 38th parallel, and was therefore in the Southern zone» · «The Armistice Line at the end of the Korean War left Ongjin County in North Korea»'),
      wiki('Korean Armistice Agreement', 'Korean_Armistice_Agreement', '«The armistice was signed on 27 July 1953» · «The armistice established the Military Demarcation Line (MDL) and the DMZ»'),
    ],
  },
  {
    id: 'vietnam-ginebra-1954',
    region: 'Asia oriental',
    ventana: ['1954-05-01', '1954-07-20'],
    operacion: { tipo: 'unir', gwcodes: [816, 817], en: 815, tipo_entidad: 'estado' },
    antes: 'CShapes 2.0 parte Vietnam en el paralelo 17 desde el 1 may 1954 (fecha de inicio de los dos estados en el sistema de Gleditsch y Ward), así que el 1 jul 1954 ya sale partido.',
    despues: 'La línea de demarcación del paralelo 17 nace con los acuerdos de Ginebra, firmados la mañana del 21 jul 1954. Del 1 may al 20 jul 1954 Vietnam se dibuja sin partir (Estado de Vietnam y República Democrática de Vietnam en guerra); desde el 21 jul, partido.',
    fuentes: [
      wiki('1954 Geneva Conference', '1954_Geneva_Conference', '«were in fact signed on the morning of 21 July» · «a "military demarcation line" running approximately along the 17th Parallel»'),
    ],
  },
  {
    id: 'petsamo-1918-1920',
    region: 'Europa del Este',
    ventana: ['1917-12-06', '1920-12-30'],
    operacion: { tipo: 'transferir', de: 375, a: 365, region: 'petsamo' },
    antes: 'CShapes 2.0 pone Petsamo en Finlandia desde la independencia (6 dic 1917): proyecta hacia atrás el Tratado de Tartu.',
    despues: 'Petsamo pasa a Finlandia con el Tratado de Tartu (firmado el 14 oct 1920, en vigor el 31 dic 1920). Antes, las dos expediciones finlandesas (1918 y 1920) fracasaron y el área fue rusa (blancos y británicos, luego soviéticos).',
    fuentes: [
      wiki('Treaty of Tartu (Russian–Finnish)', 'Treaty_of_Tartu_(Russian%E2%80%93Finnish)', '«signed on 14 October 1920» · en vigor «31 December 1920» · «Finland additionally received Petsamo, with its ice-free harbour on the Arctic Ocean»'),
      wiki('Petsamo expeditions', 'Petsamo_expeditions', '«Although both expeditions were unsuccessful, Petsamo was handed over by Russia to Finland in the 1920 Treaty of Tartu.»'),
    ],
  },
  {
    id: 'petsamo-1940-1944',
    region: 'Europa del Este',
    ventana: ['1940-03-12', '1944-09-18'],
    operacion: { tipo: 'transferir', de: 365, a: 375, region: 'petsamo' },
    antes: 'CShapes 2.0 pasa Petsamo a la URSS el 12 mar 1940 (Paz de Moscú): proyecta hacia atrás el armisticio de 1944.',
    despues: 'La Paz de Moscú (12 mar 1940) dejó Petsamo en Finlandia; lo cedió el Armisticio de Moscú del 19 sep 1944. Del 12 mar 1940 al 18 sep 1944 Petsamo es finlandés.',
    fuentes: [
      wiki('Moscow Peace Treaty', 'Moscow_Peace_Treaty', 'firmado el 12 mar 1940; Petsamo «remained in Finnish hands according to the treaty»'),
      wiki('Moscow Armistice', 'Moscow_Armistice', 'firmado el 19 sep 1944; «The new armistice also handed all of Petsamo to the Soviet Union.»'),
      wiki('Petsamo Province', 'Petsamo_Province', 'la URSS «returned the area to Finland after the Moscow peace agreement of 1940»'),
    ],
  },
  {
    id: 'kinmen-matsu-1949',
    region: 'Asia oriental',
    ventana: ['1949-12-08', '2019-12-31'],
    // Cajas ajustadas a las islas (todos sus vértices adentro): Gran Kinmen + Lieyu, y el grupo de Matsu (Nangan,
    // Beigan, Juguang, Dongyin). Xiamen (118.06–118.20 E) queda fuera de la primera caja.
    operacion: { tipo: 'mover_islas', de: 710, a: 713, cajas: [[118.195, 24.37, 118.52, 24.53], [119.88, 25.92, 120.53, 26.42]] },
    antes: 'CShapes 2.0 deja Kinmen (Quemoy) y Matsu dentro de la República Popular China.',
    despues: 'Desde la retirada a Taiwán (CShapes la fecha el 8 dic 1949) Kinmen y Matsu quedan con la República de China, como en Natural Earth hoy.',
    fuentes: [
      wiki('Matsu Islands', 'Matsu_Islands', '«The KMT retreated from mainland China to Taiwan at the end of 1949, but retained some of the offshore parts of Lienchiang County (namely, the Matsu Islands), and also most of Kinmen County (Quemoy).»'),
      wiki('Kinmen', 'Kinmen', 'Batalla de Guningtou, 25 oct 1949: «ROC forces successfully defended the island»'),
    ],
  },
]

/** Regiones derivadas de la propia geometría de CShapes (sin dibujos a mano). */
export const REGIONES = {
  // Lo que Finlandia perdió entre su polígono de 1917–1940 y el de 1940 en adelante, al norte de 68.5° N: Petsamo
  // (≈ 10 750 km²; la provincia histórica tenía ≈ 10 500). CShapes nunca incluyó la parte finlandesa de Rybachi.
  petsamo: { tipo: 'diferencia', gwcode: 375, fecha_con: '1939-07-01', fecha_sin: '1941-07-01', centroide_norte_de: 68.5 },
}

/** Notas visibles por polígono (no cambian geometría): guerras en curso y líneas que CShapes proyecta sin poder corregir. */
export const NOTAS_HISTORIA = [
  { id: 'corea-guerra', gwcodes: [731, 732], ventana: ['1950-06-25', '1953-07-26'], texto: 'Guerra de Corea desde el 25 jun 1950 (Seúl cayó el 28 jun): el frente no es la frontera; se dibuja la de jure, el paralelo 38, hasta el armisticio del 27 jul 1953.', fuente: 'https://en.wikipedia.org/wiki/Korean_War' },
  { id: 'corea-paralelo-38', gwcodes: [731, 732], ventana: ['1945-08-15', '1950-06-24'], texto: 'Frontera en el paralelo 38 (corrección declarada sobre CShapes: Kaesong y Ongjin son del Sur).', fuente: 'https://en.wikipedia.org/wiki/38th_parallel_north' },
  { id: 'vietnam-rdv', gwcodes: [815], ventana: ['1945-09-02', '1954-07-20'], texto: 'La República Democrática de Vietnam (Hồ Chí Minh), proclamada el 2 sep 1945, disputaba este territorio: guerra de Indochina de dic 1946 a jul 1954.', fuente: 'https://en.wikipedia.org/wiki/First_Indochina_War' },
  { id: 'israel-1948', gwcodes: [666, 6511, 6631], ventana: ['1948-05-14', '1949-07-20'], texto: 'Guerra árabe-israelí de 1948: CShapes dibuja ya las líneas de los armisticios de 1949 (Línea Verde); el 1 jul 1948 el frente era otro y no había frontera de jure.', fuente: 'https://en.wikipedia.org/wiki/1949_Armistice_Agreements' },
  { id: 'cachemira-1948', gwcodes: [7506, 7708], ventana: ['1947-08-15', '1949-01-04'], texto: 'Guerra indo-pakistaní de 1947–1948: CShapes divide Cachemira por la línea de alto el fuego (1 ene 1949, Acuerdo de Karachi del 27 jul 1949); el 15 ago 1947 era un solo principado y el 1 jul 1948 el frente era otro.', fuente: 'https://en.wikipedia.org/wiki/Karachi_Agreement' },
  { id: 'hatay', gwcodes: [640, 652], ventana: ['1920-04-26', '1939-06-28'], texto: 'CShapes pone el sanjak de Alejandreta (Hatay) en Turquía desde 1920; fue del mandato francés de Siria hasta 1938–1939 (anexión turca, 29 jun 1939). Sin corregir: falta una geometría con fuente de la línea de Ankara de 1921.', fuente: 'https://en.wikipedia.org/wiki/Hatay_State' },
  { id: 'israel-1967', gwcodes: [666], ventana: ['1967-06-10', '2019-12-31'], texto: 'Desde 1967 CShapes incluye en Israel los territorios bajo su control de hecho (Cisjordania, Gaza y el Golán; el Sinaí hasta 1979). Natural Earth hoy separa Palestina.', fuente: 'https://icr.ethz.ch/data/cshapes/' },
  { id: 'segunda-guerra', gwcodes: [290, 315, 305], ventana: ['1938-03-13', '1945-05-07'], texto: 'CShapes conserva la frontera de preguerra durante la ocupación alemana (y soviética en Polonia); los cambios de la guerra no se dibujan.', fuente: 'https://icr.ethz.ch/data/cshapes/' },
  { id: 'viena-1940', gwcodes: [360, 310], ventana: ['1940-08-30', '1944-09-12'], texto: 'CShapes no dibuja el Segundo Arbitraje de Viena: el norte de Transilvania fue húngaro del 30 ago 1940 a 1944.', fuente: 'https://en.wikipedia.org/wiki/Second_Vienna_Award' },
]

/** Lo que se encontró de la misma clase y NO se corrigió (motivo). Va a CORRECCIONES.md y al índice. */
export const PENDIENTES = [
  { id: 'israel-1948', region: 'Medio Oriente', que: 'Israel, Gaza y Cisjordania el 1 jul 1948 llevan las líneas de los armisticios de 1949.', motivo: 'No había frontera de jure y el frente cambió durante toda la guerra: no hay una geometría abierta con fuente para el 1 jul 1948. Queda con nota visible.' },
  { id: 'cachemira-1948', region: 'Asia del Sur', que: 'Cachemira el 1 jul 1948 partida por la línea de alto el fuego de 1949.', motivo: 'El frente de julio de 1948 no tiene geometría abierta con fuente. Queda con nota visible.' },
  { id: 'hatay', region: 'Medio Oriente', que: 'Hatay (sanjak de Alejandreta) dentro de Turquía de 1920 a 1939; era del mandato francés de Siria.', motivo: 'La provincia actual de Hatay no coincide con el sanjak (ganó distritos después de 1939) y la línea del Tratado de Ankara (1921) solo se describe en texto («al sur de Payas, en dirección de Meidan Ekbis»). Sin una geometría verificable se prefirió no inventarla. Queda con nota visible.' },
  { id: 'rybachi', region: 'Europa del Este', que: 'La parte finlandesa de la península de Rybachi (1920–1940) no está en el polígono de Finlandia de CShapes.', motivo: 'CShapes no la trae en ningún año; dibujarla exige una línea del Tratado de Tartu que no tengo con geometría.' },
  { id: 'viena-1940', region: 'Europa del Este', que: 'El norte de Transilvania (húngaro 1940–1944) y las anexiones del Eje en la Segunda Guerra Mundial.', motivo: 'Convención de CShapes (fronteras reconocidas, no ocupaciones); corregirlo cambia el criterio del conjunto. Queda con nota visible.' },
]

// ---------------------------------------------------------------------------------------------------------------
// Nombres de hoy (Natural Earth 5.1.2 trae nombres vencidos). Se respetan los exónimos españoles consagrados
// (Pekín, Bombay, Calcuta, Kiev, Rangún…): solo se cambian nombres oficiales que el propio país cambió.
// ---------------------------------------------------------------------------------------------------------------

export const CIUDADES_RENOMBRADAS = [
  { nombre_ne: 'Nur-Sultan', pais_a3: 'KAZ', nombre_es: 'Astana', nombre_en: 'Astana', antes: 'Nur-Sultán', desde: '2022-09', fuente: wiki('Astana', 'Astana', '«In September 2022, President Kassym-Jomart Tokayev signed a constitutional amendment to revert to the name Astana.»') },
  { nombre_ne: 'Allahabad', pais_a3: 'IND', nombre_es: 'Prayagraj', nombre_en: 'Prayagraj', antes: 'Allahabad', desde: '2018-10-16', fuente: wiki('Prayagraj', 'Prayagraj', '«From 16 October 2018 it is officially renamed as Prayagraj.»') },
  { nombre_ne: 'Aurangabad', pais_a3: 'IND', region: 'Maharashtra', nombre_es: 'Chhatrapati Sambhajinagar', nombre_en: 'Chhatrapati Sambhajinagar', antes: 'Aurangabad (Maharashtra)', desde: '2023-02-23', fuente: wiki('Chhatrapati Sambhajinagar', 'Chhatrapati_Sambhajinagar', '«On 23 February 2023 the Indian Ministry of Home Affairs approved the proposal to rename Aurangabad.»') },
  { nombre_ne: 'Ahmednagar', pais_a3: 'IND', nombre_es: 'Ahilyanagar', nombre_en: 'Ahilyanagar', antes: 'Ahmednagar', desde: '2024-10-08', fuente: wiki('Ahilyanagar', 'Ahilyanagar', 'aprobado por el gabinete de Maharashtra el 13 mar 2024; publicado en la gaceta el 8 oct 2024') },
  { nombre_ne: 'Port Elizabeth', pais_a3: 'ZAF', nombre_es: 'Gqeberha', nombre_en: 'Gqeberha', antes: 'Puerto Elizabeth', desde: '2021-02-23', fuente: wiki('Gqeberha', 'Gqeberha', '«The city\'s name change was officially gazetted on 23 February 2021.»') },
  { nombre_ne: 'Uitenhage', pais_a3: 'ZAF', nombre_es: 'Kariega', nombre_en: 'Kariega', antes: 'Uitenhage', desde: '2021-02-23', fuente: wiki('Kariega', 'Kariega', 'el ministro «approved and gazetted the decision to rename Uitenhage to Kariega» (23 feb 2021)') },
]

/** Nombres en español de rasgos físicos que Natural Earth deja en inglés (exónimo español establecido). */
export const FISICO_ES = { Grenada: 'Granada' }

/** Ciudad de Natural Earth con su nombre vigente (y el anterior, para que «Nur-Sultán» siga encontrándose). */
export function renombrarCiudad(p) {
  const r = CIUDADES_RENOMBRADAS.find(c => (c.nombre_ne === p.nombre || c.nombre_ne === p.nombre_en) && c.pais_a3 === p.pais_a3 && (!c.region || c.region === p.region))
  if (!r) return p
  return { ...p, nombre_es: r.nombre_es, nombre_en: r.nombre_en, nombre_anterior: r.antes, renombrada: { desde: r.desde, fuente: r.fuente.url } }
}

/**
 * Rótulos de países (no es un hecho, es oficio de atlas): Natural Earth hace aparecer el nombre de Puerto Rico
 * (min_label 3) antes que el de Haití (4) y la República Dominicana (4.5), y por eso La Española se veía sin nombre
 * junto a un Puerto Rico rotulado. Regla: un estado soberano nunca se rotula más tarde que una dependencia de su misma
 * subregión con menos población. El valor original queda en `min_etiqueta_ne`. Devuelve { paises, cambios }.
 */
export function etiquetasSoberanas(paises) {
  const cambios = []
  const deps = paises.filter(p => p.tipo === 'dependencia' && Number.isFinite(p.min_etiqueta))
  const out = paises.map(p => {
    if (p.tipo !== 'estado' || !Number.isFinite(p.min_etiqueta)) return p
    const antes = deps.filter(d => d.subregion === p.subregion && (d.poblacion ?? 0) <= (p.poblacion ?? 0) && d.min_etiqueta < p.min_etiqueta)
    if (!antes.length) return p
    const nuevo = Math.min(...antes.map(d => d.min_etiqueta))
    cambios.push(`${p.nombre_es}: ${p.min_etiqueta} → ${nuevo} (por ${antes.map(d => d.nombre_es).join(', ')})`)
    return { ...p, min_etiqueta: nuevo, min_etiqueta_ne: p.min_etiqueta }
  })
  return { paises: out, cambios }
}

// ---------------------------------------------------------------------------------------------------------------
// Aplicación (pura): rasgos { geometry, p: props de CShapes, desde, hasta } → rasgos corregidos + informe
// ---------------------------------------------------------------------------------------------------------------

const DIA = 86400000
const masDias = (f, n) => new Date(Date.parse(`${f}T00:00:00Z`) + n * DIA).toISOString().slice(0, 10)
const gw = r => r.p.gwcode
const solapa = (r, [a, b]) => r.desde <= b && r.hasta >= a

/** Parte cada rasgo en las fechas de corte (cada fecha abre un tramo nuevo). */
export function partirEnFechas(rasgos, fechas) {
  const out = []
  for (const r of rasgos) {
    const dentro = [...new Set(fechas)].filter(f => f > r.desde && f <= r.hasta).sort()
    let desde = r.desde
    for (const f of dentro) { out.push({ ...r, desde, hasta: masDias(f, -1) }); desde = f }
    out.push({ ...r, desde })
  }
  return out
}

/** Rasgo vigente de `codigo` el día `fecha` (o undefined). */
export const vigente = (rasgos, codigo, fecha) => rasgos.find(r => gw(r) === codigo && r.desde <= fecha && fecha <= r.hasta)

/** Calcula una región declarada en REGIONES contra los rasgos SIN corregir. */
export function calcularRegion(rasgos, def) {
  if (def.tipo !== 'diferencia') throw new Error(`región desconocida: ${def.tipo}`)
  const con = vigente(rasgos, def.gwcode, def.fecha_con), sin = vigente(rasgos, def.gwcode, def.fecha_sin)
  if (!con || !sin) throw new Error(`región ${def.gwcode}: falta el rasgo de ${def.fecha_con} o de ${def.fecha_sin}`)
  const d = G.diferencia(con.geometry, sin.geometry)
  return G.piezas(d, q => (G.centroide(q)?.[1] ?? -90) > def.centroide_norte_de)
}

const marcar = (r, id, extra = {}) => ({ ...r, ...extra, correcciones: [...(r.correcciones ?? []), id] })

/**
 * Aplica las correcciones en orden. Devuelve { rasgos, informe: [{ id, tramos, detalle }] }. Lanza si una operación
 * geométrica no cuadra (la unión no cancela bordes, la región no está dentro de quien la cede, etc.): mejor fallar que
 * publicar una frontera rota.
 */
export function aplicarCorrecciones(rasgos, correcciones = CORRECCIONES_HISTORIA, regiones = REGIONES) {
  const cacheRegion = new Map()
  const region = nombre => {
    if (!cacheRegion.has(nombre)) cacheRegion.set(nombre, calcularRegion(rasgos, regiones[nombre]))
    return cacheRegion.get(nombre)
  }
  const informe = []
  let actuales = rasgos
  for (const c of correcciones) {
    const op = c.operacion
    const [w0, w1] = c.ventana
    const codigos = op.tipo === 'unir' ? op.gwcodes : op.tipo === 'partir_por_paralelo' ? [op.norte, op.sur] : [op.de, op.a]
    const afectados = actuales.filter(r => codigos.includes(gw(r)) && solapa(r, c.ventana))
    if (!afectados.length) throw new Error(`${c.id}: ningún rasgo de ${codigos.join('/')} en ${w0}…${w1}`)
    const fechas = [w0, masDias(w1, 1), ...afectados.flatMap(r => [r.desde, masDias(r.hasta, 1)])]
    const resto = actuales.filter(r => !afectados.includes(r))
    const partidos = partirEnFechas(afectados, fechas)
    const fuera = partidos.filter(r => r.hasta < w0 || r.desde > w1)
    const dentro = partidos.filter(r => r.desde >= w0 && r.hasta <= w1)
    const tramos = [...new Set(dentro.map(r => r.desde))].sort()
    const nuevos = []
    const detalle = []
    for (const t of tramos) {
      const del = codigo => dentro.find(r => r.desde === t && gw(r) === codigo)
      if (op.tipo === 'partir_por_paralelo') {
        const n = del(op.norte), s = del(op.sur)
        if (!n || !s) { nuevos.push(...[n, s].filter(Boolean)); continue }
        const u = G.armar([...G.aristas(n.geometry), ...G.aristas(s.geometry)])
        if (!u.canceladas || u.sueltas) throw new Error(`${c.id} ${t}: la unión no comparte borde (canceladas ${u.canceladas}, sueltas ${u.sueltas})`)
        const { menor, mayor } = G.partirPorLinea(u.geometria, 'lat', op.lat)
        nuevos.push(marcar(n, c.id, { geometry: mayor }), marcar(s, c.id, { geometry: menor }))
        detalle.push(`${t}…${n.hasta}: ${Math.round(G.areaAproximada(mayor))} km² al norte y ${Math.round(G.areaAproximada(menor))} km² al sur del paralelo ${op.lat}`)
      } else if (op.tipo === 'unir') {
        const partes = op.gwcodes.map(del).filter(Boolean)
        if (partes.length < 2) { nuevos.push(...partes); continue }
        const u = G.armar(partes.flatMap(r => G.aristas(r.geometry)))
        if (!u.canceladas || u.sueltas) throw new Error(`${c.id} ${t}: la unión no comparte borde`)
        const base = [...rasgos].filter(r => gw(r) === op.en && r.hasta < t).sort((a, b) => (a.hasta < b.hasta ? 1 : -1))[0]
        nuevos.push(marcar({ ...(base ?? partes[0]), p: { ...(base ?? partes[0]).p, gwcode: op.en }, desde: t, hasta: partes[0].hasta, geometry: u.geometria }, c.id, { tipo_forzado: op.tipo_entidad }))
        detalle.push(`${t}…${partes[0].hasta}: ${op.gwcodes.join('+')} → un solo ${op.en} (${Math.round(G.areaAproximada(u.geometria))} km²)`)
      } else if (op.tipo === 'transferir') {
        const de = del(op.de), a = del(op.a), R = region(op.region)
        if (!de || !a) { nuevos.push(...[de, a].filter(Boolean)); continue }
        const dRes = G.armar([...G.aristas(de.geometry), ...G.aristas(R, true)])
        const aRes = G.armar([...G.aristas(a.geometry), ...G.aristas(R)])
        const aR = G.areaAproximada(R), antesDe = G.areaAproximada(de.geometry), despDe = G.areaAproximada(dRes.geometria)
        const antesA = G.areaAproximada(a.geometry), despA = G.areaAproximada(aRes.geometria)
        // La región debe salir de uno y entrar al otro: las áreas tienen que cuadrar (±2 % de la región).
        if (dRes.sueltas || aRes.sueltas || Math.abs(antesDe - despDe - aR) > 0.02 * aR || Math.abs(despA - antesA - aR) > 0.02 * aR)
          throw new Error(`${c.id} ${t}: la transferencia no cuadra (región ${aR | 0} km²; ${op.de}: ${antesDe | 0}→${despDe | 0}; ${op.a}: ${antesA | 0}→${despA | 0})`)
        nuevos.push(marcar(de, c.id, { geometry: dRes.geometria }), marcar(a, c.id, { geometry: aRes.geometria }))
        detalle.push(`${t}…${de.hasta}: ${Math.round(aR)} km² de ${op.de} a ${op.a}`)
      } else if (op.tipo === 'mover_islas') {
        const de = del(op.de), a = del(op.a)
        if (!de || !a) { nuevos.push(...[de, a].filter(Boolean)); continue }
        const { islas, resto: queda } = G.separarIslas(de.geometry, op.cajas)
        if (!islas) throw new Error(`${c.id} ${t}: no encontré islas dentro de las cajas`)
        nuevos.push(marcar(de, c.id, { geometry: queda }), marcar(a, c.id, { geometry: G.aGeometria([...G.poligonosDe(a.geometry), ...G.poligonosDe(islas)]) }))
        detalle.push(`${t}…${de.hasta}: ${G.poligonosDe(islas).length} islas (${Math.round(G.areaAproximada(islas))} km²) de ${op.de} a ${op.a}`)
      } else throw new Error(`${c.id}: operación desconocida ${op.tipo}`)
    }
    // Los tramos partidos fuera de la ventana conservan su geometría; los de dentro sin pareja también.
    actuales = [...resto, ...fuera, ...nuevos].sort((x, y) => gw(x) - gw(y) || (x.desde < y.desde ? -1 : x.desde > y.desde ? 1 : 0))
    informe.push({ id: c.id, tramos: tramos.length, detalle })
  }
  return { rasgos: actuales, informe }
}

/** Notas vigentes para un polígono (gwcode) en una fecha de corte. */
export const notasDe = (codigo, fecha, notas = NOTAS_HISTORIA) =>
  notas.filter(n => n.gwcodes.includes(codigo) && n.ventana[0] <= fecha && fecha <= n.ventana[1])
