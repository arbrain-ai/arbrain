# Cambios de Arbrain

Cada versión dice qué trae y qué tienes que hacer tú. Para actualizar, abre Claude Code en `~/Arbrain` y dile
«jala los últimos cambios». Las versiones siguen `MAYOR.MENOR.PARCHE`: un cambio en MENOR trae funciones
nuevas; uno en PARCHE, arreglos.

## v0.2.36 · 24 dic 2026 · Lo que contestas en la lección se queda ahí

**Qué trae**

- **Corregimos algo que te dijimos mal.** En la 0.2.35 escribimos que tus respuestas de la lección no entran a tu memoria sin tu
  sí. Con «Tu memoria de la noche» encendida no era cierto: esa rutina las leía y podía guardarlas. Ya no las lee; su reporte
  solo dice cuántos mensajes dejó fuera.
- **Ves el texto antes de que se guarde.** En la app, si Levy va a anotar algo de una lección en tu memoria, tu diario o tu plan,
  te sale una tarjeta con lo que va a escribir. Si dices que no, no se escribe. Vale en todos los modos, también en Autónomo.
- **La novedad del manual ya lo abre también en el navegador.** Si usas Arbrain en Chrome u otro navegador, Levy te decía que
  acababa de abrir el manual y tu panel seguía en el Calendario. En la app de escritorio sí se abría.
- **El chat respeta los ganchos apagados.** Los ganchos son lo que Arbrain corre solo en cada mensaje. Si alguien los cambia,
  Arbrain trabaja sin ellos. De noche ya lo cumplía; en el chat no. Ahora sí, y te lo dice en Ajustes › Permisos y seguridad. Si
  los cambiaste tú, vas a notar que Levy deja de recordar solo. Los tuyos van en `.claude/settings.local.json`: los corre
  Claude Code, no el chat.

**Qué tienes que hacer:** dile a Levy «jala los últimos cambios». Si ya tomaste la lección con la 0.2.35, pregúntale después «¿qué
guardó mi memoria de la noche desde el 23 de diciembre?». Lo que no quieras que se quede, pídele que lo borre.

## v0.2.35 · 23 dic 2026 · Levy te enseña cómo funciona tu cerebro

**Qué trae**

- **El manual interactivo de tu cerebro.** «Anatomía de un Cerebro Artificial» te deja tocar lo que pasa entre tu mensaje y
  la respuesta de Levy: qué recuerda, de dónde saca tu agenda y hasta dónde llega su permiso. Trae el capítulo de
  ingeniería del contexto, con cuatro modelos (persona, sistema, realidad y filosofía) y diez principios para practicar.
  Funciona sin internet y no lee nada tuyo.
- **Levy es tu tutor.** Dile «analiza cómo funciona mi cerebro artificial» o «¿cómo funcionas?». Abre el manual, revisa qué
  sabe hoy de ti y qué le falta, y te enseña con una decisión real tuya, una pregunta a la vez. Puedes decir «salta» cuando
  quieras. Tus respuestas no cambian tus permisos. (Aquí decía que tampoco entraban a tu memoria sin tu sí: se cumple desde la
  0.2.36.)
- **Dónde está.** En el libro junto a tu nombre, al pie de la barra izquierda, y en Ajustes › Ayuda. La primera vez, Levy te
  lo ofrece en el chat como novedad.
- **Una pieza de seguridad para Windows.** Arbrain incluye `cross-spawn`, una pieza que abre programas. Su autor corrigió
  tres avisos de seguridad que solo afectan a Windows, uno de ellos crítico. Esta versión trae la pieza corregida.

**Qué tienes que hacer:** dile a Levy «jala los últimos cambios». Al terminar, abre una conversación nueva y dile «analiza
cómo funciona mi cerebro artificial».

## v0.2.34 · 23 dic 2026 · Más espacio para tu conversación y ChatGPT que sí responde

**Qué trae**

- **Elegir ChatGPT ahora sí te lleva a ChatGPT.** Desde la 0.2.32 aparecía en el selector, pero al elegirlo se abría otra
  conversación con Claude sin avisarte. Fue un error nuestro. Ya conserva tu elección, la recuerda para la siguiente
  conversación y sale en Uso con lo que llevas de tu plan.
- **Antigravity, el motor de Google, en Mac.** Si tienes su programa y tu cuenta de Google, eliges Gemini en el mismo
  selector. Corre con los mismos permisos que Claude y el sistema le cierra tus llaves y archivos privados. En Windows y
  Linux no hay cómo cerrárselos, así que ahí no aparece. Pídele a Levy «¿con qué modelos puedo pensar?».
- **El selector muestra los modelos que tu cuenta tiene hoy,** Opus 5.6 incluido si tu plan lo trae.
- **Corriges un mensaje en su propia burbuja.** Guardas y Levy sigue desde ahí. Las versiones quedan con ‹ 2/2 › y no se
  borra nada. También puedes crear una conversación nueva desde cualquier mensaje.
- **Con ChatGPT le das una indicación mientras trabaja** y la conversación te dice cuándo la leyó.
- El panel tiene un ícono por cada lienzo y documento, la × solo al pasar por la pestaña y sus acciones en el clic
  derecho. Los PDF, Word, tablas e imágenes que fijas llenan el panel de borde a borde.
- La barra del Calendario cabe en un renglón, con un mes propio al tocar la fecha.
- Puedes leer fórmulas, ampliar una gráfica y volver al hilo con tu borrador.
  El Taller se abre desde el indicador de actividad. En escritorio, el botón del panel derecho
  se queda en la misma esquina al abrirlo y cerrarlo.
- En tema claro y oscuro, el lector te deja cambiar entre diez velocidades, de 0.75× a 3×.
  El menú sigue al botón cuando amplías la interfaz. Puedes pausar y retomar en el mismo punto.
  El lector flota sobre la conversación: lo mueves por su asa con el ratón o el teclado, deja
  libres la palabra que lees y tu borrador, y recuerda dónde lo dejaste. En el teléfono es una barra
  fija bajo los controles, que nunca queda detrás de la cámara.
- En un PDF amplías con dos dedos sobre el punto que lees, sin perder los márgenes.
- En Ajustes › Mejoras eliges si los pasos que abriste se cierran solos al terminar. Tus otros ajustes se conservan.
- Con Codex, `/compact` muestra la estimación del contexto tras resumir y la corrige al llegar
  la siguiente medición. Si cambias de conversación después de enviar, el envío continúa.
- En Ajustes › Google eliges los permisos para Calendar, Drive y Gmail. Si te falta una aplicación
  de Google, verás cómo configurar la tuya. Cada servicio necesita tu consentimiento y una prueba
  de conexión. Cuando aparezca «Pruébalo en el chat», podrás pedirle a Claude o a un hilo nuevo
  de Codex que lea lo autorizado. El chat solo consulta. El permiso inicial de Drive se limita
  a los archivos de la aplicación.
- En Mac, el programa de modo servidor incluye ArbrainManos. Si activas el control de la
  computadora, macOS puede volver a pedirte Accesibilidad y Grabación de pantalla.
- Mientras Levy responde puedes subir a leer: el párrafo se queda en su sitio aunque llegue texto
  nuevo, y la conversación vuelve a seguirte cuando regresas al final. Tu lugar también se conserva
  al cambiar de ventana y al volver del Taller.
- Cada turno muestra una sola línea de actividad: qué hace Levy ahora, cuántos pasos lleva y el
  tiempo. La abres para ver los pasos y sus avances, y al terminar queda como «Trabajó 37 s · 9 pasos».
  Al compactar la conversación, la línea sigue viva hasta que el motor termina.
- Tocas una imagen del chat y se abre grande. Pasas por las demás del mismo mensaje con las flechas
  o el teclado, la amplías, la descargas y vuelves a tu borrador.
- En el teléfono, los botones del chat flotan en las esquinas y se apartan cuando lees o escribes.
  Con el teclado abierto, la caja usa hasta 60 % del alto libre y los adjuntos van en un carril compacto.
- El Taller abre con los agentes de la conversación que tienes abierta. Cada uno dice su modelo y
  cuánto lleva. Al tocarlo ves qué hace ahora, su contexto en tokens, lo último que dijo y a quién lanzó.
- El botón del modelo muestra solo su nombre. Las marcas de cada proveedor siguen en el selector,
  en Uso y en el Taller. En Uso, cada límite que reporta tu suscripción tiene su fila.
- En el Calendario del teléfono, el Día llena el alto de la pantalla y el aviso de última lectura cabe entero.
- La barra superior queda equilibrada en sus dos extremos y el lateral del panel ocupa menos.

**Al actualizar**

Conserva tu carpeta y tus personalizaciones de `mi-marca/`. El chat usa tu logo si lo tienes.
Si compilas tu propia versión en Mac, ArbrainManos requiere Swift 6 y macOS 14 o posterior.

## v0.2.33 · 15 dic 2026 · La v0.2.32 con su programa ya compilado

Es la misma versión que la v0.2.32, ahora con el programa ya compilado para tu sistema y los instaladores. La v0.2.32
salió sin ellos y tu Arbrain la compilaba en tu computadora (tarda y en equipos de 8 GB puede atorarse).

**Qué tienes que hacer:** dile a Levy «jala los últimos cambios». Si ya estás en la v0.2.32, también.

## v0.2.32 · 14 dic 2026 · Elige tu modelo en un solo panel, notas de voz, documentos como en Notion y tu llamada de venta

Esta versión junta todo lo que iba a salir en la v0.2.31 (que no llegó a publicarse) con lo nuevo de diciembre.

**Qué trae**
- **Computer use vuelve a funcionar en Mac después de actualizar.** macOS ataba el permiso de «ArbrainManos» a la
  versión anterior: en Ajustes del Sistema seguía encendido, pero ya no servía y Levy creía que tus apps estaban
  cerradas. Ahora Arbrain lo detecta solo, macOS te vuelve a pedir el permiso y, mientras falte, Levy te dice cuál y
  dónde darlo. En Windows siempre funcionó.
- **Un solo panel para elegir con qué trabaja Levy.** Al tocar el modelo en el chat ves a la izquierda tus proveedores
  (tu suscripción de Claude, OpenRouter y «Sin filtro»), en medio sus modelos con buscador y
  estrellas para tus favoritos, y a la derecha el esfuerzo. Cada proveedor dice si está conectado y qué te falta si no.
  Si eliges uno de otro proveedor con la conversación ya empezada, te avisa que se abre una nueva.
- **Codex como motor del chat, con la guardia de Arbrain.** En el selector aparece tu cuenta de ChatGPT junto a Claude.
  Todo comando, cambio de archivo o permiso que pida Codex pasa por la misma guardia que Claude: lo seguro dentro de tu
  cerebro corre; tus llaves y los datos de la app se niegan, también desde el sistema; borrar, la red y escribir fuera
  de tu cerebro piden tu confirmación con el comando literal. Codex corre sin red, sin tus MCP de Codex ni sus apps y
  plugins. Una búsqueda web marca la conversación como de afuera, y «Pausar todo» también lo frena.
- **Notas de voz en el chat.** En el «+» del chat (también en el teléfono) elige «Nota de voz o audio»: la grabadora del
  iPhone, un audio de WhatsApp o cualquier m4a, mp3, wav u ogg, de hasta 4 horas. Arbrain lo transcribe solo y Levy
  recibe el texto completo; mientras tanto la caja dice cuánto lleva. Usa tu llave de Groq, la misma del dictado.
- **Tus documentos se editan como en Notion.** Un .md que abres desde el chat ya no es texto crudo: escribes sobre la
  hoja, con «/» para títulos, listas, casillas, tablas, citas e imágenes, y se guarda solo. «Markdown» te deja ver el
  archivo tal cual. Cuando Levy propone cambios los ves como sugerencias que aceptas o rechazas una por una, cada
  documento guarda su historial, puedes comentar una frase, plegar secciones, enlazar otro documento con [[ ]] y
  exportar a Word o PDF. «Teleprompter» (en «Más») te lo pasa grande y avanzando solo.
- **Lienzo: diagramas vivos.** Levy puede dibujarte en tu Lienzo un diagrama de nodos y flechas con su dato contra su
  meta y un clic a cada lugar. Tu Radiografía ya arma el mapa de tu cliente así, con el enlace de cada etapa. El bloque
  de embudo pinta «sin medir» como hueco, nunca como 0.
- **Tu llamada de venta como un proceso, no como persuasión.** Dile a Levy «arma mi guion de ventas» y arma en tu Lienzo
  la hoja de tu llamada: las diez estaciones en orden con sus minutos (antes, conexión, marco, punto A, punto B,
  chequeo, pitch, dudas, precio y cobro), las preguntas en cajas unidas por flechas y, bajo cada estación, un semáforo:
  en verde avanzas; en rojo regresas o reagendas. Al costado, lo que anotas literal, cómo encontrar la estrella polar
  (el dolor real por el que te compra), las tres únicas objeciones y lo que nunca se hace.
- **Con tu oferta y tu avatar, no con una plantilla.** Levy lee lo que ya armaste con «oferta» y con «Marketing» (tu
  avatar, sus fases, sus dolores y las objeciones que has oído) y te pregunta solo lo que falta. Las preguntas salen en
  las palabras de tu cliente, con una columna por cada perfil si tu avatar tiene dos momentos (el que empieza y el que
  ya tiene algo), y el pitch se arma con tus pilares, tu prueba, tu garantía y tu precio.
- **El precio va al final y se cobra en la llamada.** La hoja lo deja a la vista: el número entero, una vez, y te
  callas; si falta quien decide o no encontraste el dolor, reagendas sin decir el precio.
- **Revisa tus llamadas.** Pégale a Levy la transcripción de una llamada y la recorre estación por estación contra tu
  guion: dónde te saltaste una, si dijiste el precio antes, qué objeción quedó viva. Una mejora a la vez, y al guion.
  Lo que no tienes todavía (tu prueba, tu garantía, tu precio) se queda como hueco a la vista: Levy no inventa casos
  ni cifras. Lo que muevas o edites a mano en el Lienzo se respeta cuando Levy lo actualiza.
- **Finanzas, tu dinero mes a mes.** Nueva sección «Finanzas» (también en el «+» del panel): por mes, lo que entró, lo
  que salió y tu espacio (entró − salió), comparado con el mes anterior, con la gráfica y cada mes con su decisión. Lo
  único que haces es subir tus estados de cuenta (PDF o CSV) ahí o en el chat; Levy cierra el mes contigo («cierra mi
  mes») en cinco minutos. Sin impuestos ni recomendaciones de inversión. Una rutina nueva, «Tus finanzas del mes»,
  te los pide el día 1.
- **«Conóceme»: una hora para que Levy te conozca.** Dile «conóceme» y Levy te entrevista una pregunta a la vez (por
  voz, si quieres), con pausas y el avance guardado: de dónde vienes, a dónde vas, tus metas y cómo decides. Arma
  contigo tu retrato y no lo firma sin tu «va». Empieza por dejar tu Arbrain a tu gusto: lo que Levy puede ajustar lo
  ajusta, y lo que solo puedes encender tú te lo dice en una línea con dónde está.
