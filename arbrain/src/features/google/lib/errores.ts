/**
 * Errores de la conexión con Google en palabras de la persona (16 dic 2026): qué pasó, qué hacer y, si se puede, el
 * botón que lo arregla. El servidor manda un `code`; aquí nunca se enseña un código crudo ni una traza. Lo que no se
 * reconoce cae en un mensaje genérico con «Reintentar». Módulo puro.
 */
import { trMarca } from '@/shared/i18n/tr'

export type AccionError =
  | { tipo: 'reintentar'; etiqueta: string }
  | { tipo: 'abrir'; etiqueta: string; url: string }
  | { tipo: 'elegir'; etiqueta: string }
  | { tipo: 'credencial'; etiqueta: string }

export interface ErrorClaro { code: string; titulo: string; detalle: string; accion: AccionError; deGoogle: boolean }

export interface ErrorServidor { code: string; detalle?: string | null; api?: string | null; proyecto?: string | null }

const REINTENTAR: AccionError = { tipo: 'reintentar', etiqueta: trMarca('Intentar de nuevo') }

const API_DE: Record<string, string> = {
  // Las tres del recorrido; cualquier otra cae en encender las tres de una vez.
  calendar: 'calendar-json.googleapis.com', 'calendar-json.googleapis.com': 'calendar-json.googleapis.com',
  drive: 'drive.googleapis.com', 'drive.googleapis.com': 'drive.googleapis.com',
  gmail: 'gmail.googleapis.com', 'gmail.googleapis.com': 'gmail.googleapis.com',
}

const proyectoSeguro = (p?: string | null) => (p && /^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(p) ? p : null)

/** Enlace directo a encender una API en el proyecto de la persona (si el servidor lo sabe). */
export function urlEncenderApi(api?: string | null, proyecto?: string | null): string {
  const id = (api && API_DE[api]) || 'gmail.googleapis.com,calendar-json.googleapis.com,drive.googleapis.com'
  const p = proyectoSeguro(proyecto)
  return `https://console.cloud.google.com/flows/enableapi?apiid=${id}${p ? `&project=${p}` : ''}`
}

