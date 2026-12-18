# YouTube no deja descargar desde mi servidor

Si el bot responde «YouTube no está disponible desde este servidor» o «YouTube no deja descargar», **no es un fallo del comando ni de tu código**: YouTube bloquea con frecuencia las direcciones IP de servidores (GitHub Codespaces, Oracle y otros VPS) y pide iniciar sesión («Sign in to confirm you're not a bot»). Desde tu casa suele funcionar; desde un servidor, muchas veces no.

Esta guía está basada en lo que se publica sobre yt-dlp hasta diciembre de 2026. Es un tema que cambia seguido: si algo ya no aplica, revisa la documentación de yt-dlp.

## 1. Diagnóstico (30 segundos)

Escribe `!dlcheck` **en el chat contigo mismo** (el del número del Maestro). Solo funciona ahí: los subbots y los clientes no pueden ejecutarlo, porque toca archivos compartidos del servidor. Te dice si están yt-dlp y ffmpeg, qué cookies hay y si YouTube responde de verdad.

## 2. Qué probar, en este orden

| Paso | Qué hacer | Resultado esperado |
|---|---|---|
| 1 | **Actualizar yt-dlp**: `sudo yt-dlp -U` (o `pip install -U "yt-dlp[default]"` si lo instalaste con pip) | Arregla fallos de extracción. **No arregla el bloqueo por IP** |
| 2 | **Entorno de JavaScript**. YouTube exige que yt-dlp resuelva desafíos con un motor de JavaScript. Con Node 22 o más nuevo basta (`YTDLP_JS_RUNTIME=node`, ya es el valor por defecto). Si tu Node es más viejo, instala Deno 2.3 o más nuevo y usa `YTDLP_JS_RUNTIME=deno` | Quita errores de «desafío» y de formatos que faltan |
| 3 | **Cookies de una cuenta secundaria de Google** (ver abajo) | Es lo que más suele resolverlo desde un servidor |
| 4 | **Proxy residencial** en `YTDLP_PROXY` | Cambia la IP que ve YouTube. Es de pago |
| 5 | **Correr el bot en una IP residencial** (una PC o Raspberry en casa) | Es lo más fiable, pero deja de ser un servidor en la nube |
| 6 | Proveedor de PO token (bgutil) | Ayuda con formatos, pero **por sí solo no sortea el bloqueo por IP de datacenter**: necesita cookies también. Es avanzado y opcional |

### Cookies (paso 3)

1. Crea o usa una **cuenta de Google secundaria**. No uses tu cuenta principal: YouTube puede limitar o bloquear cuentas que se usan con herramientas.
2. En una **ventana privada** del navegador, inicia sesión en youtube.com y exporta las cookies de youtube.com en formato **Netscape (`cookies.txt`)** con una extensión de exportación. Cierra la ventana enseguida: YouTube renueva las cookies en las pestañas abiertas y las del archivo dejarían de servir.
3. En el chat contigo mismo (número del Maestro), **adjunta el archivo `cookies.txt` y escribe `!ytcookies`** como texto, o responde al archivo con ese comando. El bot lo guarda y borra el mensaje, porque esas cookies equivalen a tu sesión.
4. Prueba con `!dlcheck`.

Las cookies pueden caducar antes cuando se usan desde la IP de un servidor. Si vuelve a fallar, repite el proceso.

Otra opción es poner la ruta del archivo en `YTDLP_COOKIES` en el `.env`.

## 3. Mientras tanto

- **TikTok, Instagram, Facebook, X, Reddit, Vimeo, SoundCloud y otros** no dependen de esto y siguen funcionando.
- Cuando alguien busca por nombre (`!ytbuscar`) y YouTube no deja, el bot busca en SoundCloud, pero **solo envía un resultado si el nombre coincide y la duración es razonable** (entre 45 segundos y 8 minutos, salvo que la búsqueda diga «mix», «hora», «live»...). Si no encuentra algo fiable, lo dice en vez de mandar una canción equivocada. Esa función se apaga con `YT_RESPALDO_SOUNDCLOUD=0`.
- Si los «clientes» alternativos de YouTube (`YT_CLIENTES`, por defecto `android_vr,tv,mweb`) te dan problemas, prueba `YT_CLIENTES=none`.

## 4. Si vendes bots

- Presenta las descargas de YouTube como **«hasta donde YouTube lo permita»**, no como una garantía. Es el único sitio que puede fallar por el servidor y no por tu código.
- Descargar de YouTube puede ir contra sus términos de servicio. Pon un aviso de uso responsable en tus términos y no hagas publicidad de «descargas ilimitadas».
- Que una función dependa de cookies de una cuenta o de un proxy es un costo y un riesgo tuyos, no del cliente: decide si lo asumes antes de prometerlo en un plan.
