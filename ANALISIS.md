# Análisis: frambuesa de referencia frente a nuestros pasteles 3D

Referencia estudiada: https://raspberry.luruke.com (no es nuestra; solo la hemos mirado para entender cómo está hecha, sin copiar nada).
Abierta en Chrome visible con la tarjeta gráfica real (Apple M3), a 87–105 fps.

## Qué carga la referencia (unos 37 MB en total, para UNA sola fruta)

| Archivo | Tamaño | Qué es, explicado fácil |
|---|---|---|
| `raspberry.glb` | 1,6 MB | El modelo 3D, comprimido (Draco). Tiene 230.000 triángulos en calidad alta y una versión ligera de 92.000. Cada punto del modelo lleva datos extra: a qué bolita (drupa) pertenece, su centro, si está "libre" o apretada contra la vecina y lo hundida que está. |
| `albedo.ktx2` | 3 MB | La "foto" del color de la piel, pintada/horneada en 3D (formato comprimido para tarjeta gráfica). |
| `ao_rough_thick.ktx2` | 5 MB | Tres mapas en uno: **oclusión** (dónde llega menos luz: los huecos), **rugosidad** (dónde brilla más o menos) y **grosor** (lo gruesa que es la carne en cada punto, para saber cuánta luz la atraviesa). |
| `normal_os.ktx2` | 11 MB | Las "abolladuras" finas de la superficie, muy detalladas. |
| `detail_normal.ktx2` | 1 MB | Un patrón pequeño de poros que se repite cada 2,6 mm. |
| `transfer_sh0…8.ktx2` | 9 × 1,2 MB | **Iluminación precalculada** ("armónicos esféricos"): para cada punto se ha calculado antes, en un programa 3D, cuánta luz le llega de cada dirección teniendo en cuenta las sombras que se hace a sí misma y la luz que rebota y atraviesa la carne. Es lo que más "realidad" le da. |
| `raspberry_fuzz.bin` | 3,6 MB | **97.784 pelillos**, cada uno con 4 puntos, grosor, tipo (terciopelo o lanoso) y a qué bolita pertenece. |
| Malla "Styles" | (dentro del glb) | Los pelos largos dorados y rizados (los estilos secos de la flor), modelados aparte. |

Además trae una "ficha de material" de referencia: color rojo maduro muy saturado, interior rosado anaranjado, la luz entra 2,2 mm en el rojo y apenas 0,2 mm en verde/azul (por eso brilla roja por dentro), índice de refracción 1,38, rugosidad entre 0,19 y 0,40.

## Ajustes de su panel (copiados con "copy JSON")

- **Luces** (tres "cajas de luz" de estudio, sin foto de entorno): principal 1,96 (cálida, arriba-izquierda, muy grande y ancha); relleno 0,25 (casi nada); contraluz 5 (muy fuerte, por detrás). Luz ambiente 0. Reflejos 1,78. Fondo negro.
- **Piel**: difuso/SSS 0,79 · luz a través de las bolitas 1 · transparencia en bordes 2,79 · color de la carne #d0401f · profundidad 0,15 cm · semillas visibles 1,22 · especular 1,39 · ior 1,355 · rugosidad ×1,06 +0,03 · poros 1,2 (tamaño 0,53) · terciopelo 0,43 (#ffd9d9) · oclusión 1,78.
- **Pelillos**: densidad 1 · ancho 2,43 · mínimo 0,9 px · color #f3dcd8 · opacidad 0,32 · halo a contraluz 1,2 · rebote rojo 0,43.
- **Estilos (pelos largos)**: brillo 1,57 · especular 0,29.
- **Post**: exposición 1,25 · ACES Filmic · resplandor 0,5 (umbral 0,9, radio 0,75) · **desenfoque de profundidad activado** (foco 0,75 cm por delante, zona nítida 1,6 cm, cantidad 3) · viñeta 0 · grano 0,035.
- **Cámara**: objetivo de 20° (teleobjetivo, poca deformación) · gira sola, velocidad 1.
- **Rendimiento**: resolución máx. ×1,5 · suavizado de bordes MSAA 4× · filtrado anisótropo 8.
- **Reel** (vídeo automático): cortes cada 0,6 s · giro 38°/s · acercamiento 7 % · movimiento "cámara en mano" 0,6 · destello en el corte 0,15.

Capturas: `capturas/referencia-angulos.jpg` y `capturas/referencia-vs-tu-web-actual.jpg` (fuera del repositorio).

## Comparación característica por característica

Leyenda de la última columna: **Código** = se puede hacer solo programando · **Blender** = necesita modelar u hornear texturas fuera.

