// Fuentes abiertas del planeta (nodo DATOS, 2 dic 2026). Cada capa del manifiesto apunta a una de estas; la licencia
// va EXACTA (verificada en la página de cada fuente el 2 dic 2026). Tabla para humanos:
// docs/builds/2026-12-02-modelo-del-mundo/nodos/datos/LICENCIAS.md

export const NATURAL_EARTH_VERSION = 'v5.1.2'
const NE_BASE = `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${NATURAL_EARTH_VERSION}/geojson/`

export const FUENTES = {
  'natural-earth': {
    nombre: `Natural Earth 1:10m (${NATURAL_EARTH_VERSION})`,
    url: 'https://www.naturalearthdata.com/',
    descarga: NE_BASE,
    licencia: 'Dominio público (Natural Earth Terms of Use: «All versions of Natural Earth raster + vector map data found on this website are in the public domain»)',
    licencia_url: 'https://www.naturalearthdata.com/about/terms-of-use/',
    atribucion: 'Made with Natural Earth',
  },
  'terrain-tiles': {
    nombre: 'Terrain Tiles (Tilezen/Mapzen, AWS Registry of Open Data), codificación terrarium',
    url: 'https://registry.opendata.aws/terrain-tiles/',
    descarga: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
    licencia: 'Mezcla de fuentes abiertas con atribución obligatoria (tilezen/joerd docs/attribution.md). Las teselas bajadas (z0–z7, 2 dic 2026) declaran en la cabecera x-amz-meta-x-imagery-sources ETOPO1 (NOAA), GMTED2010 y SRTM (USGS/NASA), de dominio público en EE. UU., y en 118 teselas z7 NRCan CDEM (Canadá, Open Government Licence – Canada, con atribución); se atribuye el mosaico completo como pide la fuente.',
    licencia_url: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
    atribucion: 'Relieve: Terrain Tiles (Tilezen) · ETOPO1 © NOAA · SRTM, GMTED2010 y 3DEP cortesía del USGS · EU-DEM Copernicus · INEGI · Geoscience Australia · LINZ · Kartverket · Environment Agency · Canadá OGL · ArcticDEM',
    atribucion_completa: [
      'ArcticDEM terrain data DEM(s) were created from DigitalGlobe, Inc., imagery and funded under National Science Foundation awards 1043681, 1559691, and 1542736;',
      'Australia terrain data © Commonwealth of Australia (Geoscience Australia) 2017;',
      'Austria terrain data © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich;',
      'Canada terrain data contains information licensed under the Open Government Licence – Canada;',
      'Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers;',
      'Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration',
      'Mexico terrain data source: INEGI, Continental relief, 2016;',
      'New Zealand terrain data Copyright 2011 Crown copyright (c) Land Information New Zealand and the New Zealand Government (All rights reserved);',
      'Norway terrain data © Kartverket;',
      'United Kingdom terrain data © Environment Agency copyright and/or database right 2015. All rights reserved;',
      'United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey.',
    ],
  },
  'cshapes-2': {
    nombre: 'CShapes 2.0 (ETH Zúrich, ICR), sistema de Gleditsch y Ward, 1886–2019',
    url: 'https://icr.ethz.ch/data/cshapes/',
    descarga: 'https://icr.ethz.ch/data/cshapes/CShapes-2.0.geojson',
    licencia: 'CC BY-NC-SA 4.0 (Creative Commons Atribución-NoComercial-CompartirIgual 4.0 Internacional). NO COMERCIAL: no apto para uso comercial sin permiso de los autores.',
    licencia_url: 'http://creativecommons.org/licenses/by-nc-sa/4.0/',
    atribucion: 'Fronteras históricas: CShapes 2.0, Schvitz, Girardin, Rüegger, Weidmann, Cederman y Gleditsch (2022), ETH Zúrich · CC BY-NC-SA 4.0',
    cita: 'Schvitz, Guy, Luc Girardin, Seraina Rüegger, Nils B. Weidmann, Lars-Erik Cederman, and Kristian Skrede Gleditsch. 2022. «Mapping The International System, 1886-2017: The CShapes 2.0 Dataset.» Journal of Conflict Resolution 66(1): 144–61.',
  },
  'gleditsch-ward': {
    nombre: 'Lista de estados independientes de Gleditsch y Ward (iisystem.dat), para separar estado de dependencia',
    url: 'http://ksgleditsch.com/data-4.html',
    descarga: 'http://ksgleditsch.com/data/iisystem.dat',
    licencia: 'Datos académicos de acceso libre sin licencia declarada (lista de hechos: código, nombre y fechas); se cita la fuente.',
    licencia_url: 'http://ksgleditsch.com/data-4.html',
    atribucion: 'Estados independientes: Gleditsch y Ward (1999), «Interstate System Membership: A Revised List of the Independent States since 1816»',
  },
  // Piel satélite (2 dic 2026, noche, docs/builds/2026-12-02-modelo-del-mundo/pieles). Política verificada el 2 dic 2026 en
  // earthdata.nasa.gov (Data Use Guidance): «NASA material is not protected by copyright within the United States, unless
  // noted» · «there are no restrictions on the use of these data» · «NASA should be acknowledged as the source».
  'nasa-blue-marble': {
    nombre: 'NASA Blue Marble (Next Generation con relieve sombreado y batimetría, servido por NASA GIBS)',
    url: 'https://earthobservatory.nasa.gov/features/BlueMarble',
    descarga: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg',
    licencia: 'Dominio público en EE. UU. (material de la NASA: «not protected by copyright within the United States»; datos de EOSDIS/GIBS «sin restricciones de uso», se pide citar a la NASA). Uso comercial permitido.',
    licencia_url: 'https://www.earthdata.nasa.gov/engage/open-data-services-software-policies/data-use-guidance',
    atribucion: 'Imagen satelital: NASA Earth Observatory, Blue Marble: Next Generation (R. Stöckli), relieve y batimetría · servida por NASA GIBS',
  },
  'noto-glifos': {
    nombre: 'Glifos PBF de Noto Sans (OpenMapTiles fonts v2.0)',
    url: 'https://github.com/openmaptiles/fonts',
    descarga: 'https://github.com/openmaptiles/fonts/releases/download/v2.0/noto-sans.zip',
    licencia: 'SIL Open Font License 1.1 (Noto Sans; licencia en openmaptiles/fonts/noto-sans/LICENSE). Los PBF son la letra convertida a campos de distancia, misma licencia.',
    licencia_url: 'https://github.com/openmaptiles/fonts/blob/master/noto-sans/LICENSE',
    atribucion: 'Letra Noto Sans (SIL OFL 1.1)',
  },
}

/** Capas de Natural Earth que se bajan (archivo GeoJSON en la etiqueta fijada). */
export const NE_ARCHIVOS = [
  'ne_10m_admin_0_countries', 'ne_10m_admin_0_boundary_lines_land', 'ne_10m_land', 'ne_10m_rivers_lake_centerlines',
  'ne_10m_lakes', 'ne_10m_populated_places', 'ne_10m_geography_regions_polys', 'ne_10m_geography_regions_points',
  'ne_10m_geography_regions_elevation_points', 'ne_10m_geography_marine_polys',
]

/** Solo las fuentes que usa el manifiesto, sin los campos internos de descarga. */
export function fuentesParaManifiesto(ids) {
  return Object.fromEntries(ids.map(id => {
    const { descarga, ...publica } = FUENTES[id]
    return [id, publica]
  }))
}
