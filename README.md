# Tacos ALV · Tarjeta de sellos

App web (PWA, se instala en el celular) para llevar la tarjeta de lealtad de los clientes frecuentes de **Tacos ALV**:
cada visita suma un sello y al juntar **8 sellos** el cliente desbloquea su premio (**comida gratis**).

- **Personal** (con clave): registra clientes, agrega sellos, entrega premios, ve el historial y comparte la tarjeta (QR / WhatsApp).
- **Cliente** (sin clave): abre su link o QR personal y ve su tarjeta en vivo; al completar 8 sellos aparece "¡Premio desbloqueado!".
- **Datos**: en una **hoja de cálculo de Google** (pestañas *Clientes* y *Movimientos*) que el dueño puede abrir cuando quiera.

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html` | Toda la app (diseño, pantallas del personal y del cliente). |
| `config.js` | Dirección del servidor (`API_URL`) y textos (premio, sellos, lema). |
| `google/Codigo.gs` | El "servidor": se pega en la hoja de cálculo (Apps Script). |
| `google/appsscript.json` | Ajustes del script (zona horaria, acceso de la web app). Solo se usa con `clasp`. |
| `sw.js` | Permite abrir la app rápido y sin internet. **Sube `VERSION`** cada vez que cambies algo. |
| `manifest.webmanifest`, `img/` | Ícono y datos para instalar la app. Logo tomado del menú de Tacos ALV. |
| `vendor/qrcode.js` | Generador de códigos QR (Kazuhiko Arase, licencia MIT). |

## Poner en marcha (una sola vez, ~10 minutos)

1. Con la cuenta de Google que será dueña de los datos, crea una hoja nueva en https://sheets.new y llámala **Tacos ALV · Sellos**.
2. En la hoja: **Extensiones → Apps Script**. Borra lo que trae, pega todo `google/Codigo.gs` y guarda (💾).
3. En el editor, en **⚙️ Configuración del proyecto**, pon la zona horaria **(GMT-05:00) Cancún**.
4. **Implementar → Nueva implementación** → tipo **Aplicación web**:
   - *Ejecutar como*: **Yo**
   - *Quién tiene acceso*: **Cualquier persona**
   - **Implementar** → Google pide permisos ("Revisar permisos" → elegir la cuenta → *Configuración avanzada* → *Ir a …* → *Permitir*).
   - Copia la **URL de la aplicación web** (termina en `/exec`).
5. Vuelve a la hoja y recárgala: aparece el menú **Tacos ALV → Crear o cambiar la clave del personal**. Crea la clave (mínimo 8 caracteres). Esto también crea las pestañas *Clientes* y *Movimientos*.
   Si el menú no aparece, créala desde el editor: escribe la clave en `CLAVE_INICIAL`, ejecuta la función `configurar` y luego borra la clave del código.
6. Pega la URL en `config.js` → `API_URL`, sube `VERSION` en `sw.js` y publica (GitHub Pages, rama `main`).

> Si después cambias `Codigo.gs`: **Implementar → Administrar implementaciones → ✏️ → Versión: nueva → Implementar**. Así la URL no cambia.

## Cómo funciona la seguridad

- La hoja **no** se comparte con nadie; solo el script (que corre como el dueño) la lee y escribe.
- Las funciones `personal_*` piden la **clave del personal**. Solo se guarda su hash en las *Propiedades del script*, nunca la clave. Muchos intentos fallidos hacen lento cada intento.
- `cliente_tarjeta` solo regresa el **nombre de pila y los sellos** de un cliente, y solo con su token secreto (40 caracteres aleatorios) que va en su link/QR. El token está en la columna B (oculta) de *Clientes*.
- Si un cliente pierde o comparte su link, el personal le genera uno nuevo ("Link nuevo") y el anterior deja de servir.
- Los textos que empiezan con `=`, `+`, `-` o `@` se guardan como texto, no como fórmula.

## Uso diario

1. El personal instala la app desde el link (Chrome → *Instalar app* / Safari → *Agregar a inicio*) y entra con la clave.
2. **Cliente nuevo**: botón *Nuevo* → nombre y teléfono → se le da su primer sello y aparece su **QR** para que lo escanee (o se le manda por WhatsApp).
3. **Cliente que regresa**: buscarlo por nombre o teléfono → *Agregar sello*. Si ya recibió un sello hace menos de 3 horas, la app pregunta antes de dar otro. Cada sello se puede *Deshacer*.
4. Con 8 sellos aparece **🎁 Entregar premio**: al entregarlo la tarjeta vuelve a 0 y se cuenta el premio.

Se recomienda **no editar a mano** las pestañas mientras el personal usa la app (sobre todo no mover ni ordenar filas); para consultar, usa filtros o una copia.

## Cambiar reglas o textos

- Premio, lema y pie de la tarjeta: `config.js`.
- Número de sellos: `META` en `config.js` **y** en `google/Codigo.gs` (y volver a implementar).

## Pasar el proyecto a otra persona

- **Código**: transferir el repositorio de GitHub (Settings → Transfer) o que lo copie (fork).
- **Datos**: compartir la hoja y transferirle la propiedad. Luego esa persona debe hacer su propia implementación (paso 4) y poner la nueva URL en `config.js`.

## Probar en la computadora

```
python -m http.server 8080
```
y abrir http://localhost:8080
