# Servidor de bots: Maestro y subbots

Un solo programa que mantiene conectados el bot Maestro (tu número) y los subbots de tus clientes. Habla con la plataforma de Cloudflare para saber quién pagó, cuánto dura cada plan y si su token es válido.

## Cómo lo vive un cliente

1. Entra a la web, inicia sesión con Google y paga (o canjea un vale). Recibe un código `BOT-XXXX-XXXX`.
2. Envía `!code BOT-XXXX-XXXX` (con su código) al bot Maestro por WhatsApp. Su número queda ligado a su cuenta. El botón «Abrir en WhatsApp» de la web ya deja el mensaje escrito.
3. Genera su token en el panel y lo envía con `!token sb_...`.
4. Escribe `!vincular`: el Maestro le da un código de 8 caracteres que escribe en WhatsApp > Dispositivos vinculados > Vincular con el número de teléfono.
5. Su bot ya responde. En cada grupo donde lo quiera, el dueño escribe `!open`.

El Maestro entiende: `!code`, `!estado`, `!token`, `!vincular`, `!nombre`, `!propietario`, `!prefijo`, `!correo`, `!diagnostico`, `!reiniciar`, `!desvincular confirmar`, `!renovar`, `!canjear` y `!ayuda`. Con varios bots se pone el número del bot antes del texto (`!nombre 2 Mi bot`).

## Qué hace cada subbot

- Stickers (`!sc`, `!sti`, `!tovideo`, `!exaudio`...), descargas (`!ytaudio`, `!tt`...), moderación de grupos (`!mute`, `!warn`, `!antilink`, `!tagall`...), `!info` y `!ping`.
- Usa el prefijo que su dueño elija (`!prefijo .`).
- Solo responde en los grupos que el dueño abre con `!open`. Los chats privados están cerrados salvo que el dueño escriba `!privado on`.
- Packs de stickers (`!cspack`, `!addspack`, `!downspack`, `!bspack`, `!pubspack`...) y stickers con sonido (`!saudio`). Se guardan en la plataforma (Cloudflare KV o R2), no en este servidor, así que los packs son de la persona y los puede usar desde cualquier subbot. Salen en la página `/stickers.html` solo si su creador los hace públicos.
- Si tu versión de Baileys puede enviar packs completos de WhatsApp, el pack llega con su botón de agregar; si no, llega como stickers sueltos. Compruébalo con `!spack check` en tu chat.

## Lo que hace solo el servidor

- Cada 10 minutos revisa el plan y el token de cada bot.
- Avisa por el Maestro 3 días y 1 día antes de vencer, y cuando el bot vence (se apaga).
- Si el cliente renueva (web o `!canjear`), el bot se vuelve a encender solo.
- Si el cliente genera un token nuevo, el bot se detiene hasta que envíe el nuevo.
- Si la plataforma no responde, no apaga a nadie.
- Si WhatsApp cierra la sesión, avisa al cliente para que use `!vincular`.

## Instalar

Requisitos: Node.js 20.6 o más, `ffmpeg` y `yt-dlp` (los mismos del bot anterior).

```bash
npm install
cp .env.example .env     # luego edítalo
npm start
```

En `.env`: `PLATAFORMA_URL` (la dirección de tu Worker) y `BOT_API_KEY`, que debe ser **la misma** que guardaste en Cloudflare con `npx wrangler secret put BOT_API_KEY`.

La primera vez, la consola muestra un código: escríbelo en el WhatsApp del número del Maestro (Dispositivos vinculados > Vincular con el número de teléfono).

Para dejarlo siempre encendido en un servidor:

```bash
npm i -g pm2
pm2 start maestro.js --name maestro --node-args="--env-file=.env"
pm2 save
```

## El Maestro en tu número personal

Como el número del Maestro también es el que usas para chatear:

- **El Maestro solo responde a mensajes que empiecen con `!`.** Tus conversaciones normales, y los códigos sueltos, no reciben respuesta. Un comando que no existe tampoco recibe respuesta. Por eso el código se envía como `!code BOT-XXXX-XXXX`.
- Tus propios mensajes en chats con otras personas se ignoran. Solo atiende los comandos que te escribas a ti mismo o los que le lleguen de clientes.
- Los subbots **no atienden el chat con el Maestro**: aunque el cliente use su mismo número para el bot y para hablar con el Maestro, ahí solo contesta el Maestro.
- `!ayuda`, `!menu` e `!info` muestran el menú del Maestro (y en un subbot, el menú de ese subbot).

