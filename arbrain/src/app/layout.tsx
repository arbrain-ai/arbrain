import type { Metadata, Viewport } from 'next'
import { Inter, JetBrains_Mono, Roboto_Slab, Montserrat } from 'next/font/google'
import './globals.css'
import '@/shared/movimiento/movimiento.css'
import { PWARegister } from '@/components/PWARegister'
import { HojaInstalar } from '@/features/telefono/HojaInstalar'
import { aperturaEnChatScript } from '@/shared/lib/apertura-en-chat'
import { AuthExpiryGuard } from '@/components/AuthExpiryGuard'
import { DesktopReloadShortcut } from '@/components/DesktopReloadShortcut'
import { ReposoVentana } from '@/shared/movimiento/Reposo'
import { ReporteVentana } from '@/shared/movimiento/ReporteVentana'
import { ThemeProvider } from '@/shared/contexts/theme-context'
import { AuthProvider } from '@/shared/contexts/auth-context'
import { esEdicionCliente } from '@/lib/edicion'
import { ZONA_ORIGINAL } from '@/shared/lib/zona-dueno'
import { MiMarca } from '@/components/MiMarca'
import { ModoDirecto } from '@/features/modo-directo/ModoDirecto'
import { cubrirDirectoScript } from '@/lib/modo-directo/cubrir'
import { connection } from 'next/server'
import { idiomaActual, tr } from '@/shared/i18n/tr'
import { leerPreferenciaVoz } from '@/features/asistente-voz/lib/preferencia-servidor'

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
})

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
})

const robotoSlab = Roboto_Slab({
  subsets: ['latin'],
  weight: ['700', '900'],
  variable: '--font-roboto-slab',
  display: 'swap',
})

const montserrat = Montserrat({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-montserrat',
  display: 'swap',
})

const themeInitScript = `
(() => {
  try {
    // Misma regla que temaGuardadoVigente (shared/lib/tema-por-hora.ts): claro/oscuro a mano caduca en el siguiente
    // cambio de tramo; lo guardado sin fecha (antes del 4 oct 2026) ya no fija el tema para siempre.
    const stored = window.localStorage.getItem('mission-control-theme');
    const hasta = Number(window.localStorage.getItem('mission-control-theme-hasta'));
    const theme = (stored === 'light' || stored === 'dark') && Number.isFinite(hasta) && hasta > Date.now() ? stored : 'auto';
    // Misma regla que shared/lib/tema-por-hora.ts: claro 06-19 (hora del dueño), oscuro el resto. instalación original: México; el
    // alumno: la zona de su sistema, que es la del navegador (zonaDueno, 29 oct 2026).
    const forced = window.localStorage.getItem('arbrain-hora-forzada');
    const h = forced !== null && forced !== '' && Number.isInteger(+forced) && +forced >= 0 && +forced <= 23
      ? +forced
      : Number(new Intl.DateTimeFormat('en-GB', { timeZone: ${esEdicionCliente() ? 'undefined' : JSON.stringify(ZONA_ORIGINAL)}, hour: '2-digit', hourCycle: 'h23' }).format(new Date())) % 24;
    const resolved = theme === 'auto' ? (h >= 6 && h < 19 ? 'light' : 'dark') : theme;
    document.documentElement.classList.toggle('dark', resolved === 'dark');
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved;
    // Estilo de la interfaz (27 oct 2026): 'unificado' prende el lenguaje nacido del botón de enviar; sin valor, el actual.
    if (window.localStorage.getItem('arbrain-estilo') === 'unificado') document.documentElement.dataset.estilo = 'unificado';
    // Barra de estado de la PWA y de Safari: el tema resuelto, no el esquema del sistema (COLOR_BARRA en theme-context).
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) { m.setAttribute('content', resolved === 'dark' ? '#09090b' : '#fafafa'); });
  } catch {
    document.documentElement.classList.add('dark');
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.style.colorScheme = 'dark';
  }
})();
`

