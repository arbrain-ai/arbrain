# El avatar de tu agente: una imagen suya que habla

Tu dueño te da **una imagen de su agente** (de ti) y tú te encargas del resto: la cara habla con la voz del video,
con la boca a tiempo letra por letra, parpadea, respira y la cabeza acompaña la frase. Sirve para la estación del
presentador de un video, para una intro o un cierre, o como un círculo en la esquina mientras corre la animación.

Viene de la cadena con la que se hace el presentador de Levy: LivePortrait mueve la imagen, un alineador en español
pega cada letra del guion con la voz y la boca sale de los fonemas (las p, b y m cierran de verdad; la o y la u
redondean; en silencio, la boca descansa). Todo corre en su computadora; nada sube a ningún servicio.

## Candados (antes que todo)

- **Solo una imagen que tu dueño tenga derecho a usar.** La de su agente, una que él creó o la suya propia si te la
  pide. Nunca la cara de una persona real que no sea él, ni la de alguien famoso, ni la de un cliente: eso es un
  deepfake, aunque sea «de broma».
- **La voz, igual:** la suya, su clon o la voz de su agente. Nunca la de otra persona sin su permiso.
- **Antes de instalar y antes de cada render largo:** dile en una línea cuánto tarda y cuánto ocupa, y espera su «va».
- **Una tarea pesada a la vez.** Nada de renderizar el avatar mientras corre otro video.
- **Mira con tus ojos:** la hoja `prueba.jpg` y la hoja de cuadros del resultado. Antes del render completo, tu dueño
  ve una muestra de 8 a 10 segundos y dice sí o no.
- **Nada se publica:** le entregas el archivo; publicar lo aprieta él.

## Los pasos

Todas las órdenes son `python3 .claude/skills/god-animation/scripts/avatar/avatar.py <orden>` desde la carpeta de
Arbrain (en Windows, `python` en lugar de `python3`). Cada orden termina con líneas `CLAVE=valor`: decide con ellas.
La instalación usa la red: córrela fuera del sandbox.

**0. ¿Ya tiene avatar?** Si existe `mi-negocio/animaciones/avatar/<nombre>/avatar.json`, salta al paso 4.

**1. ¿Su computadora alcanza?** `avatar.py revisar` (no instala nada).
- `VEREDICTO=ALCANZA`: Mac con chip Apple y 16 GB o más, o una tarjeta NVIDIA.
- `VEREDICTO=LENTO`: úsalo solo en tramos cortos (la intro, el cierre: 15 segundos o menos).
- `VEREDICTO=NO`: díselo en una línea. El video sale sin avatar, o con su cara grabada.
- `MIN_POR_10S` es tu cálculo de tiempo por cada 10 segundos de voz. Con la computadora ocupada tarda más.

**2. Instalar (con su «va»):** `avatar.py instalar`. Ocupa unos 3 GB en `~/.arbrain/avatar` y tarda de 5 a 15 minutos
según su internet. Si dice `ESTADO=SIN_FFMPEG`, pide permiso para instalar ffmpeg y repite.

**3. La imagen.** Pídele una imagen de su agente:
- de frente, con los ojos y la boca a la vista;
- boca cerrada y cara neutra;
- de 768 px o más;
- cabeza y hombros, una sola cara.

Un personaje ilustrado o un humanoide funcionan si su cara tiene ojos, nariz y boca donde los tendría una persona.
Si no tiene imagen, ofrécele crearla con `image-generation` con esas condiciones; él elige. Guárdala en
`mi-negocio/animaciones/avatar/` y corre:
`avatar.py preparar <imagen> --nombre <nombre-del-agente>`
- **`ESTADO=NO_CARA`:** mira tú la imagen y estima, en píxeles, cinco puntos: ojo, ojo, punta de la nariz, comisura y
  comisura. Repite con `--puntos "x,y;x,y;x,y;x,y;x,y"`. Si aun así falla, pídele una imagen más de frente.
