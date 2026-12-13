# Mis Décimos · Lotería de Navidad 2026

Cartera (wallet) para apuntar tus décimos y participaciones del Sorteo Extraordinario de Navidad del 22 de diciembre de 2026 y comprobarlos todos con un solo botón: **VER PREMIOS**.

- **Web/PWA** servida por un pequeño servidor Node (desplegable en Northflank con el `Dockerfile`).
- **APK de Android** generado con Capacitor por GitHub Actions y publicado en *Releases* (`apk-latest`).

## Qué hace

- Cada apunte guarda: número, tipo (décimo o participación), nº de décimos/participaciones, importe jugado y una etiqueta opcional ("Peña del trabajo", "compartido con Ana"…).
- **VER PREMIOS** consulta el feed y muestra: total ganado (bruto y neto), balance frente a lo jugado y la lista de números con el desglose de cada premio (Gordo, aproximaciones, centenas, dos últimas cifras, reintegro, pedrea…).
- Las participaciones cobran en proporción al importe jugado: `premio al décimo × importe / 20 €`.
- **Impuestos**: retención del 20 % sobre lo que supere 40.000 € por décimo (proporcional en participaciones).
- **En directo**: el 22 de diciembre los resultados se refrescan solos cada 30 s.
- **Modo prueba** (Ajustes): comprueba tus números con los premios mayores del sorteo de 2025.
- Copia de seguridad: exportar / importar en JSON. Los datos se guardan solo en el dispositivo.

## Feed de premios

**Importante:** SELAE responde HTTP 403 a las peticiones desde centros de datos (Northflank incluido). Por eso:

- **APK**: el móvil consulta directamente a SELAE (HTTP nativo de Capacitor, sin CORS) y calcula los premios en el propio dispositivo. Si falla, usa el servidor.
- **Web**: el servidor usa SELAE si responde y, si no, El País (premios mayores + consulta por número). La API de El País suele activarse solo en los días del sorteo.
- `GET /api/diag` muestra qué fuentes responden desde el servidor.

El servidor (`server/feed.js`) combina:

1. **SELAE** (`loteriasyapuestas.es/servicios`):
   - `buscadorSorteos?game_id=LNAC&fechaInicioInclusiva=20261222…` → datos del sorteo y premios mayores.
   - `premioDecimoWeb?idsorteo=1332409102` → lista completa de números premiados con el premio total por décimo (en céntimos). Hasta que empieza el sorteo responde `"E019"` (sin datos).
2. **El País** (`api.elpais.com/ws/LoteriaNavidadPremiados`) como respaldo para premios mayores y consulta por número.
3. Motor propio (`public/js/engine.js`) con el programa de premios de 2026, que calcula el desglose y cubre los premios derivados (aproximaciones, centenas, terminaciones, reintegro) aunque la lista no esté completa.

Variables de entorno opcionales: `PORT` (8080), `SELAE_ID_SORTEO`, `SORTEO_FECHA` (aaaammdd), `DISABLE_ELPAIS=1`.

### API

| Método | Ruta | Descripción |
| --- | --- | --- |
| GET | `/api/estado` | Estado del sorteo (`pendiente`, `en_curso`, `terminado`) y números premiados |
| POST | `/api/comprobar` | `{"numeros":["79432","00032"]}` → premio por décimo y desglose de cada número |
| GET | `/api/comprobar?n=79432,00032` | Igual, por query string |
| GET | `/api/salud` | Health check |

Añade `?demo=1` para usar el sorteo de 2025.

## Desarrollo

```bash
npm test          # tests del motor de premios y del parser del feed
npm start         # http://localhost:8080
```

## Despliegue en Northflank

1. *Create new → Service → Combined service* (build + deploy).
2. Repositorio: este repo, rama `main`. Build type: **Dockerfile** (`/Dockerfile`).
3. Puerto: **8080**, protocolo HTTP, **público**.
4. Plan: el más pequeño basta (nf-compute-10).
5. Copia la URL pública (`https://…code.run`).

## APK

**Descarga directa:** https://p01--loteria-navidad-wallet--bxwqmgr26l5m.code.run/descargar redirige al APK de la última versión final de GitHub Releases (o a la versión de prueba `apk-latest` si aún no hay ninguna final). La web muestra un botón «Descargar para Android».

1. En GitHub: *Settings → Secrets and variables → Actions → Variables* → crea `API_BASE_URL` con la URL de Northflank (sin barra final).
2. *Actions → APK Android → Run workflow* (también se ejecuta en cada push a `main`).
3. Descarga `MisDecimos-Navidad-2026.apk` desde *Releases → apk-latest*.

### Google Play

Con los *secrets* `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` y `ANDROID_KEY_PASSWORD` el workflow firma la app con la clave de subida y publica también `MisDecimos-Navidad-2026.aab`, que es el archivo para Play Console. El `versionCode` es el número de build. La ficha (textos, capturas, gráfico y respuestas de los formularios) está en `store/`.

Sin esos secrets, el APK es de tipo *debug* (firmado con la clave de depuración): se instala directamente en el móvil, no está pensado para Google Play. La URL del servidor también se puede cambiar dentro de la app en *Ajustes → Servidor de resultados*.

---

App independiente, sin relación con SELAE. El único documento válido para cobrar es la lista oficial de premios.