| Característica | Cómo lo hace la referencia | Cómo lo hacemos ahora (`js/pasteles3d.js`) | Diferencia | Cómo cerrarla | Vía |
|---|---|---|---|---|---|
| **Textura / color** | Foto de color horneada (3 MB) + variación por bolita + poros finos que se repiten + mapa de abolladuras muy detallado. Rojo vivo con zonas anaranjadas. | Color por vértice liso, bolitas con un rojo oscuro aleatorio (`#5a0812`, tono 0,98) y un "ruido de poros" dibujado en un lienzo. | La nuestra sale granate/morada y sin detalle fino; la suya, roja brillante con poros y matices. | Subir el color hacia su rango (rojo maduro/brillante), variar cada bolita, y generar por código un mapa de poros y abolladuras en 3D (sin costuras). | Código (≈80 %); el 100 % de detalle pintado → Blender |
| **Translucidez / opacidad** | Mapa de **grosor**: donde la carne es fina deja pasar mucha luz roja-naranja (`#d0401f`), sobre todo en los bordes y a contraluz. Además la luz precalculada ya incluye la luz que atraviesa. | Un brillo en el borde según el ángulo de visión (`pow(f,3)`), igual en todas partes, sin tener en cuenta de dónde viene la luz ni el grosor. | La nuestra parece plástico con borde iluminado; la suya parece gominola llena de zumo, con brillo interior. | Cada bolita es casi una esfera: se puede **calcular el grosor exacto** en el propio shader (cuánta carne cruza la luz) y añadir luz que atraviesa según la contraluz. Para manzana, melocotón, etc., grosor aproximado según su forma. | Código |
| **Profundidad: oclusión, sombras de contacto, volumen** | Oclusión horneada (potencia 1,78) + dato "libre / apretada" en cada punto + sombras propias incluidas en la luz precalculada. Sin sombras duras. | Sombra de un foco (bordes duros) + un oscurecido según la altura dentro de cada bolita. | Nos faltan los huecos oscuros suaves entre bolitas y el "aplastado" donde se tocan; nos sobran sombras duras. | Calcular al crear la fruta cuánto rodean a cada punto sus vecinas (oclusión por código), añadir oclusión en pantalla (GTAO, incluido en three.js 0.170) y suavizar la sombra. | Código (muy cerca); exacto → Blender |
| **Brillo (especular)** | Rugosidad variable (0,19–0,40), ior 1,355, especular fuerte (1,39), reflejos de **cajas de luz grandes** (reflejos rectangulares suaves) y terciopelo rosado. | Barniz (clearcoat) + rugosidad fija + entorno "habitación" genérico + brillos puntuales del foco. | Nuestros brillos son puntos pequeños y duros; los suyos, ventanas de luz suaves y alargadas que recorren cada bolita. | Crear un entorno de estudio a medida: un cuarto negro con tres paneles de luz en las mismas posiciones y tamaños; quitar el barniz, rugosidad variable y terciopelo suave. | Código |
| **Pelillos** | ~98.000 pelillos cortos (terciopelo) como cintas finas siempre de cara a la cámara, con grosor mínimo de 0,9 px, color rosado claro, **halo a contraluz** y rebote rojo. Más los pelos largos dorados rizados modelados. | ~200 líneas doradas de 1 px, sin luz propia. Sin terciopelo. | Falta casi todo el "melocotón" de la piel y el halo blanco del contorno. Nuestros pelos largos son rectos y duros. | Generar por código 30.000–60.000 pelillos cortos sobre las bolitas (dibujados todos de una vez), con sombreado de pelo y halo a contraluz; pelos largos curvados como tubitos con brillo. Menos pelillos en móvil. | Código |
| **Iluminación** | 3 cajas de luz (principal grande arriba-izq., relleno casi nulo, contraluz muy fuerte detrás) + iluminación precalculada con 9 texturas. Ambiente 0. | Foco con sombra + 2 contraluces + relleno + entorno "habitación" (0,18). | Parecido en idea, pero sin el volumen que da la luz precalculada y con la luz principal muy pequeña. | Copiar la *colocación* (ángulos, tamaños e intensidades, que son ideas de iluminación, no código) con luces y entorno propios. La luz precalculada se aproxima con oclusión + grosor. | Código (aprox.); luz precalculada real → Blender |
| **Cámara** | Teleobjetivo 20°, giro automático suave, sin deformación; el "reel" añade cortes, acercamientos y temblor de cámara en mano. | Objetivo 26°, órbita lenta con subida y bajada. | Diferencia pequeña: un poco más de perspectiva en la nuestra y sin ese temblor de mano. | Pasar a 20°, ajustar distancia, añadir un temblor muy suave. | Código |
| **Postprocesado** | Exposición 1,25, ACES, resplandor 0,5, **desenfoque de profundidad** (enfoque justo delante), sin viñeta, grano 0,035, bordes suavizados MSAA 4×. | Exposición 0,95, ACES, resplandor 0,16, viñeta fuerte, grano 0,05, **sin desenfoque** y con bordes algo dentados (el postprocesado pierde el suavizado). | La nuestra es más oscura y apagada en los bordes, sin esa sensación de "foto macro". | Suavizado MSAA en el postprocesado, desenfoque de profundidad con bokeh, quitar viñeta, más exposición, menos grano. | Código |