- **`OJOS=NO_CIERRAN`:** pasa con personajes muy estilizados. Crea `ojos-cerrados.png` con `image-generation`
  editando la MISMA imagen. El encargo: «idéntica, solo con los ojos cerrados; nada más cambia: ni encuadre, ni luz,
  ni color, ni expresión». Repite con `--ojos-cerrados ojos-cerrados.png`; debe salir `OJOS=CORTINILLA`. Sin
  herramienta de imágenes, sigue: el parpadeo será apenas un entrecerrar.
- **Mira `prueba.jpg`:** son diez poses (reposo, a, e, i, o, u, m, ojos cerrados, cejas arriba y giro). Es un DEBE
  arreglar una cara doble, un logo o un rasgo deformado, unos ojos cerrados que no cierran o una boca que no cambia
  entre poses. Enséñasela a tu dueño.

**4. La voz y su guion.** El avatar necesita el audio (wav o mp3) y **el texto exacto de ese audio**
(`--texto-archivo`; sirve el `guion.txt` con renglones `ID|sección|texto`). Sin el texto exacto, la boca no va a tiempo.

**5. Una muestra primero:**
`avatar.py hablar mi-negocio/animaciones/avatar/<nombre> voz.wav --texto-archivo guion.txt --salida <carpeta-de-la-pieza>/avatar-muestra.mp4 --hasta 8`
Enséñasela. Con su sí, sigue.

**6. El completo:** la misma orden sin `--hasta`. Si va en un círculo encima del video, agrega `--circulo`. Además
del mp4, sale `…-circulo.mov` con fondo transparente: la cabeza, los hombros y la parte alta del pecho, nunca solo la
cara. Con `--desde` y `--hasta` haces solo los tramos donde se ve el avatar: la cara cuesta, el resto no.

**7. Revísalo:**
- `CONFIANZA` de 0.9 o más. Si es menor, el texto no es el de esa voz: corrígelo y repite.
- La hoja de cuadros (`scripts/hoja.sh`).
- Un vistazo a la boca en tres palabras: una con p, b o m (los labios se juntan), una con a (abre) y una con o (redondea).

**8. Montarlo en el video.** Hay dos formas:
- **A pantalla completa,** en los momentos de peso.
- **En el círculo de la esquina inferior derecha,** mientras corre la animación; nada importante debajo del círculo.

Para el círculo:
`ffmpeg -i video.mp4 -i avatar-circulo.mov -filter_complex "[1:v]scale=320:320[c];[0:v][c]overlay=W-w-40:H-h-40:shortest=1" -map 0:v -map 0:a -c:a copy salida.mp4`
(la voz ya va en el video; si no, usa `-map 1:a`).

**9. Anótalo.** La entrada de la pieza va en `BITACORA.md`. Lo que a tu dueño le gustó o no del avatar (cuánto mueve
la cabeza, si quiere una sonrisa leve) va en `MI-OFICIO.md`. Los ajustes viven en `ganancias` de su `avatar.json`:
- `mov`: cuánto se mueve la cabeza (1 = normal);
- `ceja`: cuánto suben las cejas;
- `sonrisa`: de 0 a 0.3;
- `presion`: cuánto aprietan los labios en p, b y m.

## Límites honestos

- **Solo la cara y los hombros:** no camina, no tiene brazos ni manos. Siempre de frente; la cabeza gira poco
  (±7°), a propósito: más giro deforma la imagen.
- **La boca:** con caras humanas, LivePortrait dibuja dientes en la a y la e. La zona de la boca queda un poco más
  suave que el resto.
- **No es en vivo:** cada cuadro tarda de medio segundo a varios, según la computadora.
- **Windows o Linux sin tarjeta NVIDIA:** funciona en tramos cortos.

## Qué usa (todo con licencia para uso comercial)

| Pieza | Para qué | Licencia |
|---|---|---|
| LivePortrait (Kuaishou), código y pesos de caras humanas | Mover la imagen | MIT |
| YuNet (OpenCV Zoo) | Encontrar la cara | MIT |
| wav2vec2-large-xlsr-53-spanish (jonatasgrosman) | Pegar cada letra con la voz | Apache 2.0 |

No se usan los modelos de InsightFace (solo uso no comercial) ni MMS_FA de Meta (CC-BY-NC).