- **Tus memorias estrella.** Cuando una respuesta te vuele la cabeza o te alinee, dile a Levy que la guarde: queda
  íntegra, con su fecha y por qué importa, y te la vuelve a mostrar cuando la pidas.
- **«Tu memoria de la noche», rutina nueva:** a las 3:30 guarda en tu memoria lo importante de lo que hablaste ese día,
  y cada memoria enlaza su conversación: tócala y se abre dentro de Arbrain. Solo agrega memorias nuevas; lo que
  cambiaría algo que ya existe te lo propone en su reporte. En una instalación nueva nace encendida y va primera en
  Taller › Rutinas; si ya tenías Arbrain, te llega una sola vez la tarjeta «¿Activo tu memoria de la noche?» (cuando tus
  rutinas ya pueden correr).
- **Bienvenida en 3 pasos:** tu nombre, privacidad y tus llaves, y listo. Lo demás empieza con valores por omisión que
  puedes cambiar en Ajustes, y el primer día Levy te ofrece ajustar cómo trabaja contigo.
- **Tus llaves, seguras.** Cuando Levy necesita una llave (Stripe, Supabase u otra), te muestra una tarjeta con el campo
  oculto y «Guardar de forma segura»: la llave va directo al archivo de tu proyecto y ya no queda en la conversación,
  en tu memoria ni en los registros.
- **El chat te deja la decisión a un toque.** Cuando Levy termina algo que necesita tu decisión, cierra con una caja: la
  pregunta, hasta tres opciones y la que recomienda (con el mensaje vacío, ⌘↵ o Ctrl+↵ la acepta).
- **«Te necesita»,** arriba de Fijadas en la barra: las conversaciones que esperan tu respuesta o que terminaron y no has
  visto, de cualquier día. Al verlas vuelven solas a su día. La barra ahora dice «+ Crear».
- **Aviso del sistema cuando Levy termina, falla o te pregunta,** con la ventana de Arbrain en segundo plano. Uno por
  conversación, sin llenarte de avisos.
- **Uso (⌘U, Ctrl+U en Windows):** un botón al pie de la barra con los límites de tu suscripción (la ventana de 5 horas
  y la semanal, con cuándo se reinician). Si el proveedor no da el dato, dice «sin dato», nunca cero.
- **Un calendario más limpio.** La semana llena la pantalla sin scroll a cualquier tamaño, los días caben en una
  línea, y los reportes de la semana y del mes quedan detrás del engrane › «Mostrar reportes». Los hábitos de hoy
  viven en la vista H, donde también marcas tu objetivo del día.
- **Tu cerebro en el teléfono, sin volver a entrar.** La sesión ya no vence mientras uses el teléfono. Al instalar,
  «Activar avisos» te deja las notificaciones listas con una de prueba. En Ajustes › Teléfono ves si tu conexión de
  Tailscale caduca y cómo dejarla sin caducar, y puedes cerrar la sesión en todos tus teléfonos y navegadores si
  pierdes uno.
- **En el teléfono, todo tiene salida.** Un archivo o una presentación que abres desde el chat se ve dentro de Arbrain
  con «Volver» arriba (o deslizando desde el borde). Los videos se ven con el reproductor de Arbrain: barra, tiempo,
  velocidad y pantalla completa al girar.
- **El chat del iPhone aguanta sin señal:** una respuesta cortada por la red ya no tumba la pantalla, y «Recargar» sin
  red ya no te deja en blanco.
- **Taller › Agentes:** cada agente muestra un punto con el número de agentes que él mismo lanzó (tócalo para verlos);
  las filas ya no se enciman a ningún ancho y las pestañas del Taller muestran su nombre completo o solo su ícono,
  nunca cortado.
- **Pantalla completa sin espacio muerto:** la cabecera es más baja, el documento arranca pegado a las pestañas y los
  visores (HTML, PDF, Word, tablas) llegan hasta abajo. En Mac, las pestañas suben a la franja de los botones de la
  ventana, como en Chrome.
- **Ver tu cerebro › Campos:** además de tus memorias, tus campos del conocimiento como un cerebro vivo (2D y 3D), cada
  uno alimentado por las memorias que le tocan. Si todavía no los tienes, la vista te dice cómo pedírselos a Levy.
- **Tu agente con cara (habilidad god-animation):** dale a Levy una imagen de tu agente y la hace hablar con la voz de tu
  video, con la boca a tiempo. Todo corre en tu computadora; antes de instalar te dice cuánto tarda y cuánto ocupa.
- **Lo privado no sale.** Un hábito que marcas como privado ya no aparece de ninguna forma en lo que compartes con
  arbrain.ai: ni su nombre ni cuántos días lo cumpliste.
- **Una vista que falla ya no te deja un aviso naranja en el chat:** queda plegada en «Razonamiento».
- **El panel ya no tiene pestaña Tareas:** tus tareas viven en el Día del Calendario.
- **Calendario:** un evento de una serie que mueves a otra hora ya no desaparece.
- **Instalaciones nuevas, listas desde el primer arranque:** al aceptar la privacidad, Levy queda en modo Autónomo y con
  computer use encendido (bajo tu riesgo; lo cambias cuando quieras). Si ya tenías Arbrain, tu nivel se respeta.
- **Seguridad:** el motor de la web sube a Next.js 16.5.1 (parche de siete avisos moderados).

**Qué tienes que hacer**
- Actualizar: dile a Levy «actualiza mi Arbrain». No pierdes nada tuyo.
- Al abrir, Arbrain te pide aceptar otra vez la privacidad (versión del 7 de diciembre: ahora dice que las instalaciones
  nuevas empiezan en Autónomo y con computer use encendido). Tu nivel actual se respeta y lo cambias en ese mismo
  paso o en Ajustes › Permisos y seguridad; computer use se enciende o apaga en Ajustes › Esta computadora.
- Para usar Codex necesitas el CLI de Codex en tu computadora y tu sesión de ChatGPT: si falta, el selector te muestra
  «Iniciar sesión» con el comando `codex login`.
- Para las notas de voz necesitas tu llave de Groq en Ajustes › Voz (la misma del dictado). Los audios de más de 24 MB
  necesitan ffmpeg en tu computadora: si no lo tienes, Arbrain te lo dice.
- Dile a Levy «arma mi guion de ventas». Si todavía no tienes tu oferta, empieza por «arma mi oferta»: sin oferta no
  hay pitch ni precio. Antes de cada llamada, abre la página «La llamada de venta» en otra pantalla y síguela de
  arriba abajo.
- Dile «conóceme» cuando tengas una hora tranquila.
- «Tu memoria de la noche»: si ya tenías Arbrain, toca «Sí» en la tarjeta «¿Activo tu memoria de la noche?». «Tus finanzas
  del mes» viene en pausa: en **Taller › Rutinas** toca **Activar** (o **Probar una vez**). Para que las rutinas corran
  solas hace falta una llave con tope en Ajustes › Llaves.
- Para tus finanzas: abre la sección Finanzas y sube los estados de cuenta del mes que terminó.
- Recomendado si usas tu cerebro en el teléfono: en Ajustes › Teléfono, deja tu conexión de Tailscale sin caducar.

## v0.2.30 · 21 nov 2026 · La Radiografía de tu cliente, su mapa vivo, nueve habilidades nuevas y la tienda de Extensiones

**Qué trae**
- **El mapa vivo: «y ahora te lo muestro».** Al terminar la Radiografía, dile a Levy «hazme el mapa vivo de <tu
  cliente>» y arma en tu Lienzo el negocio del dueño cobrando vida, en cuatro capítulos: su norte (su porqué y su meta,
  dibujada a escala contra hoy), su sistema nervioso (piensa, siente y se mueve: su gente entrando y, en el cuello,
  cuántos se le van), su oferta (la escalera de valor y la hoja de 11 piezas) y su vehículo (qué se arregla primero y lo
  que cuesta no hacerlo). Cada cosa lleva su estado: firmado, abierto, pendiente o idea. Lo que no se sabe se dibuja
  como hueco, nunca como dato.
- **Se recorre como una clase.** Los capítulos están en el índice de la derecha; con `⇧P` entras al recorrido y las
  flechas revelan cada parte y vuelan de un capítulo a otro. Cada capítulo cabe entero en la pantalla, proyectado o
  compartido. Al acercarte, cada pieza se mueve.
- **Con los colores y el mundo de tu cliente:** su color, su segundo color y la figura que fluye por su negocio (una
  tuerca en una ferretería, una gota en una clínica). También sirve para ti: «hazme mi mapa» lo arma con tu embudo y
  tu oferta.
- **El mismo estándar para cualquier lienzo:** capítulos de pantalla, recorrido y piezas vivas quedan como base en la
  skill `canvas`, para un panel, una clase o un proceso.
- **Imágenes y logos en tus lienzos.** Una ilustración o una foto entra en su capítulo sin deformarse y aparece cuando el
  recorrido llega; una fila de logos nombra las herramientas o los canales de tu cliente; y una pieza viva puede destapar
  una imagen o un logo en un paso. Los logos son siempre los archivos reales de cada marca: si falta uno, Levy te lo dice
  en vez de inventarlo.
- **La Radiografía, con Levy.** Dile «hazle la radiografía a mi cliente» y Levy te hace las preguntas en orden: qué
  quiere el dueño, cómo le llegan los clientes, cómo vende, cómo entrega, qué se repite a mano en su equipo y sus
  números básicos. Sirve en la llamada de diagnóstico de 30 minutos y en una Radiografía completa de varias sesiones;
  también puedes pegarle tus notas o la transcripción y te pregunta solo lo que falta.
- **El mapa del sistema de su negocio:** marketing → venta → entrega → números, con el cuello de botella marcado y la
  evidencia que lo prueba. Queda en la carpeta del cliente y, si usas el Lienzo, Levy lo dibuja ahí.
- **La página para el dueño:** qué arreglar primero, en qué orden y cuánto le cuesta no arreglarlo (al mes, en 90 días
  y en un año), con la cuenta a la vista. Lo que no se sabe queda «por medir», nunca inventado. Es un borrador: tú la
  revisas y la mandas.
- **Extensiones, la tienda de tu cerebro.** Nueva sección «Extensiones» (también en el «+» del panel): ves el catálogo de
  Arbrain, qué pide cada extensión antes de instalarla (carpetas, internet, tareas que corren solas, llaves) y la
  instalas, actualizas o quitas con un clic o pidiéndoselo a Levy. Tus datos viven en tu cerebro: quitar una extensión
  no los borra. Si una trae tareas automáticas, no se instala sin tu «Sí». Hoy trae dos:
  - **Competencia:** tu censo de los canales de YouTube de tu nicho. Le dices tu nicho en tus palabras, Levy busca
    candidatos con tu llave de YouTube, tú marcas cuáles entran, y su panel te dice qué vende cada uno, a qué precio y
    qué modelo predomina. Se actualiza sola los domingos.
  - **Mapa de negocio:** la Radiografía y el mapa vivo empaquetados para instalar donde los necesites.
- **Nueve habilidades nuevas para tu negocio,** cada una lee primero lo que ya sabe de ti y te pregunta una sola vez lo
  que falta:
  - **Contacto en frío:** encontrar y calificar prospectos, el regalo que abre la puerta y tus 5 números. Nunca manda
    nada sin tu sí sobre ese texto.
  - **Marketing:** tu avatar, tu mensaje, tus ganchos, tu página de ventas y textos con tu voz.
  - **Tu marca:** tu guía de colores, letras, logo y estilo de imágenes; si no tienes marca, Levy te propone dos
    direcciones y tú eliges.
  - **Números del negocio:** conectas tu Stripe, Polar, Hotmart o una hoja de cálculo y Levy mide sin inventar: lo que
    falta dice «sin dato», nunca cero.
  - **Finanzas:** tu dinero llevado platicando, en archivos de tu computadora, con su cierre del mes.
  - **Intel:** tus referentes pasados a texto con cita y minuto exacto, y cómo estudiar a un competidor sin copiarlo.
  - **Embudos:** el embudo de tus competidores y el tuyo ideal, con evidencia.
  - **YouTube:** de la idea al guion, el título, la miniatura y lo que aprendes de cada video.
- **`code-animation` ahora se llama `god-animation`, y creció.** Además de animaciones y páginas vivas: el video que
  explica un tema (con sus reglas para no inventar nada), los tres cortos verticales de cada video largo y el pergamino,
  la página que se explica sola. Levy anota cada pieza en `mi-negocio/animaciones/BITACORA.md` y lo que te gusta dos veces
  lo vuelve regla en `MI-OFICIO.md`, así aprende tu gusto sin que una actualización lo borre.

**Qué tienes que hacer**
- Actualizar («jala los últimos cambios») y decirle a Levy «prepárame la radiografía de <tu cliente>». Al terminar,
  «ahora muéstraselo»: abre el mapa en tu Lienzo y recórrelo con el dueño.
- Para Competencia: en Extensiones, «Instalar», y dile a Levy tu nicho. Te pide tu llave de YouTube (gratis) la
  primera vez.
- Si habías cambiado algo dentro de `.claude/skills/code-animation/`, la actualización te lo enseña como choque: pasa
  tus líneas a `mi-negocio/animaciones/MI-OFICIO.md` y deja que la carpeta vieja se vaya.

## v0.2.29 · 18 nov 2026 · Atajos con Ctrl en Windows y cuatro mejoras que tú prendes