## Qué se puede conseguir solo con código y qué necesita Blender

- **Solo código (opción A)**: luces de estudio, entorno de cajas de luz, brillo, terciopelo, translucidez por grosor calculado, oclusión aproximada, pelillos, cámara y todo el postprocesado. Es lo que más se nota a primera vista.
- **Necesita Blender (opción B)**: la luz precalculada de 9 texturas, la oclusión y el grosor "exactos" de una forma esculpida, bolitas deformadas donde se aprietan unas con otras, y color/abolladuras pintados a alta resolución.

## Plan con dos opciones

### Opción A · Mejorar lo procedural actual (recomendada)
- **Qué haríamos**: entorno de estudio con tres cajas de luz; materiales nuevos con translucidez por grosor; mapas de poros y abolladuras generados; oclusión por vecinas + GTAO; sombra suave; pelillos de terciopelo con halo a contraluz y pelos largos curvados; cámara 20°; MSAA, desenfoque de profundidad, resplandor y grano como la referencia. Aplicado a las seis frutas (la frambuesa la que más se beneficia).
- **Resultado esperado**: la frambuesa, a distancia normal, muy parecida en luz, color, brillo, halo y desenfoque (estimo un 75–85 % de parecido). De muy cerca se notará que las bolitas son más perfectas y el detalle menos rico. Las otras frutas ganan mucho en luz y "foto".
- **Esfuerzo**: solo trabajo mío, sin instalar nada. Se mantiene todo lo que funciona (botones, abrir en dos, cámara automática, imagen fija, formulario).
- **Rendimiento**: sin descargas nuevas (todo se genera en el navegador, quizá 1 s más al cambiar de fruta). En escritorio, 60 fps cómodos. En móvil, automáticamente menos pelillos, menos resolución y sin desenfoque.

### Opción B · Flujo con Blender
- **Qué haríamos**: instalar Blender (≈1 GB, solo si nos das permiso), modelar o mejorar cada fruta y sus dos mitades con su corte por capas, hornear color, oclusión, rugosidad, grosor, abolladuras y (opcional) la luz precalculada; exportar a `.glb` comprimido (KTX2/Draco) y cargarlo en la escena actual.
- **Resultado esperado**: el más cercano a la referencia (90 % o más en la frambuesa), sobre todo de cerca.
- **Esfuerzo**: mucho mayor: seis frutas, cada una partida en dos con interior, horneados largos y muchas pruebas. La animación de apertura hay que rehacerla con las mitades modeladas.
- **Rendimiento**: descargas grandes: entre 5 y 15 MB por fruta incluso comprimido (la referencia usa 37 MB para una sola). Carga más lenta, sobre todo en móvil con datos. Fluidez parecida a la A una vez cargado.

**Recomendación**: empezar por la A. Si después la frambuesa de cerca todavía se queda corta, hacer la B solo para la frambuesa.

## Resultado (opción A aplicada en la rama `estilo-cinematico`)

- **Estudio de luz**: tres paneles de luz reales (principal grande arriba a la izquierda, relleno casi nulo, contraluz fuerte detrás) más un techo muy tenue; los reflejos salen del mismo estudio. Sin sombras duras.
- **Piel**: translucidez calculada por grosor (el rojo atraviesa más que el resto), bordes que dejan pasar luz, brillo interior anaranjado en cada bolita, bordes más oscuros, rebote rojo entre bolitas, poros con relieve real y brillo especular suave.
- **Pelillos**: unos 70.000 pelillos de terciopelo en la frambuesa y 26.000 en el melocotón, con sombreado de pelo y halo a contraluz; pelos largos dorados y rizados que se oscurecen en la punta.
- **Cámara y foto**: objetivo de 20°, temblor mínimo de cámara en mano, suavizado de bordes MSAA, oclusión en pantalla (GTAO), desenfoque de profundidad, resplandor suave, grano 0,035 y exposición 1,25.
- **Móvil**: menos pelillos (40 %), menos resolución, sin desenfoque ni oclusión en pantalla y relieve más suave. En móvil estrecho las frutas van en una sola fila deslizable para no tapar "Ver por dentro" (antes lo tapaban).
- **Sin descargas nuevas**: todo se genera en el navegador con three.js 0.170.