// Edición cliente (23 oct 2026, «Tu cerebro en el teléfono»): instalada en el celular se llama «Tu Arbrain», para no
// confundirla con el «Agente Arbrain» del sitio del programa. Su icono es el oscuro de la marca, sin texto (30 oct 2026,
// Daniel en su iPhone: el claro con «tu Arbrain» no coincidía con la marca). La instalación original no cambia.
const CLIENTE = esEdicionCliente()

// Idioma (13 nov 2026): los metadatos se piden en cada petición para que el nombre en el teléfono siga al idioma.
export async function generateMetadata(): Promise<Metadata> {
  await connection()
  return {
    title: 'Arbrain',
    description: 'AI-powered business dashboard',
    manifest: CLIENTE ? '/manifest-cliente.json' : '/manifest.json',
    icons: {
      icon: '/icon-192.png',
      apple: '/apple-touch-icon.png',
    },
    appleWebApp: {
      capable: true,
      statusBarStyle: 'black-translucent',
      title: CLIENTE ? tr('Tu Arbrain') : 'Arbrain',
    },
  }
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fafafa' },
    { media: '(prefers-color-scheme: dark)', color: '#09090b' },
  ],
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
  // NOTE: NO interactiveWidget here. The 26-may (known-good) config did not set
  // it. Adding interactiveWidget:'resizes-content' (jun-6) is what introduced
  // the app-wide bottom black band in the iOS standalone PWA — it left the
  // layout viewport / shell short of the physical screen. Default behaviour
  // (resizes-visual) + the JS --app-h keyboard handling is the working setup.
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // Idioma de la instalación (13 nov 2026; shared/i18n): se lee del disco en cada petición (nunca en el build) y va en
  // `lang`; el navegador lo toma de ahí para `tr()`, así servidor y cliente pintan lo mismo. Cambiarlo recarga la página.
  await connection()
  const idioma = idiomaActual()
  const voz = CLIENTE ? leerPreferenciaVoz()?.idiomas.join(',') : undefined
  return (
    <html lang={idioma} data-voz={voz} className={`${inter.variable} ${jetbrainsMono.variable} ${robotoSlab.variable} ${montserrat.variable}`} suppressHydrationWarning>
      <head>
        {/* Modo directo: si este equipo transmite, la página nace cubierta hasta que el velo esté puesto (cero cuadros sin tapar).
            Solo en la instalación original: en la edición cliente no existe /api/modo-directo y no se podría apagar (v0.2.24). */}
        {!CLIENTE && <script dangerouslySetInnerHTML={{ __html: cubrirDirectoScript }} />}
        <script dangerouslySetInnerHTML={{ __html: aperturaEnChatScript }} />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        {/* Preconexión al Supabase de esta instalación, si tiene uno (la edición cliente no). */}
        {process.env.NEXT_PUBLIC_SUPABASE_URL && <link rel="preconnect" href={process.env.NEXT_PUBLIC_SUPABASE_URL} />}
        {process.env.NEXT_PUBLIC_SUPABASE_URL && <link rel="dns-prefetch" href={process.env.NEXT_PUBLIC_SUPABASE_URL} />}
        {/* Montserrat literal para canvas2d (ctx.font) — self-hosted en public/fonts/montserrat/
            via @font-face en globals.css. Antes: stylesheet render-blocking a Google Fonts en
            cada arranque (malo para la desktop). */}
        <link
          rel="preload"
          href="/fonts/montserrat/montserrat-latin-600.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        {/* Mi marca (lib/mi-marca.ts): `mi-marca/tema.css` del dueño, servido en tiempo de ejecución y DESPUÉS de las
            hojas del autor, así que sus variables ganan sin recompilar ni editar globals.css. */}
        {CLIENTE && <link rel="stylesheet" href="/api/mi-marca/tema" />}
      </head>
      <body className="font-sans antialiased" suppressHydrationWarning>
        <ThemeProvider>
          <AuthProvider>
            {children}
            <PWARegister />
            {CLIENTE && <HojaInstalar />}
            <AuthExpiryGuard />
            <DesktopReloadShortcut />
            <ReposoVentana />
            <ReporteVentana />
            {!CLIENTE && <ModoDirecto />}
            {CLIENTE && <MiMarca />}
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
