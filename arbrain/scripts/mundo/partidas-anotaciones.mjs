// Anotaciones de las partidas para el globo (2 dic 2026, obra docs/builds/2026-12-02-modelo-del-mundo/etapa-2, nodo
// REPRODUCTOR). Lo que los datos del planeta (Natural Earth 10m) y las partidas de la fase 1 no traen, escrito a mano y
// con su porqué. Todo lo demás sale de los datos: ningún lugar que exista en el gazetteer se anota aquí.
//
//   ACTORES   la sede (una ciudad del gazetteer) y los países que se encienden cuando el jugador mueve.
//   ALIAS     otra forma de escribir un lugar que el gazetteer sí tiene (Abu Dabi → Abu Dhabi).
//   LUGARES   lugares que el gazetteer NO tiene, con su coordenada (grados decimales, redondeada a 0.01°) y su nota.
//   TITULOS   el título de cada partida (lo que la hizo distinta, leído de partidas/resultados.json del laboratorio).

/** Europa/OTAN como bloque (ficha europa-otan.md): la UE de 27 y los aliados europeos de la OTAN. Turquía, Canadá y EE.UU. no:
 *  tienen su propio peso o su propia ficha. */
const UE27 = ['AUT', 'BEL', 'BGR', 'HRV', 'CYP', 'CZE', 'DNK', 'EST', 'FIN', 'FRA', 'DEU', 'GRC', 'HUN', 'IRL', 'ITA', 'LVA', 'LTU', 'LUX', 'MLT', 'NLD', 'POL', 'PRT', 'ROU', 'SVK', 'SVN', 'ESP', 'SWE']

/**
 * Los 11 jugadores de la fase 1 (jugadores/jugadores.json). `sede`: nombre EXACTO de una ciudad del gazetteer (la coordenada
 * sale de ahí, no de aquí). `corto`: como se dice en el globo. `paises`: ISO3 que se encienden.
 */
export const ACTORES = {
  eeuu: { corto: 'EE.UU.', sede: 'Washington D. C.', paises: ['USA'] },
  china: { corto: 'China', sede: 'Pekín', paises: ['CHN'] },
  rusia: { corto: 'Rusia', sede: 'Moscú', paises: ['RUS'] },
  'europa-otan': { corto: 'Europa/OTAN', sede: 'Bruselas', paises: [...UE27, 'GBR', 'NOR', 'ISL', 'ALB', 'MNE', 'MKD'] },
  ucrania: { corto: 'Ucrania', sede: 'Kiev', paises: ['UKR'] },
  iran: { corto: 'Irán', sede: 'Teherán', paises: ['IRN'] },
  // La Knéset y el gobierno sesionan en Jerusalén.
  israel: { corto: 'Israel', sede: 'Jerusalén', paises: ['ISR'] },
  // Cuatro estados (ficha golfo.md); Riad, la mayor de sus capitales, como sede del bloque.
  golfo: { corto: 'Golfo', sede: 'Riad', paises: ['SAU', 'QAT', 'OMN', 'ARE'] },
  taiwan: { corto: 'Taiwán', sede: 'Taipéi', paises: ['TWN'] },
  venezuela: { corto: 'Venezuela', sede: 'Caracas', paises: ['VEN'] },
  cuba: { corto: 'Cuba', sede: 'La Habana', paises: ['CUB'] },
}

/** Otra forma de escribir un lugar que sí está en el gazetteer (normalizado → nombre del gazetteer). */
export const ALIAS = {
  'abu dabi': 'Abu Dhabi',
  'kyiv': 'Kiev',
  'washington': 'Washington D. C.',
  'washington dc': 'Washington D. C.',
  'casa blanca': 'Washington D. C.',
  'vaticano': 'Ciudad del Vaticano',
  'el vaticano': 'Ciudad del Vaticano',
  'santa sede': 'Ciudad del Vaticano',
  'jarkiv': 'Járkov',
  'kharkiv': 'Járkov',
  'crimea': 'península de Crimea',
  // El óblast de Rostov se gobierna desde Rostov del Don (el «Rostov» a secas del gazetteer es otro, en Yaroslavl).
  'oblast de rostov': 'Rostov del Don',
  'region de rostov': 'Rostov del Don',
}

