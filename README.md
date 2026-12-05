# Sitio de descargas de SamiMine (AJ S.A.C.)

Página pública para **descargar la última versión estable** de SamiMine para Android y **solicitar credenciales de acceso**. Se publica en **Netlify** (`https://samimine.netlify.app`). Las solicitudes las atiende la API de **Render** (`app/`, servicio `samimine-api`).

```
web/
├── netlify.toml             Publicación, cabeceras de seguridad y proxy /api/* → API en Render
├── .gitignore
├── public/
│   ├── index.html, styles.css, app.js
│   ├── assets/               Logo (logo.svg original y PNG derivados)
│   └── releases/             stable.json + APK publicados (los genera publish-release, no se editan a mano)
├── scripts/
│   ├── publish-release.mjs   Copia el APK preparado y escribe releases/stable.json
│   └── dev-server.mjs        Vista previa local con la API simulada en memoria
└── test/                     Pruebas de publish-release (node --test)
```

## Cómo funciona la actualización

`public/releases/stable.json` es la **única fuente de verdad** de la versión estable:

| Campo | Uso |
|---|---|
| `versionCode`, `versionName` | La app compara `versionCode` con el instalado; la web muestra `versionName`. |
| `minSupportedVersionCode` | Si la versión instalada es menor, la app exige actualizar (diálogo no descartable). |
| `apk`, `size`, `sha256` | Ruta del APK (mismo sitio), tamaño y huella. La app verifica ambos antes de instalar. |
| `certificateSha256` | Firma esperada. La app rechaza un APK con otra firma. |
| `notes` | Novedades mostradas en la web y en el diálogo de la app. |

La app consulta el manifiesto al abrirse y al volver a primer plano (como máximo cada 6 horas) y también desde **Buscar actualizaciones**. Si hay una versión mayor, la descarga, verifica tamaño, SHA-256, paquete, versión y firma, y la instala con el instalador de Android (el usuario confirma). La dirección del sitio se compila en la app (`updateBaseUrl`, por defecto `https://samimine.netlify.app`).

## Publicar una versión estable

Desde `app/` (requiere `keystore.properties` con la firma de distribución):

```powershell
npm run distribution:prepare -- --version-code 12 --version-name 1.2.0
```

Desde `web/`:

```powershell
npm run release:publish -- --notes-file notas-1.2.0.txt
```

Luego confirma y sube los cambios de `public/releases/` (Netlify despliega cada `git push`), o publica directo desde tu PC:

```powershell
npm run deploy
```

- `notas-1.2.0.txt`: una novedad por línea (máx. 20).
- `--min-supported N` obliga a actualizar a quien tenga un `versionCode` menor que `N`.
- El script rechaza un `versionCode` que no supere al publicado y una firma distinta: así todas las instalaciones pueden actualizarse.

## Solicitudes de credenciales

El formulario envía `POST /api/solicitudes`; Netlify lo reenvía firmado a la API de Render (`backend/functions/server.mjs`, que usa `backend/functions/access-requests.mjs`). La solicitud **no crea cuentas**: queda pendiente en `organizations/{org}/accessRequests` y un administrador la revisa en la app, en **Administración → Solicitudes**, donde puede crear la cuenta con los datos precargados, marcarla como atendida o rechazarla. Cada acción queda en la auditoría.

Protecciones: validación estricta, campo trampa para bots, consentimiento (Ley N.° 29733), límite por conexión (5 por hora), por correo (una solicitud abierta) y global (200 por hora). La IP solo se guarda como hash con sal. Firestore no permite leer ni escribir estas colecciones desde clientes.

Organización receptora: variable `ACCESS_REQUEST_ORGANIZATION` del servicio en Render (por defecto `pilot-mine`).

## Despliegue

### Sitio web en Netlify (esta carpeta)