export function explicarError(e: ErrorServidor | null | undefined): ErrorClaro | null {
  if (!e?.code) return null
  const base = (titulo: string, detalle: string, accion: AccionError = REINTENTAR, deGoogle = false): ErrorClaro => ({ code: e.code, titulo, detalle, accion, deGoogle })
  switch (e.code) {
    case 'access_denied':
      return base(trMarca('No se dio el permiso'), trMarca('Google regresó sin permiso: se presionó «Cancelar» o la ventana se cerró. No pasa nada; tus datos siguen igual.'), REINTENTAR, true)
    case 'app_en_prueba':
      return base(trMarca('Tu app de Google sigue «en prueba»'), trMarca('Google solo deja entrar a quien está en la lista de prueba y el permiso caduca cada 7 días. Publícala: no la manda a revisión de nadie.'), { tipo: 'abrir', etiqueta: trMarca('Abrir «Público» en Google'), url: 'https://console.cloud.google.com/auth/audience' }, true)
    case 'admin_policy_enforced':
      return base(trMarca('Tu empresa no lo permite'), trMarca('Esta cuenta es de una organización con Google Workspace y su administrador bloquea apps externas. Pídele que la autorice o usa tu cuenta personal.'), { tipo: 'elegir', etiqueta: trMarca('Usar otra cuenta') }, true)
    case 'org_internal':
      return base(trMarca('Esa cuenta no puede usar esta app'), trMarca('La app de Google está marcada como «Interna» de otra organización. Entra con la cuenta de esa organización o cambia el público a «Externo».'), { tipo: 'elegir', etiqueta: trMarca('Usar otra cuenta') }, true)
    case 'invalid_grant':
      return base(trMarca('Google pide entrar otra vez'), trMarca('El permiso venció o lo quitaste desde tu cuenta de Google. Conéctalo de nuevo; tus elecciones se conservan.'))
    case 'api_disabled':
      return base(trMarca('Falta encender un servicio en tu proyecto'), trMarca('Google tiene ese servicio apagado en tu proyecto. Enciéndelo con un clic, espera un minuto y vuelve a probar.'), { tipo: 'abrir', etiqueta: trMarca('Encenderlo en Google'), url: urlEncenderApi(e.api, e.proyecto) }, true)
    case 'redirect_uri_mismatch':
      return base(trMarca('La llave de Google no es de escritorio'), trMarca('El archivo que subiste es de otro tipo de cliente. Crea uno de tipo «App de escritorio» y súbelo de nuevo.'), { tipo: 'credencial', etiqueta: trMarca('Subir otro archivo') }, true)
    case 'credencial_invalida':
      return base(trMarca('Ese archivo no es la llave de Google'), trMarca('Sube el archivo que empieza con «client_secret_» y termina en «.json», el que descargaste al crear el cliente de escritorio.'), { tipo: 'credencial', etiqueta: trMarca('Elegir el archivo') })
    case 'scope_insuficiente':
      return base(trMarca('Falta una casilla en Google'), trMarca('En la pantalla de Google quedó sin marcar un permiso que elegiste aquí. Conéctalo de nuevo y marca esa casilla.'))
    case 'sin_red':
      return base(trMarca('Sin conexión'), trMarca('No pude hablar con Google. Revisa tu internet y vuelve a intentar.'))
    case 'tiempo_agotado':
      return base(trMarca('Se acabó el tiempo de espera'), trMarca('No llegó respuesta de Google en 10 minutos. Si ya diste permiso, intenta de nuevo y se completa solo.'))
    case 'ya_en_curso':
      return base(trMarca('Ya hay una conexión abierta'), trMarca('Termina la que está abierta en tu navegador o cancélala aquí para empezar otra.'))
    case 'sin_servidor':
      return base(trMarca('Tu cerebro no responde'), trMarca('La parte de tu Arbrain que habla con Google no está lista todavía. Espera unos segundos y vuelve a intentar.'))
    case 'no_disponible':
      return base(trMarca('Esta versión todavía no conecta Google desde aquí'), trMarca('Actualiza tu Arbrain (dile a Levy «jala los últimos cambios») o pídele que te guíe con el manual de Google.'))
    case 'cuenta_incorrecta':
      return base(trMarca('Elegiste otra cuenta de Google'), trMarca('Esta instalación ya está conectada con otra cuenta y no se guardó nada de la nueva. Vuelve a intentar eligiendo la misma cuenta, o desconecta todo para cambiarla.'), { tipo: 'elegir', etiqueta: trMarca('Intentar con la misma cuenta') }, true)
    case 'sin_cliente':
      return base(trMarca('Falta tu app de Google'), trMarca('Para conectar, primero hace falta la app de Google con la que entra tu cerebro. Son cinco pasos, una sola vez.'), { tipo: 'credencial', etiqueta: trMarca('Preparar mi app de Google') })
    case 'solo_persona':
      return base(trMarca('Esto lo apruebas tú, desde la app'), trMarca('Dar permisos a Google solo se puede con tu clic en la app de escritorio, no desde el chat ni desde otro navegador.'))
    case 'permiso_invalido':
      return base(trMarca('Ese permiso no existe en esta versión'), trMarca('Tu Arbrain no reconoce uno de los permisos elegidos. Actualízalo (dile a Levy «jala los últimos cambios») y vuelve a intentar.'))
    case 'cuota':
      return base(trMarca('Google pidió una pausa'), trMarca('Hubo demasiadas consultas seguidas. Espera un minuto y vuelve a probar; tu conexión está bien.'), REINTENTAR, true)
    case 'no_conectado':
      return base(trMarca('Ese servicio no está conectado'), trMarca('Todavía no hay permiso para ese servicio. Elígelo arriba y continúa con Google.'))
    case 'expirado':
      return base(trMarca('El permiso caducó a los 7 días'), trMarca('Tu app de Google sigue «en prueba» y así Google borra el permiso cada semana. Publícala (no la manda a revisión de nadie) y vuelve a conectar.'), { tipo: 'abrir', etiqueta: trMarca('Abrir «Público» en Google'), url: 'https://console.cloud.google.com/auth/audience' }, true)
    case 'google':
      return base(trMarca('Google no respondió bien'), trMarca('Fue un fallo del lado de Google. Espera un momento y vuelve a intentar.'), REINTENTAR, true)
    default:
      return base(trMarca('Algo no salió'), trMarca('La conexión con Google no se completó. Vuelve a intentar; si se repite, pídele a Levy «revisa mi conexión con Google».'))
  }
}