## Créditos, menú y precio

- El menú de comandos de todos los bots empieza siempre con los créditos: `★彡《 𝐌𝐮𝐜𝐡𝐢𝐤'𝐬 𝐍𝐞𝐭 》彡★ by Muchikic`, `muchiks.net` y la dirección de la plataforma. Todo sale del `.env` (`MARCA_TITULO`, `MARCA_CREDITO`, `MARCA_WEB`, `MARCA_PLATAFORMA`). Si `MARCA_PLATAFORMA` está vacío se usa la dirección de `PLATAFORMA_URL`; cuando tengas tu dominio, ponlo ahí.
- **Todos** los stickers llevan estos créditos (los que crea el bot y los que se agregan a un pack, aunque ya existieran):

```
★彡《 𝐌𝐮𝐜𝐡𝐢𝐤'𝐬 𝐍𝐞𝐭 》彡★
muchiks.net
《  nombre del subbot  》de propietario

☆》Usuario: @quien lo creó

☆》By  Muchikic
```

- El nombre del **propietario** sale de la cuenta de Google, y el cliente lo cambia con `!propietario <nombre>` (`!propietario quitar` vuelve al de la cuenta). El nombre del subbot se cambia con `!nombre`. Los cambios valen para los stickers nuevos.
- El **precio por bot** ya no va en el `.env`: se cambia en el panel admin de la web y `!renovar` siempre muestra el vigente.

## Probar el Maestro

- Si el Maestro corre en **tu propio número**, puedes escribirte a ti mismo para probarlo con comandos (`!info`, `!ayuda`, `!ping`, `!estado`...). Sus propias respuestas no se vuelven a procesar.
- Los mensajes de tus clientes llegan desde otros números. Para probar el recorrido completo de un cliente (código, token, vincular), escribe al Maestro **desde otro número** (otro teléfono o un amigo). Si usas tu mismo número como cliente, el Maestro y el subbot compartirían la misma cuenta de WhatsApp y se pisarían.
- `!info` y `!ayuda` del Maestro muestran sus comandos. `!info` de un **subbot** es otro menú (stickers, descargas...) y solo funciona en el WhatsApp ya vinculado de ese bot.
- Si no responde: mira la consola. Debe decir `Maestro conectado`. Revisa que `MAESTRO_NUMBER` sea el número que vinculaste.

## Descargas y YouTube

YouTube bloquea con frecuencia las IP de servidores. Si ves «YouTube no está disponible desde este servidor», sigue **GUIA-YOUTUBE.md**. Para diagnosticar: escribe `!dlcheck` en el chat contigo mismo (número del Maestro). Las cookies se guardan enviándote a ti mismo el archivo `cookies.txt` con el texto `!ytcookies`. Esos dos comandos **solo funcionan desde ahí**: los subbots no pueden ejecutarlos.

## Datos y seguridad

- Todo se guarda en la carpeta `data/`: `estado.json` (tokens y avisos), `maestro-sesion/` y `subbots/<id>/` (sesión de WhatsApp y grupos abiertos de cada bot). **Quien tenga esa carpeta controla esos WhatsApp**: no la subas a git ni la compartas. Haz copias periódicas.
- Si pierdes `data/`, cada cliente debe volver a enviar su token y vincular su número.
- Los subbots no pueden ejecutar `!dlcheck` ni `!ytcookies`: esos comandos tocan archivos compartidos del servidor. Solo los atiende el Maestro cuando se los escribes tú desde tu autochat.

## Límites que debes conocer

- **Memoria:** cada sesión de WhatsApp usa unos 100 a 150 MB. `MAX_SUBBOTS` pone el tope; ajústalo a tu máquina.
- **GitHub Codespaces** se apaga por inactividad y no sirve para clientes de pago. Úsalo para desarrollar y pasa a Oracle u otro servidor para vender.
- Los packs y audios nuevos cuentan contra los límites diarios de escritura de Cloudflare KV (1 000 al día en el plan gratis). Mira `plataforma-bots/README.md`.
- Todos los subbots comparten la IP del servidor: si YouTube la bloquea, falla para todos.
- WhatsApp no permite oficialmente bots con Baileys: los números pueden ser bloqueados. Avísalo en tus términos del servicio.
- Si algo falla con un cliente, empieza por pedirle `!diagnostico`: le dice qué paso falta.