1. Sube `web/` a su propio repositorio de Git y, en Netlify, **Add new project → Import an existing project**. Netlify lee `netlify.toml`: publica `public/`, ejecuta `npm test` antes de cada despliegue y usa Node 22. No hay que escribir comandos en el panel.
2. Si el nombre `samimine` no está libre, Netlify te dará otro (`https://<nombre>.netlify.app`). En ese caso compila la app con `-PupdateBaseUrl=https://<nombre>.netlify.app`.
3. En **Project configuration → Environment variables** crea `ACCESS_PROXY_SECRET` con un valor largo y aleatorio, marcado como secreto y con alcance **Runtime**. Netlify lo usa para firmar cada solicitud que reenvía a Render. Por ejemplo:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

4. Si el servicio de Render no queda en `https://samimine-api.onrender.com`, cambia esa dirección en las dos reglas `[[redirects]]` de `netlify.toml`.

Sin repositorio, también puedes publicar desde tu PC con `npm run deploy` (te pide iniciar sesión en Netlify la primera vez).

### API en Render (`backend/`)

`backend/render.yaml` define el servicio web `samimine-api` (Node 22, carpeta `functions/`, comando `npm start`, salud en `/healthz`). Atiende `/management` (panel de Administración de la app), `/api/solicitudes` y evalúa las alertas preventivas.

1. Sube `backend/` a su propio repositorio y, en Render, **New → Blueprint** apuntando a él.
2. Render pide dos valores, solo al crear el Blueprint (después se editan en **Environment**):
   - `FIREBASE_SERVICE_ACCOUNT`: el contenido del JSON de una cuenta de servicio del proyecto Firebase (Consola de Firebase → Configuración del proyecto → Cuentas de servicio → Generar nueva clave privada). Puedes pegarlo tal cual o en base64. Si prefieres un archivo, déjala vacía y sube el Secret File `firebase-service-account.json`. Nunca subas la clave al repositorio.
   - `ACCESS_PROXY_SECRET`: **el mismo valor** que pusiste en Netlify. Sin él, la API acepta solicitudes que no vienen del sitio.

   El servicio no arranca si falta la clave, si no es válida o si es de otro proyecto que `FIREBASE_PROJECT_ID` (`samimine-dev`); el motivo aparece en los registros de Render.
3. Desde `backend/`, instala las herramientas (`npm install`) y despliega reglas e índices de Firestore (la escucha de alertas usa un índice nuevo):

```powershell
npm run deploy:rules
```

4. Si la dirección final no es `https://samimine-api.onrender.com`, compila la app con `-PmanagementUrl=https://<servicio>.onrender.com/management`.

El plan gratuito de Render se suspende tras 15 minutos sin uso y tarda cerca de un minuto en despertar. La página lo despierta al abrirse (`/api/salud`), pero Netlify corta los proxys a los 26 s: si alguien envía el formulario justo al abrir la página, verá «El servicio se está iniciando» y podrá reenviarlo. Para uso continuo, cambia `plan: free` por `starter` en `render.yaml`.

## Vista previa local

```powershell
npm run dev
```

Abre `http://localhost:5050`. Las solicitudes se validan con el mismo código de la función y se guardan solo en memoria. Para ver el estado «descarga disponible», genera un `stable.json` con `release:publish` o copia uno de ejemplo en `public/releases/`.

### Probar la actualización en un emulador

1. Publica en local una versión mayor con `release:publish` (queda en `public/releases/`) y deja `npm run dev` en marcha.
2. Compila e instala una versión menor que apunte al servidor local: `gradlew.bat :app:assembleDebug -PversionCode=1 -PversionName=1.0.0 -PupdateBaseUrl=http://127.0.0.1:5050`. Ambas deben estar firmadas con la misma clave.
3. Redirige el puerto del emulador hacia tu PC:

```powershell
adb reverse tcp:5050 tcp:5050
```

Usa `127.0.0.1` y no `10.0.2.2`: desde Android 17 (API 37) el sistema trata `10.0.2.x` como red local y la bloquea para las apps sin el permiso `ACCESS_LOCAL_NETWORK`, y la app mostraría «No hay conexión». En producción no afecta, porque el sitio es público y usa HTTPS.