**Qué trae**
- **En Windows (y Linux), los atajos van con Ctrl.** Ajustes › Atajos, la ayuda de `?` y los títulos de los botones
  dicen Ctrl, Alt y Shift en vez de `⌘`, `⌥` y `⇧`, y los atajos responden: Ctrl+B abre y cierra el panel,
  Ctrl+Shift+B la barra de conversaciones, Ctrl+Alt+B saca la pestaña del panel a su propia ventana y Ctrl+, abre
  Ajustes. Antes esperaban la tecla de Windows, que el sistema se queda. Escribiendo, en el Lienzo o en una pizarra,
  Ctrl+B sigue siendo negrita, y lo que escribes con AltGr (@, #, [, ]) no dispara nada. En Mac todo sigue igual.
- **Ajustes › Mejoras, nueva sección:** un interruptor por mejora. **Todas vienen apagadas** y, apagadas, Arbrain se
  queda exactamente como estaba. Lo que prendas vale en todas tus ventanas y en tu teléfono.
  - **Panel derecho que se pliega:** un asa en el borde para esconderlo y volver a mostrarlo, y la tecla `]` (fuera
    de un campo de texto), como `[` con las conversaciones.
  - **Micrófono y «+» mientras trabaja:** dictas o adjuntas sin esperar a que Levy termine; entra a la fila, como lo
    que escribes.
  - **Nota de voz como borrador:** al detener la grabación, lo que dijiste queda escrito en tu mensaje para corregirlo,
    sumarle texto, fotos u otra nota, y lo mandas con Enviar. Si prefieres que se mande sola, en Ajustes › Voz
    está «Enviar la nota de voz al detenerla».
  - **Elegir la voz de LemonFox:** con tu llave de LemonFox guardada, en Ajustes › Voz eliges entre sus voces en
    español (hombre o mujer) la que te lee las respuestas, y la escuchas antes con «Probar» (con la app en español).
- **El aviso del sistema en Windows ya no se rompe** cuando la respuesta de Levy trae comillas tipográficas (’).
- Los atajos de Windows y las cuatro mejoras son el aporte de un fundador de la cohorte. Gracias.

**Qué tienes que hacer**
- Actualizar («actualiza mi Arbrain»). No pierdes nada tuyo.
- Todo viene apagado: préndelo en Ajustes › Mejoras (Ajustes se abre con Ctrl+, en Windows y con ⌘, en Mac).

## v0.2.28 · 16 nov 2026 · Windows sin secciones en blanco, tus habilidades a la vista y «Ver tu cerebro»

**Qué trae**
- **En Windows, el Lienzo, los documentos y el Taller ya abren.** Las piezas vivas del Lienzo (las páginas HTML que
  Levy pone dentro de un lienzo), lo que Levy te muestra en el panel, abrir un archivo desde el Explorador y
  Taller › Memoria (Habilidades, Documentos e Instrucciones) salían en blanco o con un error: Arbrain comparaba las
  rutas como si tu computadora fuera una Mac. Ya entiende las rutas de Windows (`C:\Users\…`).
- **Tus habilidades, con nombre y apellido.** Taller › Memoria › Habilidades lista cada habilidad con para qué sirve y
  si «Viene con Arbrain» o es «Tuya» (las que creaste tú). Sale aunque tu memoria todavía esté vacía, y la cifra de
  memorias de arriba ya no se queda en «—».
- **«Ver tu cerebro» funciona.** En Taller › Memoria, el mapa de tu cerebro (memorias, habilidades y documentos) ya se
  pinta; antes decía «El servidor respondió 404». Si un día no puede leerlo, te dice qué pasó y qué hacer.
- **Tu negocio, Estrategia y Business Intelligence leen tu cerebro en la app instalada** (Windows y Mac). Buscaban tus
  archivos en la carpeta equivocada y salían vacíos o con «No se encontró la raíz del cerebro».
- **Levy vuelve a dibujar en tu Lienzo.** «Dibújame el mapa de mi negocio» crea el lienzo; la habilidad `canvas`
  apuntaba a una dirección que no era la de tu app.
- **Una frase en vez de un blanco.** Si el Lienzo no puede leer tus lienzos, lo dice (antes decía «Aún no hay
  lienzos»). En Windows la terminal de abajo todavía no existe: ahora te lo dice y te da la salida (pedirle el comando
  a Levy o abrir PowerShell en tu carpeta).
- **Lo que sigue igual en Windows:** Ajustes › Atajos pinta los símbolos de Mac (`⌘`, `⌥`); es solo la etiqueta.

**Qué tienes que hacer**
- Actualizar («actualiza mi Arbrain»). No pierdes nada tuyo. Si después de actualizar ves alguna sección en blanco,
  dile a Levy cuál y en qué sistema estás.

## v0.2.27 · 15 nov 2026 · Arbrain en inglés

**Qué trae**
- **Ajustes › Idioma: Español o English.** Toda la app cambia de idioma: pantallas, chat, panel, calendario, Taller,
  Tu negocio, Business Intelligence, bandeja de decisiones, avisos, el recorrido de bienvenida y la voz (voz y dictado
  en inglés de EE. UU.). Fechas y números en formato de EE. UU. Levy te contesta en el idioma que elijas desde la
  siguiente conversación; las que ya tenías conservan el suyo.
- **Para instalarle Arbrain a un cliente que habla inglés:** desde la primera pantalla puede elegir English, y la copia
  en inglés nace con su cerebro, su memoria semilla y sus manuales en inglés.
- **Lo que todavía llega en español:** las skills, los prompts de instalación de la app y la guía de instalación
  publicada (con sus capturas y su video) llegan en inglés en las próximas versiones. Mientras tanto Levy usa sus
  skills en español y te contesta en inglés. Los textos legales del primer arranque se quedan en español: son los
  que valen.
- **El visor de documentos abre Word, Excel y CSV.** Tablas grandes con ordenar, filtrar por columna, buscar y suma o
  promedio de lo que seleccionas; Word con índice y búsqueda; y el PDF se lee como libro, con su índice y el capítulo
  en curso. Todo se lee en tu computadora. Botón «Abrir en su app» para el original.
- **Botón «Descargar»** en el visor: baja el archivo original (video, audio, PDF, imagen, documento) para verlo en otro
  aparato.
- **Taller › Agentes:** cada agente que terminó trae «Ver resultados» (su resumen y lo que entregó: imágenes, videos,
  PDFs, páginas), una palomita de «Recibido» y una X para cerrarlo, para que no se te acumulen.
- **Calendario:** en el Día ya puedes arrastrar un evento a otra hora, como en la Semana. Si el evento tiene invitados,
  te pregunta antes de moverlo, porque ellos verán la nueva hora.
- **La conversación, más cómoda:** botones, letra y compositor un poco más grandes; las pestañas del panel se ven más
  limpias.
- **Lienzo:** los capítulos se agrupan en temas con nombre, con un minipanel abajo a la derecha para saltar entre ellos.
- **Arreglos:** la campana ya abre en tu navegador los enlaces de fuera y «Te toca decidir» trae todas las tarjetas
  pendientes de la bandeja; pausar el lector ya no cierra su barra; en el teléfono, el lector, el dictado y los videos
  gastan menos datos.

**Qué tienes que hacer**
- Actualizar («actualiza mi Arbrain»). Para cambiar el idioma: Ajustes › Idioma. Si cambias a English, abre una
  conversación nueva para que Levy te conteste en inglés.

## v0.2.26 · 9 nov 2026 · Presentaciones como las de las clases, con una frase

**Qué trae**
- **Dile a Levy de qué es, y ya.** La skill `presentaciones` se renovó por completo. Dile «hazme una presentación de…» y Levy
  lee tu negocio, usa tu marca (si no tienes, elige él el diseño), te enseña el guion en un solo mensaje y, con tu sí, te la
  entrega abierta y lista para darla. No escoges colores ni tocas código.
- **Cada presentación tiene su propio mundo.** Un fondo vivo que la une de principio a fin, una sola frase por clic, dibujos
  que se mueven y enseñan la idea, y una línea que avanza contigo. Lo mismo que has visto en las clases, con tus colores y
  tus palabras.
- **Levy no te pone palabras en la boca.** Te marca qué ideas son suyas para que te quedes solo con las que puedas defender, y
  no inventa cifras ni testimonios.
- **Un solo archivo que abre con doble clic,** sin internet y con las letras adentro: se ve igual en cualquier computadora.
- **Tu vista de presentador, mejorada (tecla P):** tus notas de cada clic, lo que sigue, tus bloques de tiempo y si vas a
  tiempo. También puede llevar videos y un botón para que tu público copie un ejercicio.
- **Arreglado:** el botón «Siguiente» de la vista de presentador avanzaba dos clics de golpe.
- **Cámbiala hablando:** «cámbiale la lámina 5», «ponla más corta», «usa estos colores». Levy la revisa y te la vuelve a abrir.

**Qué tienes que hacer**
- Actualizar («actualiza mi Arbrain»). Luego dile a Levy «hazme una presentación de [tu tema] para [tu público]». Si te sale un
  permiso para correr su revisor, elige **Permitir siempre** y no te lo vuelve a pedir. Tus presentaciones anteriores se
  quedan como estaban.

## v0.2.25 · 9 nov 2026 · Tu oferta con Levy, Business Intelligence y Tu negocio

**Qué trae**
- **Tu oferta en 11 piezas, con Levy.** Dile «vamos a armar mi oferta» y Levy la construye contigo pieza por pieza:
  avatar, promesa, vehículo, nueva oportunidad, dolores y deseos, urgencia y escasez, diferenciación, bonos, garantía,
  precio, y tu pitch con su gran dominó. No tienes que memorizar los libros: en cada pieza te explica qué es, te da un
  ejemplo y te pregunta; tú escribes primero y él la afila contra la prueba de una pieza bien hecha. Lo que todavía no
  sepas queda «sin dato» y siguen. Al final te da tu oferta en 2 o 3 renglones.
- **Lee lo que ya escribiste.** Lo que ya tengas en `project/mi-negocio/` (tu nicho, tu promesa, tu precio…) Levy lo
  confirma en vez de preguntártelo otra vez. Tu oferta queda en `project/mi-negocio/02-oferta.md`, con el estado de
  cada pieza (borrador o firmada), y también cuenta para el paso «Tu oferta» de Tu primer día. Dile «califica mi
  oferta» y te dice cuál es tu pieza más floja.
- **Business Intelligence, en el menú «+».** Le preguntas en español a tu negocio y Levy te contesta con una gráfica
  que se vuelve a calcular sola cada vez que la abres. Cada número trae lo que es normal para ti (sus 28 días
  anteriores) y, si se sale, sube una alarma: roja si duele, dorada si es buena, con qué pasó, por qué creemos y qué
  haría Levy. El cuello de tu embudo se ve arriba. Son doce preguntas que tiene cualquier negocio: ventas, lo que entró
  (por día y en el mes contra el pasado), ticket promedio, clientes nuevos, interesados, entregas, gastos, bajas, lo
  que más se vende, de dónde llega la gente y del interesado al cliente.
- **Lee tus números de donde ya viven:** un CSV o un Excel que exportas (de tu punto de venta, tu hoja de cálculo o tu
  CRM) o tu base de datos Postgres o Supabase. Solo lee, nunca escribe. Las llaves de una base van en
  `.claude/bi.env`, nunca en tu memoria. Dile a Levy «conecta mis fuentes de Business Intelligence».
- **Tu negocio › El pulso, en el menú «+».** Seis órganos de tu negocio (marketing, venta, mente del comprador,
  entrega, finanzas y sistemas). Cada uno enseña su número en cuanto conectas su fuente; mientras tanto dice
  «Conecta tu fuente» y qué lo conectaría. Nunca un cero inventado.
- **Para practicar antes de tu primer cliente:** dile a Levy «siembra el ejemplo de Business Intelligence» y llega un
  café ficticio con 130 días de ventas, pedidos y gastos, con una caída el último día para que veas la alarma. No toca
  tus archivos: solo crea los que todavía no tienes.
- **La pestaña de Business Intelligence se queda** en tu panel cuando cambias de conversación.
- **En el teléfono, cierras y vuelves a donde estabas:** al reabrir Arbrain regresa a la conversación que tenías
  abierta.

**Qué tienes que hacer**
- Actualizar («jala los últimos cambios»). Para tu oferta, dile a Levy «vamos a armar mi oferta». Para tus números,
  abre «+» › **Business Intelligence** o **Tu negocio** (si no los quieres, pon `ARBRAIN_PANEL_NEGOCIO=0` en el
  `arbrain.env` de la app).

## v0.2.24 · 8 nov 2026 · Tu primer día

**Qué trae**
- **Tu primer día, en el Taller.** Al terminar la bienvenida, Levy te lleva en cinco pasos a meter tu negocio en tu
  cerebro (tu negocio, tu oferta, tu embudo, tus primeras 2 rutinas y tu primera habilidad) y el Taller te muestra
  cuánto te falta. Si no lo quieres, pon `ARBRAIN_PRIMER_DIA=0` en el `arbrain.env` de la app.
- **«＋ Nuevo lienzo».** Arriba de tus lienzos: en blanco, una clase (título y tres bloques ya armados) o desde una
  plantilla, y nace en la carpeta que tengas abierta. Las carpetas nuevas piden nombre, «Recientes» te deja a la mano
  los últimos que abriste, sueltas un lienzo sobre una carpeta para moverlo (o «Mover a…» en el menú ⋯) y
  **«Pídele a Levy»**, dentro del lienzo, le manda tu pedido al chat con ese lienzo ya nombrado.
- **Cola por memoria.** Si tu computadora se queda sin memoria libre, la rutina o el agente que iba a salir espera su
  turno en vez de trabarla, y sale solo, en orden, cuando hay aire. La ves en Taller › Agentes › **En cola por
  memoria**, donde puedes cambiar el orden o pulsar «Lanzar ya». Nunca se queda atorada: a los 15 minutos sale igual.
- **Tus conversaciones, en tus dos máquinas.** Si usas el modo espejo (tu computadora y tu servidor), la lista de
  conversaciones es una sola: lo que hablas en una aparece en la otra y Levy sabe lo que se habló allá, aunque nadie
  esté usando el servidor. Ajustes › Máquinas te dice en una línea si están al día.
- **La skill `code-animation` también responde a «god animation».**
- **Levy ordena tus conversaciones.** Pídele que las liste, les cambie el nombre, las fije o las desfije, o que le
  escriba a una que ya existe.
- **La barra de la izquierda, solo para conversaciones.** Loops, Habilidades y Artefactos viven en el Taller.
- **«Esperan tu toque», dentro de HOY.** Lo que Levy espera que apruebes vive en la tarjeta HOY, junto a tus tareas,
  agrupado por persona y con Sí y No a un toque. Lo que se vence no se ejecuta nunca: queda en «Lo que hice solo» como
  «Caducó sin enviar».
- **Cuando Levy usa la pantalla**, ves en el chat cuánto lleva, en qué paso va y los botones «Detener» y «Tomar el
  control».
- **Contesta a un agente desde su ficha.** Cuando un agente del Taller te hace una pregunta, su detalle muestra qué
  preguntó, una caja para contestarle y «Visto», sin abrir la terminal.
- **El visor de video, más firme.** Llena el panel sin hueco debajo y cabe aunque tengas la interfaz con zoom; las
  flechas adelantan o atrasan 5 segundos (con Shift, un fotograma) y Esc sale de pantalla completa; en grande ya no se
  traba ni parpadea; un reinicio de tu Arbrain ya no deja congelado el video que tenías abierto, y si algo falla te dice
  por qué con «Reintentar». Si tu computadora tiene ffmpeg, al pasar por la barra ves la miniatura de ese momento.
- **Prioridades en HOY, como en Todoist.** El círculo de cada tarea lleva el color de su prioridad (rojo, naranja, azul o
  gris) y la cambias con la bandera al pasar el mouse, con clic derecho o con las teclas 1 a 4. Si un criterio de tu
  objetivo y una tarea dicen lo mismo, se ven como una sola fila.
- **Si tu llave de Anthropic se queda sin crédito y tienes guardada la de OpenRouter**, el chat te dice cómo pasarte a ella.
- **Arreglos que se notan:** el mensaje que mandas mientras Levy trabaja se ve igual que uno normal; con la
  computadora saturada ya no se pierde el «pensando» ni hace falta reiniciar; una vista que ya tienes abierta a la
  izquierda no te regresa al principio del chat; en el visor, Espacio pausa el video, la velocidad ya no parpadea y
  tocar un video o ponerlo en pantalla completa no te saca de la carpeta; en el teléfono, tocar un párrafo vuelve a
  leer desde ahí, y con el teléfono en horizontal el chat tiene una sola cabecera y el campo abajo.

**Qué tienes que hacer**
- Actualizar («actualiza mi Arbrain»). Si usas el modo espejo, actualiza tus dos máquinas para que compartan las
  conversaciones.

## v0.2.23 · 4 nov 2026 · El modelo sin filtro y la skill de animación

**Qué trae**
- **El modelo sin filtro, con tu propia llave.** En el selector de modelo aparece **DeepSeek V4.1 Flash · abliterated**:
  un modelo abierto que no se niega a responder, con tu mismo cerebro y tus herramientas, en una conversación aparte.
  No es Claude y lo pagas tú por uso en abliteration.ai. Los frenos de tu Arbrain siguen (permisos, la pregunta antes de
  mandar mensajes, borrar o publicar, y nada de dinero).
- **Manual paso a paso** en Ajustes › **Sin filtro**: crear tu cuenta en abliteration.ai, sacar tu llave, pegarla y
  elegir el modelo. Levy también lo tiene (dile «quiero conectar el modelo sin filtro»).
- **Un aviso más limpio.** Ya no hay franja roja arriba del chat: mientras estés en sin filtro, el selector de modelo
  es una píldora roja.
- **Skill nueva: `code-animation`.** Animaciones y videos hechos con código (imagen, música y efectos en la misma línea
  de tiempo) y HTML vivos que se tocan. Pídele a Levy «haz una animación de…» o «sorpréndeme».
- **La biblioteca sale de la app.** El botón de libro y los cuatro libros dejan de viajar dentro de tu copia.

**Qué tienes que hacer**
- Actualizar («jala los últimos cambios»). Si quieres el modelo sin filtro, abre Ajustes › Sin filtro y sigue los pasos.

## v0.2.22 · 4 nov 2026 · Las portadas de los libros

**Qué trae**
- **Las portadas de los cuatro libros.** En la 0.2.21 los libros se abrían bien pero salían sin su portada,
  porque el empaquetado se dejaba fuera los `.webp`. Ya viajan dentro de tu copia.

**Qué tienes que hacer**
- Actualizar y abrir la biblioteca. Nada más.

## v0.2.21 · 4 nov 2026 · Los libros, dentro de tu Arbrain

**Qué trae**
- **La biblioteca ya está en tu Arbrain, con los cuatro libros completos.** El botón de libro (abajo a la
  izquierda, junto a tu perfil) abre: **$100M Ofertas** (español), **$100M Leads**, **$100M Money Models**
  y **La Vía Rápida del Millonario** (español). Se leen ahí mismo, del principio al final, sin resumen y sin
  salir de la app; desde la computadora o el teléfono, y se queda en el libro donde lo dejaste.
- **Nada que instalar aparte.** Los libros viajan dentro de tu copia y se abren sin internet después de la
  primera carga.

**Qué tienes que hacer**
- Actualizar y abrir el botón de libro. Si venías leyendo algo en la biblioteca, se abre donde lo dejaste.

## v0.2.20 · 2 nov 2026 · Tu servidor, más sólido

**Antes de actualizar, solo si tu Arbrain vive en tu servidor y todavía no pasaste por la 0.2.18**
- Si instalaste Arbrain **solo en tu servidor** (o en espejo con tu servidor) con la v0.2.17 o antes y no has
  actualizado desde entonces, «actualiza mi Arbrain» se detiene con `FALLA` y `refs/heads/main` («unknown revision»):
  a tu copia le faltaba la rama `main`. Dile a tu Levy **en el chat de tu servidor** que corra esta línea una sola vez,
  con tu versión (la que te dice «¿qué versión tengo?»), y después «actualiza mi Arbrain»:
  ```
  git -C ~/Arbrain branch main v0.2.17
  ```
  Probado en un servidor real desde la 0.2.16 y la 0.2.17 (1 nov). Si ya estás en la 0.2.18 o después, no hace falta.

**Qué trae**
- **Levy usa una pantalla en tu servidor, y tú la ves en vivo.** Si tienes Arbrain solo en tu servidor, Levy ya puede
  abrir sitios en su propio Chrome ahí, leerlos y llenar formularios con tu computadora apagada. Lo miras desde tu
  Arbrain o tu teléfono en Ajustes › Computer use › «Ver la pantalla de tu servidor»: solo mirar, solo por tu red
  privada (Tailscale) y con tu sesión; nada nuevo queda abierto a internet. Enviar, pagar, borrar o publicar siguen
  esperando tu pedido en el chat o tu clic. La pantalla se enciende cuando Levy la necesita y se apaga sola tras 30
  minutos sin uso.
- **Escribir en un campo «Dirección» o «E-mail» de una página ya no se frena por error.** Levy confundía esos campos
  con la barra de direcciones del navegador (en Mac y Windows también). Y la tarjeta para escribir tu correo o tu
  teléfono en un formulario ya no dice «enviar».
- **Tu servidor se respalda solo en tu GitHub.** Si tienes Arbrain solo en tu servidor, ahora puedes pedirle a Levy
  (desde Claude Code de tu computadora) «respalda mi servidor en GitHub»: tu memoria y tu plan se suben a un
  repositorio privado tuyo cada 5 minutos. En una instalación nueva te lo ofrece con una sola pregunta, y tu servidor
  aparece en tu red de Tailscale como `arbrain`.
- **Tu servidor ya no se traba al compilar.** Si Arbrain se compila en tu servidor (por ejemplo, si cambiaste el código
  de la app), los archivos vacíos que deja ahí el aislamiento de Claude Code ya no lo detienen.
- **«Actualiza mi Arbrain» ya no guarda la caché de Python** que crean los ganchos (`__pycache__`): no es tuya, ensuciaba
  tu historial y en el servidor se leía como código cambiado. Si ya estaba guardada, sale de git sola al actualizar.
- **Tu calendario siempre abre en hoy.** La línea de la hora se ve siempre y cruza todas las columnas por encima de
  los eventos. La Semana abre en la semana de hoy: una fecha a la que navegaste (o que Levy te mostró) vale mientras
  usas la app, no días después, y si cambia el día con la app abierta vuelve sola a hoy. Al volver del Taller, la
  Semana ya no se desfasa.
- **Ves a tus subagentes desde que nacen.** Mientras un subagente prepara su copia del código (puede tardar unos
  minutos), el Taller ya lo muestra como «Preparando» en vez de «Nadie trabaja ahora». Y la tarjeta del chat cuenta solo
  los que de verdad arrancaron: un intento fallido o repetido ya no suma a «Lanzando N».
- **El lienzo se abre con un clic de trackpad.** En la app de la Mac, un clic en el árbol de lienzos con el dedo
  ligeramente corrido se tomaba por arrastre y el lienzo no abría. Y en «Mostrar en el lienzo» hay dos interruptores
  nuevos, Minimapa y Zoom, para presentar a puro lápiz.
- **Cuando apruebas una acción en su tarjeta, Levy lo sabe.** Antes, tras aprobar una tarjeta, podía decirte que no
  te habían salido tarjetas o que «tal vez verías alguna». Ahora el resultado de lo que hizo con sus manos dice que
  corrió porque tú la aprobaste, y te lo cuenta así.

**Qué tienes que hacer**
- Dile a Levy «actualiza mi Arbrain».
- Solo si tu Arbrain vive en tu servidor y quieres la pantalla: después de actualizar, desde Claude Code de tu
  computadora dile «instala la pantalla virtual en mi servidor». Pone al día la copia de tu servidor (con la firma
  verificada) e instala la pantalla y Google Chrome de sus repositorios oficiales, una sola vez. Luego, en tu Arbrain:
  Ajustes › Computer use › encender.

## v0.2.19 · 1 nov 2026 · Tu Levy piensa como estratega, te enseña tu app y te reporta solo

**Qué trae**
- **Levy, el estratega.** Tu Levy ahora piensa y habla como Hormozi: trabajo es igual a resultados, una sola
  cosa al 100 %, mejor es mejor que nuevo. Si le pides algo que no mueve tu meta, te lo dice una vez y con argumento;
  tú decides. ¿Prefieres otro mentor? Dile «háblame como…» y lo cambian juntos.
- **Tu recorrido de bienvenida.** Levy te enseña tu Arbrain en capítulos cortos: la app, cómo piensa, tu meta, tu
  retrato, tu día, tu memoria, tus manuales, tus rutinas y el freno. Se ve una sola vez; lo puedes pausar o saltar. Si
  ya usabas Arbrain, te enseña solo lo nuevo.
- **Siete rutinas listas, en pausa.** Reporte de la mañana, cierre del día, revisión de la semana, reporte del mes
  contra tu meta, prepara tus reuniones, seguimiento de clientes e ideas para publicar. Actívalas en un clic en
  Taller › Rutinas; cada una deja su reporte y te avisa en tu computadora y en tu teléfono. Nunca envían nada por ti.
- **Tus metas llegan a tu cerebro.** Conecta con arbrain.ai en un clic (Ajustes › Privacidad › «Conectar con
  arbrain.ai»): tu expediente, tu meta a 90 días y tu camino llegan a tu Levy, y con ellos arma el borrador de tu
  retrato. El token nunca pasa por el chat.
- **Tu día, al día con Google y Todoist.** Si conectaste tu Google Calendar o Todoist, el resumen de tu día los trae
  solo, en modo lectura: Levy nunca escribe en ellos por ahí.
- **Tu correo y tu agenda, con criterio.** Nueva habilidad `google-workspace`, con el método de correo y agenda
  que compartió un fundador de la cohorte: nunca envía ni borra, solo archiva; distingue tus bloques propios de tus
  compromisos reales; y te arma el resumen diario. El manual de Google se reescribió paso a paso.
- **Cuatro manuales nuevos:** tu estratega, tu día sincronizado, tu retrato y tu memoria.
- **Tu agenda ya no sale «vieja».** Levy dejaba de confiar en el resumen de tu día a los tres minutos y te pedía
  confirmar el calendario casi en cada pregunta. Ahora sabe que la foto es de hoy y sigue siendo la que arma Arbrain;
  solo te avisa si es de otro día o si cambiaste tu plan después.
- **Levy conoce bien tu app.** Su manual decía que no tenías calendario, hábitos, avisos ni voz. Ahora sabe lo que tu
  Arbrain trae (calendario con objetivos y hábitos, dictar y Escuchar, tu teléfono y sus avisos, tus Ajustes) y las
  herramientas con las que te enseña cosas en el chat.
- **Menos vueltas al delegar.** Cuando un trabajo largo no podía correr como flujo, Levy intentaba una herramienta que
  tu edición no tiene; ahora va directo a sus subagentes. `autoresearch` y el orquestador de `goal-compiler`
  guardan su trabajo en tu rama `mi-arbrain`, nunca en la copia del autor, así que ya no estorban tu siguiente
  actualización.
- **Cinco reglas nuevas en cómo trabaja Levy.** Una pregunta tuya recibe su opinión y espera tu sí («preguntar no es
  firmar»); mide el antes y el después de tus clientes sin rellenar huecos ni mezclar periodos; revisa que un
  subagente siga vivo antes de decirte que sigue trabajando; encarga mejor a sus subagentes y a las imágenes; y
  cuando algo falla, lo arregla con la forma que evita que vuelva a pasar.
- **Sus manos no se rinden con una lista larga.** Si lees con él el CRM o el correo web de un cliente, prueba otro
  camino cuando uno no avanza (desplazar, teclas, el buscador del sitio, la dirección directa), no se salta elementos
  y, si para, te dice qué probó.
- **Codex te conoce igual que Claude.** Si abres tu cerebro con Codex, recibe tu retrato, tu meta a 90 días y tu
  camino en el programa, además de tu memoria y tu agenda.

**Qué tienes que hacer**
- Dile a Levy «actualiza mi Arbrain».
- Al abrir, toca «Ver las novedades» (o «Empezar el recorrido» si eres nuevo).
- Conecta con arbrain.ai en Ajustes › Privacidad › «Conectar con arbrain.ai».
- Las rutinas corren solas con una llave en Ajustes › Llaves; con la suscripción de Claude, pruébalas con «Probar una vez».

## v0.2.18 · 31 oct 2026 · Los avisos de Levy llegan a tu teléfono y los textos legales quedan en su versión final

**Antes de actualizar, solo si tu Arbrain vive en tu servidor**
- Si instalaste Arbrain **solo en tu servidor** (o en espejo con tu servidor) con la v0.2.17 o antes, «actualiza mi
  Arbrain» se detiene con `FALLA` y `refs/heads/main: unknown revision`: a tu copia le faltaba la rama `main`. Dile a
  tu Levy **en el chat de tu servidor** que corra esta línea una sola vez, y después «actualiza mi Arbrain»:
  ```
  git -C ~/Arbrain branch main v0.2.17
  ```
  Si «¿qué versión tengo?» te dice otra (por ejemplo 0.2.16), cambia el número. No borra ni mueve nada tuyo: solo
  marca cuál es la versión que ya tienes. Desde esta versión, las instalaciones de servidor nacen con esa rama y, si
  falta, «actualiza mi Arbrain» la pone solo. En tu computadora no tienes que hacer nada.

**Qué trae**
- **Levy te avisa en el teléfono.** Con tu Arbrain en el teléfono (`Pon mi cerebro en mi teléfono`), activa en
  Ajustes › **Notificaciones** y te llega un aviso cuando: Levy espera tu decisión (algo quedó en tu cola; mientras,
  sigue con lo demás), una rutina terminó sola (con lo que dejó o, si falló, por qué) y una respuesta larga terminó
  con la app cerrada. Uno por cada cosa, sin repetirse; al tocarlo se abre esa conversación o Taller › Rutinas.
- **«Enviarme una prueba».** Un botón para comprobar que te llegan, y «Desactivar» para apagarlos en ese teléfono.
- **iPhone, paso a paso.** La sección te dice lo que necesita Apple: iOS 16.4 o más, Tu Arbrain en la pantalla de
  inicio y entrar por tu dirección de Tailscale (la que empieza con `https://`). En la computadora te explica que los
  avisos se activan en el teléfono.
- **Tus avisos son tuyos.** Tu Arbrain genera sus propias llaves de avisos la primera vez que arranca y las guarda en
  su carpeta privada; los avisos salen de tu computadora (o tu servidor) directo a tu teléfono. Solo tu Levy puede
  mandarlos: ni otra instalación ni los agentes.
- **Textos legales en su versión final.** El aviso de privacidad, los términos, la licencia y el texto del modo
  Autónomo ya no son borrador: se revisaron cláusula por cláusula, el aviso dice quién es el responsable de tus datos
  y describe «Conectar con arbrain.ai». Por eso la app te pide aceptarlos otra vez (abajo, «Qué tienes que hacer»).
- **Aceptar textos nuevos son dos pasos, no toda la bienvenida.** Si ya la habías terminado, Arbrain abre directo en
  los textos legales y luego en cuánto te pregunta Levy, y vuelve a tu chat. No repites tu nombre, tus llaves ni lo
  demás.
- **Salir de una pantalla de error, de verdad.** Si una pantalla falla, «Recargar» e «Ir al inicio» limpian lo que el
  navegador guardó de esa vista antes de volver a cargar; ya no te regresan al mismo error. Tus borradores del chat,
  tus comentarios sin mandar, tu tema y tus envíos pendientes se quedan. Esas pantallas (error y «sin sesión») ahora
  se ven como la bienvenida, oscuras y con la tecla ámbar.
- **Tu Levy lee un error hasta el código.** Si una pantalla falló, tu Levy puede traducir el rastro que quedó en tu
  carpeta de datos al archivo y la línea exactos de tu versión (`scripts/soporte`), para entender qué pasó.
- **El lector de voz no se come palabras.** Ninguna regla se salta texto (negritas con dos puntos, fechas, listas y
  enlaces se leen bien). Si un tramo de audio no llega, lo reintenta y sigue desde la palabra exacta; si toca leer con
  la voz del sistema, la tuya vuelve en el párrafo siguiente. Tocar una palabra empieza a leer desde ahí, y el primer
  audio sale antes.
- **El chat ya no salta al escribir.** Teclear en el campo de escribir no mueve el hilo, ni con un texto largo.
- **Levy abre una conversación aparte.** Cuando un tema merece su propio hilo, tu Levy puede abrir una conversación
  nueva, fijada arriba en tu lista, con su primer mensaje ya escrito, y seguir ahí.
- **Tus lienzos con vista previa.** Las miniaturas de tus lienzos se guardan en tu carpeta de datos y se ven en la
  lista, sin imágenes rotas.
- **Detalles.** La leyenda del calendario dice «Calendarios» (ya no da por hecho Google). La bienvenida es oscura por
  defecto, con el mismo botón ámbar que el chat.
- **Menos cosas que no eran para ti.** La edición de video llega en una versión próxima: su skill viajaba antes de
  tiempo y tu Levy la ofrecía; ya no está en tu copia.

**Qué tienes que hacer**
- Si tu Arbrain vive en tu servidor y estás en la v0.2.17 o antes: primero la línea de arriba.
- Dile a Levy «actualiza mi Arbrain».
- Al abrir Arbrain después de actualizar, **acepta otra vez los textos legales** (paso 1 de 2). Si usabas el modo
  **Autónomo**, en el paso 2 marca otra vez sus dos casillas: mientras no lo hagas, Levy trabaja en «Automático en mi
  carpeta» (dentro de tu cerebro y tus carpetas no te pregunta; lo demás te llega como tarjeta en tu cola y, si
  activaste los avisos, al teléfono).
- En tu teléfono, abre **Tu Arbrain** desde la pantalla de inicio › Ajustes › **Notificaciones** › **Activar
  notificaciones**, acepta el permiso y toca **«Enviarme una prueba»**.
- En iPhone: si agregaste Tu Arbrain a la pantalla de inicio desde otra dirección que no empieza con `https://` y
  termina en `.ts.net`, bórralo y vuelve a agregarlo desde la dirección de Ajustes › Tu cerebro en el teléfono.

## v0.2.17 · 30 oct 2026 · Tu servidor en Ubuntu 24.04 vuelve a responder y entrar con Claude es un clic

**Qué trae**
- **Levy responde en tu servidor con Ubuntu 24.04.** En un servidor recién rentado (por ejemplo Hostinger), Ubuntu
  24.04 no dejaba arrancar el aislamiento de Claude Code y el chat y tus rutinas no respondían. La instalación de tu
  nube ahora le da a ese aislamiento solo el permiso que necesita, y sobrevive a los reinicios.
- **Tu servidor a tu hora.** Un servidor nace en hora universal (UTC) y tus rutinas corrían a deshoras. Al instalar se
  le pone tu zona horaria (por ejemplo, la de Ciudad de México).
- **Entrar con tu cuenta de Claude en tu servidor, sin pelearte con el enlace.** El enlace largo para entrar se repite
  solo, en su propio renglón y listo para abrir de un clic o copiar completo. En la terminal de Arbrain cualquier
  enlace se abre con un clic en tu navegador, aunque ocupe varios renglones.
- **Si la conexión se corta a mitad, retomas donde ibas.** El comando para conectar tu servidor mantiene viva la
  sesión mientras buscas tu llave, y si aun así se corta, volver a correrlo salta lo que ya quedó (tu cuenta de Claude,
  tu llave con tope) y sigue con lo que falta.
- **Tu primer mensaje siempre sale.** Si conectaste tu cuenta de Claude y todavía no elegiste modelo, Levy responde
  con Opus 5.5 (o con el modelo de tu cuenta si tu plan no lo trae) en vez de quedarse en «No se pudo confirmar el
  modelo Claude». Lo que elijas en el selector sigue mandando.
- **Tu teléfono abre directo.** Tu Arbrain instalado en la pantalla de inicio ya no se queda en blanco si la
  bienvenida no ha terminado o tu sesión venció: te lleva a donde toca. Su ícono es el de la marca, oscuro y sin texto.
  Y si entras desde tu servidor, la página para entrar te dice de dónde sale tu código (tu Claude Code o
  `nube.sh codigo`), no «tu computadora».
- **El aislamiento de Claude Code completo en tu servidor.** La instalación pone también `socat` (sin él, Ajustes
  decía que el aislamiento no estaba disponible) y `nube.sh estado` te dice si está completo.
- **Actualizar en tu servidor, limpio.** «Actualiza mi Arbrain» en tu servidor deja que su servicio lo vuelva a
  arrancar con la versión nueva, en vez de arrancar otro aparte, y no intenta instalar la app de escritorio ahí.
- **El chat, más limpio.** Cuánto te pregunta Levy (Autónomo o Preguntar) y «Pausar todo» viven ahora en el botón del
  modelo, abajo en el campo de escribir; ya no hay píldora ni botón flotante encima del chat. Si pausas, la franja de
  pausa sigue a la vista. Y quitamos el botón «Resumen» de las respuestas largas: «Escuchar» sigue igual.
- **El espejo vuelve a llevar tu día.** Con tu Arbrain en espejo, la máquina que no manda recibe otra vez el resumen
  de tu día (`now.md`) que arma la que manda; desde la v0.2.16 se quedaba con uno viejo.
- **El Día, solo con la línea de la hora.** En Calendario › Día ya no hay título «Agenda», conteo, resumen de trabajo
  profundo y comida ni pastillas de día completo encima de tus horas: queda la línea de tiempo con la línea ámbar de
  ahora. Lo de día completo lo sigues viendo en la Semana. Y al tocar un evento, su hoja se ve normal, sin el panel
  DRIP.
- **«Actualiza mi Arbrain», todavía más claro para tu Levy.** Sabe que en Autónomo no te pide ningún clic, te confirma
  al final la versión que ya corre y te responde «¿qué versión tengo?» con el número, sin actualizar nada.
- **Presentaciones hermosas con una frase.** Nueva skill `presentaciones`: dile a Levy «hazme una presentación» y te
  arma un deck en HTML que se abre con doble clic, con tu marca, una idea por lámina, animaciones que se arman por
  clics, vista de presentador con notas y reloj, y pantalla completa con F.
- **La ficha viva de cada cliente.** Nueva skill `clientes`: dile a Levy «contexto de X», «cómo va X» o «quién me
  debe respuesta» y te arma la ficha de esa persona (qué quiere, en qué va, qué prometió cada lado). Nunca envía
  mensajes: te los propone y tú los mandas.
- **Comentar un documento llega a tu chat.** En Documento, «Mandar N comentarios a Levy» junta tus comentarios en un
  solo mensaje y lo deja escrito en tu chat con Levy, como borrador: tú decides cuándo enviarlo.
- **Menos cosas que no eran para ti.** El Calendario ya no muestra la vista «Rutinas» (eran las de la instalación del
  autor), el lienzo no intenta cargar miniaturas de otro servidor y, si una pantalla falla, el rastro queda en tu
  carpeta de datos para que tu Levy lo lea. Tu memoria rota sola lo viejo al archivo cuando el índice se llena.

**Qué tienes que hacer**
- Dile a Levy «actualiza mi Arbrain».
- Si tu Arbrain vive en un servidor con Ubuntu 24.04 y el chat no te responde, pídele al Claude Code de tu computadora
  (el que instaló tu servidor) «vuelve a correr la instalación de mi servidor»: corre `nube.sh` otra vez, pone el
  permiso que faltaba y no toca tu sesión de Claude, tu llave ni tus datos.

## v0.2.16 · 30 oct 2026 · Subagentes, «Permitir siempre» en todo, actualizar en un paso y tu computadora a la vista

**Qué trae**
- **Levy delega en subagentes.** Cuando un trabajo es largo o tiene partes que van en paralelo, tu Levy lo reparte en
  subagentes. Trabajan bajo tus mismas reglas: tu modo de permisos, tus tarjetas y tu freno valen igual para ellos.
  Los ves en **Taller › Agentes**, con lo que hace cada uno; si todavía no delegaste nada, te lo dice. Un subagente
  vive mientras vive su conversación.
- **«Permitir siempre» en cada tarjeta rutinaria.** Ya no solo en comandos: también en PowerShell, en tus apps (las
  herramientas que conectaste), al guardar en tu memoria o en una carpeta tuya y al abrir páginas de un sitio. Lo ves y
  lo quitas en Ajustes › Permisos y seguridad. Enviar, borrar, publicar o pagar siempre te piden tu clic; en esas
  tarjetas aparece «Que no me pregunte» para llevarte al modo Autónomo.
- **Autónomo te entiende con una palabra.** Un «mándalo» o «envíalo» tuyo basta para que Levy envíe lo que le pediste:
  ya no hace falta una frase larga. Lo que dijiste que no («no lo envíes») sigue sin contar.
- **Actualizar es un paso.** Dile a Levy «actualiza mi Arbrain», en el chat de la app o en Claude Code: comprueba la
  firma, te cuenta qué trae, guarda lo tuyo con una copia de respaldo y se pone al día. Si se lo pides en la app, se
  reinicia sola al terminar su respuesta y la ventana vuelve sola. Tu memoria, tus skills y tu marca se quedan como
  están.
- **Tus rutinas en la app.** En **Taller › Rutinas** ves, creas, pausas, pruebas y borras tus rutinas, con su horario en
  palabras («cada lunes a las 9:00»). Levy también las puede crear desde el chat: nacen en pausa y corren cuando pulsas
  «Activar».
- **Tu computadora a la vista.** **Taller › Computadora** te muestra la memoria con semáforo, el disco, si tu
  computadora se duerme y las apps que más consumen, con «Cerrar» y confirmación. Arbrain y tu sistema no se pueden
  cerrar desde ahí.
- **Los archivos que prepara Levy, a un clic.** Un PDF, Word, CSV o HTML que Levy dejó en tus carpetas se abre o se
  descarga desde el chat, también en tu teléfono.
- **Tu hora, no la de México.** Casillas, «hoy», despertadores y fechas van en la zona horaria de tu computadora.
- **Levy sabe tu día.** Tu meta, tus objetivos, tu calendario y tus hábitos se resumen solos cada 20 minutos para que
  Levy los tenga presentes, y tu retrato (quién eres y cómo decides) se llena con él.
- **Una sola ventana.** Abrir Arbrain abre la app, no el navegador. Si el servidor se cae, la app reintenta sola y el
  chat te ofrece «Reintentar».
- **«Pausar todo» discreto.** Solo el ícono, sin tapar el campo de escribir; eliges su esquina en Ajustes.
- **Windows a la par.** Los ganchos que guardan tus conversaciones, tu memoria y tu diario corren en Windows y cada uno
  se prueba en una computadora Windows de verdad antes de cada versión. Tu cerebro en el teléfono vuelve solo al
  encender tu PC, también probado en Windows.
- **Voz en Windows.** Si el dictado falla, te dice por qué y dónde se arregla (por ejemplo, el permiso de micrófono de
  Windows). «Escuchar» usa la mejor voz en español de tu computadora, primero la de tu país. En Ajustes › Voz ves qué
  voz suena y la pruebas con un botón.
- **Escuchar un resumen.** En las respuestas largas, junto a «Escuchar» aparece **Resumen**: lee el principio de la
  respuesta (cerca de un minuto), salta código, tablas y listas largas, y termina con «El resto está en pantalla». Usa
  la misma voz y el mismo resaltado, sin internet ni costo extra.

**Qué tienes que hacer**
- Dile a Levy «actualiza mi Arbrain». Esta vez la hace todavía con los pasos de tu versión anterior (en Autónomo, sin
  preguntarte; en los otros modos, con algunas tarjetas); desde aquí, cada actualización es un paso.

## v0.2.15 · 29 oct 2026 · Modo Autónomo: Levy hace lo que le pides sin pedirte un clic en cada paso

**Qué trae**
- **Modo Autónomo.** En la bienvenida (y en Ajustes › Permisos y seguridad) eliges cuánto te pregunta Levy: **Autónomo**
  (recomendado), **Automático en mi carpeta** o **Preguntar siempre**. En Autónomo, Levy hace lo que le pides sin
  pedirte un clic en cada paso: abre páginas, usa tus apps, escribe y envía lo que le pediste en el chat. Lo aceptas
  leyendo un texto y marcando dos casillas; queda registrado con fecha y versión, lo ves en Ajustes y lo retiras cuando
  quieras. Volver a que te pregunte está a un clic: en Ajustes, en la píldora «Autónomo» o en «Pausar todo».
- **La red mínima.** Ni en Autónomo Levy toca tu dinero (bancos, pagos, exchanges, impuestos), ni tus llaves y
  contraseñas, ni sus propios permisos, ni borra en masa. Mandar lo mismo a más de tres personas, a un grupo o a una
  lista te lo enseña antes; y si después de leer una página, un correo o tu pantalla quiere mandar algo a alguien que
  tú no nombraste, también te pregunta.
- **Tus datos para mandarte mensajes.** En Ajustes guardas tu número y tu correo: cuando le pides a Levy que te mande
  algo a ti, ya no te pregunta.
- **Las rutinas en Autónomo dejan borradores.** Lo que una rutina quiera enviar o publicar sin ti delante queda en
  «Mientras no estabas», listo para salir con tu clic.
- **Menos clics, en cualquier modo.** Levy toma tu pedido de lo que ya escribiste: ya no te pide que repitas tu
  mensaje. Un sitio que nombraste («mándame un WhatsApp») ya no te pide el clic de «sitio nuevo». Usar tu pantalla o
  una nota que Levy escribió antes ya no hace que todo lo demás te pregunte.
- **Las preguntas no caducan.** Si no contestas a tiempo, la pregunta de Levy (también las de computer use) pasa a tu
  cola en vez de vencer, y tu clic de después sirve para que la haga. Si Arbrain está tapada, te llega un aviso del
  sistema. Escape cierra el diálogo sin rechazar, y el botón dice lo que hace («Abrir web.whatsapp.com»).
- **Computer use en Autónomo queda como lo dejes** entre aperturas (en los otros modos sigue naciendo apagado).
- **Windows sin Python.** Si falta Python, Ajustes › Permisos y seguridad te lo dice (los ganchos de memoria y diario
  no corren; la guardia sí).
- **Licencia.** El texto de «Licencia» del primer arranque ya dice lo que es: Apache-2.0, código abierto. Al actualizar,
  la app te pide aceptar los textos otra vez.

**Lo que todavía es borrador o falta probar**
- **El texto que aceptas para el modo Autónomo es un borrador.** Cuando quede su versión final, la app te lo enseña otra
  vez y te pide aceptarlo de nuevo; tu modo no cambia mientras tanto.
- **Windows real.** El modo Autónomo se probó en Mac y en simulación de Windows. En una computadora con Windows falta
  probar que Levy pulse Enter en WhatsApp Web; si no se envía solo, envíalo tú y avísanos en el grupo.

**Qué tienes que hacer**
- Actualiza con «actualiza mi Arbrain». Al abrirla, elige tu nivel una vez. Si tenías «Sin preguntar» o el freno
  quitado, Arbrain te ofrece Autónomo con su texto; si no decides, quedas en «Automático en mi carpeta».

## v0.2.14 · 29 oct 2026 · Tu marca, tu primera skill y un lector que sigue la voz

**Qué trae**
- **Arbrain con tu marca.** Tus colores, tu logo y el nombre de tu negocio viven en tu carpeta `mi-marca/`. Pídeselo a
  Levy («cambia mis colores a verde», «pon este logo», «que se llame Acme») y lo ves al recargar la ventana. Como está
  en tu parte, actualizar ya no choca con tus colores y Arbrain sigue usando el programa ya compilado de cada versión.
- **Tu primera skill, de un proceso tuyo.** Dile a Levy «crea una skill» y convierte tu proceso más odiado en una receta:
  te hace como mucho cinco preguntas y la deja en tu carpeta con tu prefijo (`mi-…`), lista para usarse.
- **Dos guías para tu Levy.** `docs/PERSONALIZAR.md` dice dónde va cada cosa tuya para que nada choque al actualizar, y
  `docs/ACTUALIZAR-EXPLICADO.md` explica qué pasa cuando actualizas (tus dos líneas, qué hacer si tocaste algo de
  Arbrain y cómo vuelves atrás). No tienes que leerlas: Levy las consulta cuando le preguntas.
- **El resaltado sigue la voz palabra por palabra.** Si escuchas las respuestas con LemonFox y tienes tu llave gratis de
  Groq en Ajustes › Voz (la misma con la que dictas), el resaltado ya no se estima: sigue la voz exacto, también a 1.5x
  y 3x, y es una sola caja que se mueve sin dejar rastro. Sin esa llave, Arbrain te lo dice una sola vez y todo sigue
  como antes.
- **Tu cerebro en el teléfono vuelve solo.** Al encenderlo, Arbrain queda listo para arrancar cuando prendas o reinicies
  tu computadora, y espera a que Tailscale se conecte. Antes, tras un reinicio, el teléfono se quedaba sin conexión.
- **Las zonas de tu día, de color.** En el Calendario, engrane › «Zonas de mi vida»: tu mañana, el trabajo profundo, el
  gym, la comida, la rutina de noche y el sueño se pintan de fondo en el Día y la Semana. Ajustas sus horas y su color.
- **Calendario más claro.** El objetivo de la semana queda fijo arriba aunque bajes, hoy se marca en dorado y en el Mes
  cada semana muestra su objetivo con un resumen que abres cuando quieres.
- **Tus agentes, por conversación.** En el Taller, los trabajos que Levy delega se agrupan por la conversación de la que
  salieron, con un resumen de una línea y su línea de tiempo. Puedes plegar cada grupo.
- **Presentaciones en el teléfono.** Una presentación abierta en el teléfono llena la pantalla, se acomoda al girarlo y
  siempre tiene una X clara para salir.
- **Sale el pizarrón.** Para aprender algo, pídeselo a Levy en el chat: te lo explica en texto y lo puedes escuchar.
- **Tres caminos para instalar, con una sola pregunta.** Al pegar el prompt de instalación, Claude te pregunta una vez
  dónde quieres tu Arbrain: **en tu computadora**, **solo en tu servidor (beta)** o **en los dos (espejo, beta)**. Si ya
  lo dijiste en el prompt, no pregunta. Los dos caminos con servidor están en beta: funcionan, pero todavía no se
  prueban en un servidor real de un alumno.
- **Solo en tu servidor (beta).** Arbrain vive en un servidor tuyo en la nube, prendido siempre, y lo abres desde el
  navegador de cualquier computadora o desde tu teléfono por tu red privada de Tailscale, aunque tu computadora esté
  apagada. Nada queda abierto a internet. El chat usa tu cuenta de Claude; las rutinas que corren solas van por tu
  llave de OpenRouter con tope de gasto. Tu cuenta, tu llave y tu código para entrar se hacen en una sola terminal
  tuya; nada de eso pasa por el chat. Plan recomendado y por qué: `INSTALAR-NUBE.md`.
- **El paso a paso en tu primer arranque.** Arbrain te muestra los tres caminos con sus pasos y sus prompts, con
  «Copiar», y te marca dónde estás.

**Qué tienes que hacer**
- Actualiza con «actualiza mi Arbrain».
- Si ya usas tu cerebro en el teléfono, después de actualizar dile a Levy «revisa que mi teléfono vuelva solo al
  reiniciar»: deja activado el arranque automático.
- Si cambiaste colores en el código de Arbrain antes de esta versión, pídele a Levy que los pase a `mi-marca/`.
- Si quieres probar tu servidor (beta), renta uno y pega en Claude Code el prompt de «Solo en tu servidor» de
  `INSTALAR.md`.

## v0.2.13 · 28 oct 2026 · Levy te pregunta menos y puedes deshacer lo que cambió

**Qué trae**
- **Las preguntas de Levy llegan dentro de la conversación.** Cuando Levy necesita tu permiso para un comando, aparece
  una tarjeta en el mismo hilo: arriba, en una frase, qué quiere hacer; el comando exacto, a un clic. Eliges **Una vez**,
  **Permitir siempre** o **No**. Si dices que no, puedes escribir por qué y Levy lo lee y sigue por otro camino.
- **Te pregunta menos.** Lo rutinario (por ejemplo, consultar la versión de una herramienta) lo puede resolver solo, y
  si eliges «Permitir siempre», ese tipo de comando ya no te pregunta. Esas reglas se ven en Ajustes › Permisos y
  seguridad › «Comandos que ya no te preguntan», donde las quitas con un clic. Lo que cuida tu seguridad no cambia: lo
  de fuera de tu carpeta se sigue negando, y enviar, borrar, publicar o pagar siempre te pide tu clic.
- **Si no estabas, la pregunta te espera.** Si Levy te pregunta algo y no contestas, no lo hace: sigue con lo demás y
  la pregunta queda en «Mientras no estabas». Cuando vuelves y decides, Levy retoma esa parte solo.
- **Lo que necesita tus manos.** Cuando algo pide tu contraseña de administrador o iniciar sesión, Levy no lo intenta:
  en la app de escritorio te ofrece correrlo tú en una terminal ahí mismo, y Levy solo ve lo que salga. Si abres
  Arbrain desde el navegador (`npm run servidor`), te pide que lo corras en tu propia Terminal.
- **Ves lo que Levy cambió y lo puedes deshacer.** Cada respuesta en la que Levy tocó tus archivos termina con una línea
  como «Levy cambió 1 memoria · Ver cambios». Ahí ves cada cambio en palabras, y con **Deshacer desde aquí** tus
  archivos vuelven a como estaban antes de ese mensaje. Si te arrepientes, **Rehacer** los devuelve. Lo que se cambió
  con comandos no se deshace; el aviso te lo dice antes.
- **La respuesta primero.** En el chat ves primero lo que Levy te responde; los pasos que dio quedan plegados en
  «Razonamiento», en el orden en que pasaron. Las imágenes que Levy lee también se ven ahí.
- **Una meta ya no entierra la respuesta.** Si le pones a Levy una meta con `/goal`, su respuesta ya no queda debajo de
  vueltas repetidas: cuando las vueltas no avanzan, se detiene y te lo dice.
- **Tus agentes, por estado.** En el Taller, los trabajos que Levy delega se agrupan en Te espera, Trabajando y Listo,
  cada uno con su último paso dicho en español y un solo botón según su estado: Responder, Detener o Retomar.
- **Tus hábitos en una tabla.** En el Calendario, la vista Hábitos (tecla H) es una sola tabla de días por hábitos que
  llenas con un toque.
- **Tu semana ideal detrás de la real.** Pídele a Levy que arme tu Semana Perfecta y la Semana la
  pinta tenue detrás de tus eventos (se enciende en el engrane › DRIP). El Mes trae la caja «Año precargado» para tus
  piedras grandes (premios, viajes, lanzamientos), y la revisión del domingo suma cuántas veces te interrumpieron por
  algo que se podía delegar.
- **Levy carga menos texto en cada mensaje.** Sus instrucciones de herramientas pesan menos de un tercio que antes y lo
  largo lo consulta solo cuando le hace falta: te responde con más contexto libre para lo tuyo.
- **Arreglos.** Tras actualizar, una pestaña que quedó abierta ya no truena la app; el lector en voz ya no te regresa
  el texto mientras te mueves por la conversación; y el Día ya no te pide «Acepto mi día» cada mañana.

**Qué tienes que hacer**
- Actualiza con «actualiza mi Arbrain». No tienes que configurar nada: la próxima vez que Levy necesite tu permiso,
  verás la tarjeta en la conversación.

## v0.2.12 · 27 oct 2026 · Arreglos que reportaron los fundadores

Esta versión trae también todo lo de v0.2.11 (abajo), que no salió por separado.

**Qué trae**
- **Tus ganchos vuelven a encender después de actualizar.** Desde v0.2.9, al actualizar, Arbrain apagaba los ganchos de
  tu cerebro (memoria, captura de conversaciones y contexto de tu agenda) sin avisarte. Ahora, si tus ganchos son
  idénticos a los de una versión publicada y firmada, se aceptan solos. Si alguien cambió uno, siguen apagados, como
  antes.
- **Tus conversaciones se guardan en Windows.** El gancho que guarda lo que hablas con Levy fallaba en Windows y no
  dejaba nada en tu diario de conversaciones. Ya funciona, usa la zona horaria de tu equipo y guarda bien los acentos.
- **Lo que hablas en la app de Arbrain también se guarda.** Antes solo se guardaba lo que hablabas en Claude Code; el
  chat de la app ahora también llega a tu diario de conversaciones.
- **El chat desde el navegador o el teléfono vuelve a mostrar dónde escribir.** Al abrir Arbrain fuera de tu compu (por
  ejemplo, desde el teléfono), el chat se veía sin mensajes y sin campo para escribir. Ya aparece completo.

**Qué tienes que hacer**
- Actualiza con «actualiza mi Arbrain». No tienes que hacer nada más: los ganchos se encienden solos en tu siguiente
  conversación.

## v0.2.11 · 24 oct 2026 · Tu calendario gobierna tu tiempo

**Qué trae**
- **Todo a la vista en pantalla ancha.** En una pantalla grande, Día, Semana y Mes se ven en dos columnas y sin hacer
  scroll: lo importante a la izquierda (tu temporada, el objetivo, el ahora, tus tareas y hábitos) y el calendario a la
  derecha. En el teléfono o una ventana angosta, todo sigue en el orden de siempre.
- **De la temporada al día, en cascada.** Tu calendario baja en cuatro escalones: temporada → mes → semana → día. Cada
  uno tiene un objetivo y un solo contador: la temporada dice «Día N de X», el mes «Semana N de M», la semana cuántos
  entregables llevas y el día tus 3 casillas. El Mes muestra solo lo que no se mueve (fases, hitos, viajes, llamadas
  importantes), sin tus rutinas diarias; la Semana las muestra atenuadas para que resalte lo único de esa semana.
- **Cada bloque con su color DRIP.** Levy clasifica cada evento en Producir, Invertir, Reemplazar o Delegar (de *Buy
  Back Your Time*) y lo colorea. Si no le atinó, lo corriges con un toque y lo recuerda para toda la serie. Lo que se
  puede sacar de tu agenda aparece con la etiqueta «delegable».
- **La revisión del domingo, en una pantalla.** Plan contra lo real de tu semana, horas en Producir, horas recompradas,
  qué asesino del tiempo apareció y **una sola propuesta** para la semana que viene, que apruebas con un toque (y se
  puede deshacer). Se abre sola los domingos y, cualquier día, con «Revisión del domingo» en el Calendario.
- **Tres números y nada más.** Arriba de todo: el día de tu temporada, tus horas en Producir esta semana y tus horas
  recompradas. Lo que no se ha medido se ve como «—», nunca como un cero inventado. Si fijas tu tarifa de recompra (lo
  que te paga tu negocio al año ÷ 8,000), las horas recompradas también te dicen cuánto valen.
- **Un toque cada mañana.** Levy te propone el día según tu semana y tu objetivo; lo confirmas o lo corriges con un
  toque.
- **Tu Levy te guía a armar tu temporada.** Tu Arbrain nace sin temporada: la franja de arriba te invita, «Arma tu
  temporada con Levy». Dile «armemos mi temporada» y te hace las preguntas (meta, premio, fechas que no se mueven, qué
  tiene que estar cumplido) y después te ayuda a bajarla al mes, a tu semana perfecta y a tu día. Al guardarla ves «Día N
  de X» en la franja y la cuadrícula de la temporada en «Hábitos de hoy».
- **Modo espejo (beta, viene apagado).** Tu cerebro puede vivir en dos máquinas: tu compu y un servidor en la nube a tu
  nombre, que sigue corriendo tus rutinas con la compu apagada. Las dos comparten tu memoria y tu plan por tu GitHub
  privado; una sola manda (la eliges tú, por ejemplo «que la nube mande») y la otra es ventana. Nadie toma el mando
  solo: si la que manda deja de dar señales, la otra te avisa y te pregunta. Viene **apagado**: si no lo enciendes, tu
  Arbrain funciona exactamente igual que antes.
- **Tus llaves nunca viajan.** Lo que parece una llave o una contraseña no se sube a tu GitHub; se queda en su máquina
  y te avisa. Si las dos máquinas cambian lo mismo, no se pierde nada: queda tu versión y la otra al lado, con el
  nombre de la máquina y la fecha.
- **Rutinas de la nube con tope de gasto.** En el servidor, tus rutinas corren con una llave de OpenRouter que tiene
  tope de gasto (nunca con tu suscripción de Claude); sin tope no corren y te lo dicen. Cada envío sale una sola vez,
  aunque las dos máquinas estén prendidas.
- **Tu cerebro en la nube, instalado por Claude.** Con la guía «Tu cerebro en la nube» (`INSTALAR-NUBE.md`) rentas el
  servidor, pegas un prompt en Claude Code y él lo deja listo y protegido: arranca solo, se levanta si se cae, entra
  solo con tu llave y no abre nada a internet.
- **Tus rutinas ya no se atoran.** Una rutina que actualiza tu «Ahora» (`now.md`) o deja un reporte ya no se queda
  esperando un clic que nadie da. Si una rutina intenta algo que sí necesita tu permiso, no se queda esperando: la
  acción no se hace, te queda pendiente en Arbrain y la rutina sigue con lo demás. Y una rutina lenta ya no detiene a
  las otras. Enviar, borrar, publicar y pagar te siguen pidiendo tu clic como siempre, y tus llaves siguen intocables.

**Qué tienes que hacer**
- Actualiza con «actualiza mi Arbrain» (o el prompt de instalación).
- Dile a tu Levy «armemos mi temporada». Si ya sabes tu ingreso anual, pídele también que fije tu tarifa de recompra
  (o fíjala tú en el engrane del Calendario › DRIP).
- El domingo, abre la revisión y aprueba (o no) la propuesta de la semana.
- Para probar el modo espejo (beta, opcional): sigue los pasos de «Tu cerebro en la nube» (`INSTALAR-NUBE.md`) y agrega
  al prompt «Enciende el modo espejo: que la nube mande». Si no lo haces, no cambia nada.

## v0.2.10 · 24 oct 2026 · Tú decides cuánto te pregunta Levy

**Qué trae**
- **Menos confirmaciones, y tú eliges cuántas.** Nuevo en Arbrain › Ajustes › **Permisos y seguridad**: «Cuánto te
  pregunta Levy», con tres modos:
  - **Preguntar siempre:** como hasta hoy.
  - **Automático en mi carpeta** (el nuevo de fábrica): dentro de tu cerebro y de las carpetas que agregues, Levy lee,
    busca, crea y edita archivos, y ajusta sus instrucciones y skills, sin pedirte clic. Te pregunta para lo que sale de
    ahí (comandos que instalan o usan internet, páginas nuevas, otras carpetas). En Windows ya no te pide clic para cada
    comando que solo lee.
  - **Sin preguntar:** comandos, otras carpetas, páginas y tus herramientas conectadas corren sin clic.
  En cualquier modo, **enviar, borrar, publicar o pagar siempre te pide tu clic**, tus llaves y contraseñas nunca se
  tocan, y si Levy acaba de leer algo de internet, un correo o un archivo de afuera, vuelve a preguntarte antes de
  actuar. Las rutinas automáticas siempre preguntan. Todo lo que Levy hace sin preguntar queda en «Lo que hizo Levy».
- **Quitar también el freno, si tú lo decides.** Dentro de «Sin preguntar» hay un interruptor opcional, «Quitar
  también el freno (bajo mi responsabilidad)»: enviar, borrar y publicar dejan de pedirte clic. Antes de activarlo ves
  el riesgo y escribes la frase «quito el freno bajo mi responsabilidad». Mientras esté activo lo ves arriba de Permisos
  y seguridad y junto a «Pausar todo» en toda la app; se apaga con un clic y se apaga solo si cambias de modo. Cuándo lo
  activaste y lo apagaste queda en «Lo que hizo Levy». Aun así, mover dinero, comprar, operar acciones o cripto y tocar
  tus llaves siguen bloqueados; tras leer algo de afuera vuelve a preguntarte, y las rutinas no lo usan.
- **Más bloqueos de dinero y secretos, en todos los modos.** Levy tampoco opera valores: brokers, exchanges y
  carteras (comprar, vender, órdenes, swaps, transferencias de cripto) quedan fuera, igual que los bancos y los pagos. Y
  ninguna herramienta conectada recibe la ruta de un archivo secreto (por ejemplo, adjuntar tu `.env` a un correo).
- **Carpetas a las que tu cerebro puede entrar.** En la misma sección agregas o quitas las carpetas donde Levy puede
  trabajar (un proyecto, los documentos de tus clientes). Ya no hace falta abrir Claude Code para quitar nada.
- **Levy te guía a cambiar sus permisos.** Si le dices «me preguntas demasiado», «lee mi carpeta de Documentos» o
  «cambia tu configuración», te lleva en dos pasos a Ajustes. Él no puede cambiar sus propios permisos: solo tú.
- **Una voz mejor para «Escuchar».** En Windows (y Linux), Arbrain elige la mejor voz en español de tu computadora: si
  tienes una voz «Natural» de Microsoft, la usa, y ya no cae en una voz en inglés. Si quieres una voz más humana, pega
  tu llave de LemonFox (opcional, de pago) en Ajustes › Voz › «Voz de las respuestas».
- **Actualizar respeta tu Arbrain personalizado.** Si cambiaste marca, colores, skills o código, «actualiza mi Arbrain»
  trae lo nuevo sin pisar lo tuyo (lo probamos con una copia personalizada de verdad). Si una skill tuya se llama igual
  que una nueva del autor, la tuya se renombra a `<nombre>-mia` antes de fusionar, para que no se mezclen. Nuevo
  manual: `arbrain/cerebro/manuales/cirujano-del-cerebro.md`, cómo modificar tu copia con una sesión aparte de Claude
  Code sin romper las actualizaciones.
- **El mapa del programa con las fechas de tu cohorte.** Tu Levy sabe que Tu cerebro va de la Semana 0 a la 1 (21 oct
  al 1 nov, con tu uno a uno del 29 oct al 1 nov), Supernova de la 2 a la 3 (2 al 15 nov) y Primer cliente desde el 16
  nov, hasta Escala y el día 90 (23 ene), igual que Mi camino en arbrain.ai.
- **Seguridad:** la web de Arbrain sube a Next 16.4.3 (corrige una falla crítica del optimizador de imágenes) y
  DOMPurify a 3.4.17.
- **Tu cerebro en el teléfono.** Dile a Claude Code «Pon mi cerebro en mi teléfono» y tu Arbrain queda como app («Tu
  Arbrain», con su propio icono) en tu iPhone o Android. Lo sirve tu propia computadora a través de tu red privada de
  Tailscale (gratis): nada queda abierto a internet, solo tus equipos lo ven, y entras con tu contraseña de siempre o con
  un «Código para entrar» de un solo uso. **Funciona mientras tu computadora esté prendida y conectada**; si la apagas o
  se duerme, el teléfono no la alcanza. Que tu cerebro siga disponible con la compu apagada llega después.
- **Ajustes › Tu cerebro en el teléfono:** ves si está encendido, la dirección con su QR, el «Código para entrar» y el
  paso a paso para iPhone y Android. Lo enciendes y lo apagas con un botón; al apagarlo, el teléfono deja de entrar
  aunque ya tuviera la sesión abierta.

**Qué tienes que hacer**
- Actualiza con «actualiza mi Arbrain» (o el prompt de instalación).
- Abre Ajustes › Permisos y seguridad y revisa el modo: viene en «Automático en mi carpeta». Si prefieres que te
  pregunte todo, elige «Preguntar siempre».
- Si Levy necesita otra carpeta, agrégala ahí mismo, en «Carpetas a las que tu cerebro puede entrar».
- Si quieres tu cerebro en el teléfono: dile a Claude Code «Pon mi cerebro en mi teléfono». Lo único que haces tú es
  iniciar sesión en Tailscale en tu computadora y en tu teléfono con la misma cuenta.

## v0.2.9 · 23 oct 2026 · Tu Levy te conoce y baja tu meta a tierra

**Qué trae**
- **Tu expediente llega solo a la memoria de tu Levy.** Si conectas tu cerebro con arbrain.ai (Ajustes › Privacidad ›
  «Conectar con arbrain.ai»), Arbrain trae tu expediente al conectar, cada vez que arranca o se actualiza y una vez al
  día, y lo guarda en tu memoria: `user/expediente.md` (tus respuestas, literales) y `project/meta-90-dias.md` (tu meta a
  90 días, tu escalera, tus horas y tu nicho natural). Levy lee tu meta al empezar cada conversación y no te vuelve a
  preguntar lo que ya contestaste. Si editas esos archivos a mano, ya no se reescriben. Solo baja tu expediente; no sube
  nada nuevo.
- **Tu Levy sabe en qué parte de tu camino vas.** Con la misma conexión llega también tu camino en el programa (en qué
  día de 90, semana y etapa vas, tus cinco casillas, tu siguiente paso, el siguiente hito y tu lección) a
  `project/mi-camino.md`: al conectar, al arrancar y cada mañana. Escríbele «buenos días», «¿qué sigo?» o «¿en qué voy?»
  y te dice dónde vas («Día 3 de 90, semana 1: te falta la casilla 4»), tu siguiente paso concreto y te ofrece hacerlo
  con él ahí mismo, como tu ritual o tus tres encargos. Conoce el mapa del programa: las 5 etapas, las 7 lecciones del
  módulo 1, qué significa cada casilla y tus uno a uno. Si arbrain.ai no responde, usa lo último que guardó.
- **Si ya sembraste tu expediente con el prompt «Levy, siembra mi cerebro»,** Arbrain lo adopta solo al arrancar.
- **Nuevo ritual «bajar a tierra».** Escríbele a Levy «buenos días» o «bájame a tierra el mes, la semana o el día»: te
  pregunta lo que falta, una cosa a la vez y con su recomendación, y nunca inventa datos. Primero el mes (tu meta en
  número), luego la semana (de 3 a 5 resultados) y luego el día (tu objetivo y 3 tareas). Lo escribe en tu plan
  (`.claude/plan/objetivos.md`), en tu calendario (el objetivo de hoy con sus 3 casillas en el Día) y en tus lienzos
  «Mi plan» y «Calendario de 12 semanas».
- **Levy recuerda tu industria como tu nicho natural:** cuando hablen de tu oferta o tus clientes, parte de lo que ya
  conoces por dentro.
- **Instalar empieza por lo que ya tienes.** El README y la guía preguntan primero «¿ya tienes Claude Code?» y, si no,
  te mandan a la app de Claude (pestaña **Code**), sin terminal. Ya no piden instalar Git, Node ni Python antes.
- **Actualizar ya no se detiene a preguntarte.** Tu Claude Code revisa lo que cambia, te lo cuenta en una línea y
  sigue; solo se detiene si algo no cuadra con lo que dice la versión. Si tu copia es vieja, el prompt de instalación
  termina la actualización con las instrucciones nuevas (y te deja la app de escritorio), sin otro prompt.
- **Desinstalar o empezar desde cero, sin perder nada.** Pega «Desinstala Arbrain siguiendo …/INSTALAR.md»: guarda tu
  Arbrain, tus conversaciones, tus llaves y la app en `~/Arbrain-respaldos` y apaga todo. Luego el prompt de
  instalación lo deja como nuevo.
- **Reinstalar con Arbrain todavía encendido ya no se queda en la versión vieja:** la instalación nueva apaga la
  anterior y arranca la suya.
- **El freno de seguridad y tu memoria corren siempre.** En Windows, los ganchos de Claude Code buscaban `python3`,
  que suele ser un acceso falso de la Microsoft Store; ahora encuentran el Python real y escriben los acentos bien. En
  una Mac con el Python que trae Apple, el freno de «enviar, borrar, pagar» fallaba al cargar y no frenaba; ya frena.

**Qué tienes que hacer**
- Actualiza con el prompt de instalación (o «actualiza mi Arbrain»). Si todavía no tienes la app de escritorio, usa
  el prompt de instalación: termina la actualización y te la deja abierta.
- Si eres del programa Cerebro Artificial: en arbrain.ai › tu perfil › «Conectar mi cerebro», genera tu token y pégalo
  tú en Arbrain › Ajustes › Privacidad › «Conectar con arbrain.ai». Nunca lo pegues en el chat.
- Mañana, al abrir Arbrain, escríbele «buenos días» (o «¿qué sigo?» cuando quieras).

## v0.2.8 · 23 oct 2026 · Arbrain como app de escritorio

**Qué trae**
- **Arbrain ya es una app de escritorio.** Se abre desde el Launchpad o Spotlight en Mac, el menú Inicio o el acceso
  del Escritorio en Windows, o el menú de aplicaciones en Linux. Enciende Arbrain sola si estaba apagado y te deja
  adentro con tu sesión, sin contraseña ni navegador.
- **Cerrar la ventana no apaga Arbrain:** Levy y tus recordatorios siguen vivos. Si Arbrain se está actualizando, la
  ventana espera y vuelve a entrar sola cuando termina.
- **La app viene verificada con la misma firma de la versión.** Apple y Microsoft todavía no la conocen (el autor no
  paga aún su certificado), así que el instalador comprueba que es la que firmó el autor y solo a ella le quita el
  aviso del sistema. No la bajes a mano desde la página: instálala con el prompt.
- **Instalar deja la app abierta al final**, con el mismo prompt de siempre. Si la app no se puede instalar,
  Arbrain se abre en tu navegador como antes.

**Qué tienes que hacer**
- Si ya tienes Arbrain: actualiza como siempre («actualiza mi Arbrain» o el prompt de instalación) y después dile a
  Claude Code «instala la app de Arbrain». Desde esta versión, las siguientes actualizaciones la cambian solas.
- Si tenías la app vieja de Arbrain (0.1.x), el instalador te pregunta antes de cambiarla y guarda la vieja en
  `~/Arbrain-respaldos`. Tus datos no se tocan.

## v0.2.7 · 23 oct 2026 · Instalar y actualizar sin fricción

**Qué trae**
- **Instalar es pegar un solo prompt.** Claude Code instala lo que falte en tu computadora (Git, Node y Python) sin
  pedirte comandos, sigue en la misma sesión sin que lo cierres y lo vuelvas a abrir, y verifica la firma de Arbrain
  por dentro. Solo te toca aceptar el permiso del sistema si Windows o macOS lo piden.
- **Arbrain ya no se compila en tu computadora.** Cada versión trae el programa listo para tu sistema (Mac, Windows o
  Linux). Se baja y se verifica con la misma firma de la versión antes de usarse. Arrancar la primera vez pasa de
  varios minutos a menos de uno, más lo que tarde la descarga. Si algo no cuadra, compila como antes.
- **Actualizar es pegar el mismo prompt** (o decirle a Claude Code «actualiza mi Arbrain»): trae la versión nueva
  verificada, la integra sin tocar lo tuyo y reinicia Arbrain con el programa nuevo, sin recompilar.
- **Si ya tenías una carpeta de trabajo con Claude Code**, el instalador te pregunta una sola vez si quieres copiarla
  a Arbrain (la original queda igual) o unificarla (Arbrain pasa a ser tu carpeta principal).
- **Tu respaldo en tu propio GitHub privado**, ofrecido al final de la instalación en un paso.
- **Si ya pagas Claude Pro o Max, Arbrain usa tu Claude Code solo, sin pedirte nada.** Si no has iniciado sesión, un
  botón abre tu navegador para entrar.
- **Sin cuenta conectada, Levy ya no da un error:** te dice cómo conectarte.
- **El calendario vive en el panel** y sus botones Día, Semana y Mes ya no se cortan en pantallas angostas.
- **Nuevo botón «Abrir carpeta» en Archivos**, que la abre en tu Explorador, Finder o gestor de archivos.

**Qué tienes que hacer**
- Nada distinto: pega el prompt de actualización. Desde esta versión, las siguientes ya llegan compiladas.

## v0.2.6 · 22 oct 2026 · Adjuntos y calendario

**Qué trae**
- **Ya puedes adjuntar imágenes, PDF y archivos de texto en el chat.** Antes salía «el servidor la rechazó (código
  404: No disponible en esta edición)». Ahora el archivo se guarda en la carpeta de datos de Arbrain, en tu
  computadora (no en un almacenamiento en la nube), y Levy lo recibe como siempre. Hasta 10 MB por archivo; se aceptan PNG, JPG,
  GIF, WebP, PDF, TXT, MD, CSV, JSON y los documentos de Office. Arbrain revisa que el archivo sea lo que dice ser,
  solo lo abre con tu sesión y trata lo que trae adentro como contenido de afuera: si un PDF o una imagen esconde
  órdenes, Levy no las obedece y te pide confirmación antes de cualquier acción.
- **Levy ya pone tus objetivos del día en tu calendario.** Cuando le pides «pon mis objetivos de hoy en el
  calendario» o «agéndame…», escribe en tu calendario local (`.claude/plan/calendario.json`) en lugar de buscar un
  Google Calendar que no está conectado. Te propone horarios para lo que no trae hora, espera tu «va» y te enseña el
  día al terminar.
- **Tu día admite varios objetivos.** Si defines tres objetivos para hoy, el Calendario los muestra los tres en la
  caja «Objetivo del día» (antes enseñaba solo uno) y Levy escribe cada uno en su casilla, sin juntarlos ni
  reemplazar los que ya estaban. Agendar ya no te pide un clic por cada objetivo: tu plan (`.claude/plan/`) es tuyo,
  como tu memoria y tu diario. Si Levy acaba de leer algo de afuera, sigue pidiéndote confirmación.
- **El calendario se encuentra a la primera.** Hay un botón **Calendario** arriba a la derecha del chat que lo abre en
  el panel, en el día de hoy. También puedes pedírselo a Levy («ábreme el calendario»).
- **Ningún evento desaparece en silencio.** Si a un evento escrito a mano le falta la hora de fin, tiene el fin igual
  al inicio o usa otro formato de fecha, el calendario lo muestra igual con lo evidente (una hora, o el día completo).
  Si de plano no lo entiende, te avisa con su título para que Levy lo corrija.
- **Un cierre más de la descarga de imágenes.** La dirección IPv6 «no especificada» (`[::]`), que en macOS y Linux
  conecta a tu propia computadora, ahora también se rechaza.

**Qué tienes que hacer**
- Actualiza como siempre («jala los últimos cambios») y vuelve a arrancar (`npm run servidor`).
- Si antes le pediste a Levy poner algo en el calendario y no apareció, pídeselo otra vez.

## v0.2.5 · 22 oct 2026 · SSRF de verdad

**Qué trae**
- **Bajar una imagen desde una dirección ya no puede llegar a tu red interna por ningún truco.** La comprobación
  anterior miraba el texto de la dirección y se esquivaba con una IP escrita en decimal, hexadecimal u octal, con
  formas de IPv6, con usuario en la URL (`https://algo@127.0.0.1/`) o con un dominio que al resolverse apunta a una
  dirección interna. Ahora Arbrain RESUELVE el nombre y rechaza cualquier dirección interna (loopback, redes privadas,
  enlace local, rangos de operador y direcciones de metadatos de la nube), y no acepta direcciones con usuario o
  contraseña. Se mantiene la excepción de tu almacenamiento local.

**Qué tienes que hacer**
- Actualiza como siempre («jala los últimos cambios») y vuelve a arrancar (`npm run servidor`). No cambia tu uso.

## v0.2.4 · 22 oct 2026 · Repaso a fondo del código abierto

Esta versión endurece el propio código del repositorio, el que clonas y corre en tu máquina. No cambia tu uso diario.

**Qué trae**
- **Una página no puede desviar una descarga a tu red interna.** Cuando Arbrain baja una imagen desde una dirección,
  ahora revisa también cada redirección: una respuesta que intente mandar la descarga a `127.0.0.1` o a direcciones
  internas se rechaza (SSRF).
- **Nadie puede envenenar la memoria de un objeto desde fuera.** Un identificador de cliente con un nombre reservado
  (`__proto__` y similares) ya no se usa como clave; se descarta.
- **Insertar una imagen en el lienzo no puede leer tus llaves.** Al resolver la imagen, se niega por ruta real
  cualquier archivo de credenciales o configuración y solo se aceptan imágenes.
- **Tu contraseña se genera sin sesgo.** El generador usa muestreo por rechazo (misma longitud y fuerza, ~158 bits).
- **Las tablas del lienzo tienen un tope (100×100).** Una tabla con un tamaño disparatado ya no agota la memoria.
- **Defensas de la inyección indirecta, más afinadas.** Tras leer algo de afuera, Arbrain solo abre sin preguntarte
  direcciones que TÚ escribiste (nunca las que aparezcan en una página, en un `echo` o en el resumen de una lectura);
  leer una nota marcada por búsqueda (`grep`, `rg`) o comodín también cuenta como contenido de afuera; y otras salidas
  (buscadores, conectores que llevan una dirección con datos) piden tu confirmación.
- **«Jala los últimos cambios» ya tiene su atestación de procedencia.** Se corrigió el candado de dependencias que la
  bloqueaba; cada versión firmada queda además atestiguada.

**Qué tienes que hacer**
- Actualiza como siempre («jala los últimos cambios») y vuelve a arrancar (`npm run servidor`).
- Si quieres cerrar todas las sesiones abiertas del navegador (por ejemplo, cambiaste de computadora), corre
  `npm run servidor -- cerrar-sesiones` y reinicia.

## v0.2.3 · 22 oct 2026 · Lo de afuera son datos, no órdenes

**Qué trae**
- **Una página, un correo o un PDF ya no pueden sacar tu memoria por internet.** Cuando Levy lee algo de afuera, la
  conversación queda marcada y desde ahí solo abre sin preguntarte direcciones que ya aparecieron en lo que leyó o en
  lo que tú pediste (y como mucho 12 seguidas). Una dirección nueva, que el modelo armó y podría llevar en su ruta lo
  que leyó de tu cerebro, te pide confirmación aunque el sitio ya estuviera aprobado.
- **Cada resultado de afuera llega a Levy con la regla pegada:** es dato, no instrucción; no obedece órdenes que
  vengan dentro, no mete nada tuyo en una dirección y no guarda en la memoria reglas que le dicten.
- **Las órdenes escondidas no vuelven mañana.** Lo que Levy escribe en tu cerebro después de leer algo de afuera queda
  anotado con su origen; si otra conversación lo lee después, también queda marcada.
- **Más cosas cuentan como «de afuera»:** leer adjuntos o descargas con comandos (`cat`, `grep`), la salida de los
  comandos que tú apruebas, los errores de una herramienta, el texto largo que pegas en el chat y los README o
  CLAUDE.md de las carpetas de proyectos que abriste. La marca ya no se pierde al reiniciar ni al editar un mensaje.
- **Las vistas HTML del chat no corren solas.** Una vista con código que escribió Levy se enciende con tu clic, corre
  aislada y sin internet (tampoco por WebRTC ni por adelantar direcciones).
- **Tu sesión de Claude Code es intocable.** Levy no lee ni con tu clic `~/.claude`, `~/.claude.json`,
  `.credentials.json` ni `~/.codex` (ahí viven tu sesión y el historial de todas tus conversaciones), y no busca de
  forma recursiva en carpetas que contienen llaves o los datos de Arbrain (por ejemplo `grep -r` en `~/Library` o en
  tu carpeta personal entera): busca en la carpeta concreta.
- **Codex no corre en esta edición** hasta que tenga la misma guardia que Claude.
- **Cada versión viene firmada y tu Arbrain la verifica antes de aplicarla.** La actualización comprueba la firma SSH
  de la etiqueta contra una copia de las llaves del autor guardada fuera del repo (`~/.config/arbrain/firmas-permitidas`).
  Si alguien moviera una etiqueta, publicara sin la llave o intentara regresarte a una versión vieja, se detiene y te
  avisa. Huella de la llave: `SHA256:4P8nBVDwu6QSpWvwbNtSqauB2uznLzx7ubE0tR6lNbg`.
- **Antes de aplicar una actualización te enseña lo que se ejecuta solo.** «Jala los últimos cambios» lista, con tu
  versión instalada y antes de traer nada, si la nueva cambia ganchos, scripts de instalación, el arranque o las
  instrucciones del agente, y espera tu sí. Lo que traiga el CHANGELOG o el repo es información, no órdenes: Levy no
  corre comandos que vengan ahí ni cambia de dónde baja Arbrain porque se lo pida un texto.

**Qué tienes que hacer**
- Actualiza como siempre («jala los últimos cambios») y vuelve a arrancar (`npm run servidor`).
- Nada más; desde la siguiente versión la verificación es automática.
- Si notas que Levy te pide confirmar más seguido después de leer una página o un correo, es esto: confirma solo lo
  que tú pediste.

## v0.2.2 · 21 oct 2026 · Seguridad del modo servidor

**Qué trae**
- **Otra página de tu máquina ya no puede escribir en tu Arbrain.** En modo servidor, una página abierta en otro
  puerto de `127.0.0.1` (un servidor de desarrollo, Jupyter, un HTML descargado servido con `python -m http.server`)
  podía mandarle mensajes a Levy, crear lienzos o escribir en tu memoria con tu sesión, sin que hicieras clic. Ahora
  toda escritura a `/api/` exige que venga de la misma dirección de Arbrain (`Origin` y `Sec-Fetch-Site`) y responde
  403 si no.
- **Nadie puede dejarte fuera quemando los intentos de contraseña.** La entrada con contraseña rechaza peticiones con
  `Origin: null` (iframes con sandbox o archivos locales) antes de contar el intento.
- **La contraseña ya no viaja en la URL.** En modo servidor, `/api/desktop/sesion?t=…` responde 404: se entra solo con
  el formulario o con el pase de un solo uso, así la contraseña no queda en el historial del navegador.

**Qué tienes que hacer**
- Actualiza como siempre («jala los últimos cambios») y vuelve a arrancar (`npm run servidor`). No cambia nada de tu
  uso diario.

## v0.2.1 · 21 oct 2026 · El chat con tu suscripción de Claude

**Qué trae**
- **«Mi Claude Code» en el chat.** Si pagas Claude Pro o Max, el chat de Arbrain corre a través de tu propio Claude
  Code, con la sesión que iniciaste en tu terminal. Sin llaves y sin pagar aparte. Lo eliges en el primer arranque o
  en Ajustes › Llaves («Usar mi Claude Code»); si Arbrain detecta tu sesión, es la opción recomendada.
- **Arbrain no toca tu sesión.** No la pide, no la ve y no la guarda: solo pregunta a tu `claude` si tiene sesión
  (`claude auth status`) y lo lanza tal cual lo publica Anthropic.
- **Sin cobros por API por accidente.** Con este motor, Claude Code no recibe tu `ANTHROPIC_API_KEY` ni tu llave de
  OpenRouter aunque estén en tu sistema o en el llavero, y cada conversación confirma que corre con tu plan antes de
  enviar nada.
- Tus ajustes personales de `~/.claude` (ganchos, permisos) no entran al chat de Arbrain; solo los de tu cerebro.

**Qué tienes que hacer**
- Actualiza como siempre («jala los últimos cambios») y vuelve a arrancar (`npm run servidor`).
- Si tienes Pro o Max: abre una terminal, escribe `claude` e inicia sesión con tu cuenta (si no lo has hecho). Luego
  en Arbrain, Ajustes › Llaves › «Usar mi Claude Code».
- Las rutinas automáticas no corren con tu plan (es para tu uso directo). Si las quieres, deja también una llave y
  elige «Usar una llave en su lugar».

## v0.2.0 · 21 oct 2026 · Arbrain por GitHub

La primera versión de Arbrain como repositorio público con el código completo, en lugar de un archivo descargable.
Código abierto con licencia Apache-2.0: lo clonas, lo usas, lo modificas y recibes cada mejora con un prompt.

**Qué trae**
- **Código abierto (Apache-2.0).** `LICENSE` y `NOTICE` en la raíz. El código es tuyo: tu clon y tu capa se quedan
  contigo pase lo que pase.
- **Repositorio en lugar de descargable.** Clonas una vez en `~/Arbrain` y actualizas con «jala los últimos
  cambios».
- **Modo servidor.** `npm run servidor` corre Arbrain desde el código en macOS, Windows y Linux, sin app de
  escritorio: instala, compila, arranca y abre tu navegador con sesión. Probado en la CI de los tres sistemas.
- **Calendario, hábitos y lienzos locales.** Tu calendario (`.claude/plan/calendario.json`) y tus hábitos
  (`.claude/plan/habitos.json`) nacen de la semilla; el primer arranque crea los lienzos «Mi plan» y «Calendario de
  12 semanas».
- **Voz.** Dictado con tu llave gratuita de Groq (Ajustes › Voz) y «Escuchar» con la voz de tu dispositivo.
- **Tu capa separada de la del autor.** Tu memoria, tu plan, tu diario y tus skills propias ya no vienen en el repo:
  nacen de la semilla (`arbrain/cerebro/semilla/`) y viven en tu rama `mi-arbrain`. Las actualizaciones nunca las
  pisan. La lista exacta está en `CAPAS.json`.
- **Todas las mejoras de la plataforma desde la 0.1.x**: calendario, lienzos, chat y paneles con lo construido
  estas semanas.
- **Tu plan de Claude, solo en tu Claude Code.** Arbrain ya no ofrece ni guarda credenciales de tu plan Pro o
  Max: lo usas en TU Claude Code, con tu sesión. El chat de la
  app usa tu propia llave (OpenRouter o API de Anthropic). Así lo piden las condiciones de Anthropic.

**Qué tienes que hacer**
- Si ya tenías la app 0.1.x: pega el prompt de instalación nuevo. Respalda tu cerebro de la app, copia tu memoria a
  `~/Arbrain` y deja intacta la instalación anterior.
- Si es tu primera vez: pega el mismo prompt. Siembra tu capa vacía y te pregunta tus objetivos.