/**
 * Lugares que Natural Earth 10m no trae (ni como ciudad, ni como país, ni como rasgo físico). Coordenada aproximada a 0.01°
 * (el globo no distingue menos de eso a la escala de una partida); cada una dice qué es. Si un nombre de aquí apareciera
 * después en el gazetteer, gana el gazetteer (partidas-lib.mjs › resolverNombre) y esta línea sobra.
 */
export const LUGARES = [
  { nombre: 'Estrecho de Ormuz', alias: ['Ormuz', 'Strait of Hormuz', 'Hormuz'], lon: 56.25, lat: 26.57, tipo: 'estrecho', nota: 'estrecho entre la península de Musandam (Omán) e Irán; Natural Earth no lo rotula' },
  { nombre: 'Kostiantinivka', alias: ['Kostiantynivka', 'Konstantinovka', 'Kostiántynivka'], lon: 37.71, lat: 48.53, tipo: 'ciudad', pais: 'UKR', nota: 'ciudad del óblast de Donetsk (Ucrania); no está en Natural Earth 10m' },
  { nombre: 'Druzhkivka', alias: ['Drujkivka', 'Druzhkovka'], lon: 37.53, lat: 48.62, tipo: 'ciudad', pais: 'UKR', nota: 'ciudad del óblast de Donetsk, al norte de Kostiantinivka' },
  { nombre: 'Pokrovsk (Donetsk)', alias: [], lon: 37.18, lat: 48.28, tipo: 'ciudad', pais: 'UKR', nota: 'la de Donetsk; el «Pokrovsk» de Natural Earth es otro, en Yakutia' },
  { nombre: 'Huliaipole', alias: ['Hulyaipole', 'Guliaipole'], lon: 36.26, lat: 47.66, tipo: 'ciudad', pais: 'UKR', nota: 'ciudad del óblast de Zaporiyia' },
  { nombre: 'Izmaíl', alias: ['Izmail', 'Ismail'], lon: 28.84, lat: 45.35, tipo: 'ciudad', pais: 'UKR', nota: 'puerto ucraniano del Danubio, frente a Rumanía' },
  { nombre: 'Donbás', alias: ['Donbas', 'Dombás'], lon: 38.0, lat: 48.2, tipo: 'region', pais: 'UKR', nota: 'región (óblasts de Donetsk y Lugansk); punto central aproximado' },
  { nombre: 'Doral', alias: ['Trump National Doral'], lon: -80.36, lat: 25.82, tipo: 'ciudad', pais: 'USA', nota: 'ciudad del condado de Miami-Dade, Florida (sede de la G20 de 2026 en las partidas)' },
  { nombre: 'Mar-a-Lago', alias: [], lon: -80.04, lat: 26.68, tipo: 'lugar', pais: 'USA', nota: 'residencia de Trump en Palm Beach, Florida' },
  { nombre: 'Kinmen', alias: ['Quemoy'], lon: 118.37, lat: 24.44, tipo: 'isla', pais: 'TWN', nota: 'islas taiwanesas frente a Xiamen' },
  { nombre: 'Matsu', alias: [], lon: 119.95, lat: 26.16, tipo: 'isla', pais: 'TWN', nota: 'islas taiwanesas frente a Fuzhou' },
  { nombre: 'Penghu', alias: ['Pescadores'], lon: 119.58, lat: 23.57, tipo: 'isla', pais: 'TWN', nota: 'archipiélago taiwanés en el estrecho' },
  { nombre: 'Rafah', alias: [], lon: 34.25, lat: 31.28, tipo: 'ciudad', pais: 'PSE', nota: 'ciudad del sur de la Franja de Gaza' },
  { nombre: 'Franja de Gaza', alias: ['Gaza (franja)'], lon: 34.36, lat: 31.42, tipo: 'region', pais: 'PSE', nota: 'punto central de la franja' },
  { nombre: 'Sur del Líbano', alias: ['sur del Líbano', 'Líbano meridional'], lon: 35.4, lat: 33.27, tipo: 'region', pais: 'LBN', nota: 'entre el río Litani y la frontera con Israel; punto central aproximado' },
  { nombre: 'Natanz', alias: [], lon: 51.92, lat: 33.51, tipo: 'lugar', pais: 'IRN', nota: 'complejo nuclear iraní' },
  { nombre: 'Fordo', alias: ['Fordow'], lon: 50.99, lat: 34.88, tipo: 'lugar', pais: 'IRN', nota: 'complejo nuclear iraní cerca de Qom' },
  { nombre: 'Isla de Jark', alias: ['Kharg', 'isla de Kharg', 'Jark'], lon: 50.31, lat: 29.24, tipo: 'isla', pais: 'IRN', nota: 'terminal petrolera iraní en el golfo Pérsico' },
  { nombre: 'Ras Tanura', alias: [], lon: 50.16, lat: 26.64, tipo: 'lugar', pais: 'SAU', nota: 'terminal petrolera saudí' },
  { nombre: 'Abqaiq', alias: ['Buqayq'], lon: 49.68, lat: 25.94, tipo: 'lugar', pais: 'SAU', nota: 'planta de procesamiento de crudo saudí' },
  { nombre: 'Estrecho de Kerch', alias: ['Kerch'], lon: 36.5, lat: 45.3, tipo: 'estrecho', nota: 'entre Crimea y la península de Tamán' },
  { nombre: 'Enerhodar', alias: ['Energodar', 'central nuclear de Zaporiyia', 'Zaporiyia (central nuclear)'], lon: 34.65, lat: 47.5, tipo: 'lugar', pais: 'UKR', nota: 'ciudad de la central nuclear de Zaporiyia' },
  { nombre: 'Ust-Luga', alias: [], lon: 28.4, lat: 59.68, tipo: 'lugar', pais: 'RUS', nota: 'puerto petrolero ruso del Báltico' },
  { nombre: 'Primorsk (Leningrado)', alias: ['Primorsk'], lon: 28.61, lat: 60.36, tipo: 'lugar', pais: 'RUS', nota: 'puerto petrolero ruso del Báltico' },
  { nombre: 'Isla de Larak', alias: ['Larak'], lon: 56.36, lat: 26.86, tipo: 'isla', pais: 'IRN', nota: 'isla iraní en el estrecho de Ormuz, frente a Qeshm' },
  { nombre: 'Jask', alias: ['puerto de Jask', 'Bandar-e Jask'], lon: 57.77, lat: 25.64, tipo: 'lugar', pais: 'IRN', nota: 'puerto iraní en el golfo de Omán, fuera de Ormuz' },
  { nombre: 'Ras Laffan', alias: [], lon: 51.55, lat: 25.91, tipo: 'lugar', pais: 'QAT', nota: 'complejo de gas natural licuado de Qatar' },
  { nombre: 'Pickaxe Mountain', alias: ['Kuh-e Kolang Gaz La', 'montaña Pickaxe'], lon: 51.95, lat: 33.47, tipo: 'lugar', pais: 'IRN', nota: 'sitio subterráneo al sur del complejo de Natanz; coordenada aproximada (±0.1°)' },
  { nombre: 'Ramstein', alias: ['Grupo Ramstein', 'base de Ramstein'], lon: 7.6, lat: 49.44, tipo: 'lugar', pais: 'DEU', nota: 'base aérea en Alemania que da nombre al grupo de contacto para la defensa de Ucrania (también se reúne en Bruselas)' },
  { nombre: 'Mariel', alias: [], lon: -82.75, lat: 22.99, tipo: 'lugar', pais: 'CUB', nota: 'puerto cubano al oeste de La Habana' },
]

/**
 * Títulos de las partidas: lo que distingue a cada una en `partidas/resultados.json` (qué preguntas salieron SÍ y cuándo).
 * Escritos por el agente al leer ese archivo; el resultado completo viaja en la partida.
 */
export const TITULOS = {
  'partida-01': 'Irán y EE.UU. pactan Ormuz vía Qatar',
  'partida-02': 'Eisenkot gobierna y Venezuela pone fecha',
  'partida-03': 'Venezuela pone fecha a su elección',
  'partida-04': 'Eisenkot sustituye a Netanyahu (22 dic)',
  'partida-05': 'El dado rompe el alto el fuego Israel–Irán',
  'partida-06': 'Eisenkot sustituye a Netanyahu (15 dic)',
}
