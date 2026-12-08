# Tacos ALV · Tarjeta de sellos

App web (PWA, se instala en el celular) para llevar la tarjeta de lealtad de los clientes frecuentes de **Tacos ALV**:
cada visita suma un sello y al juntar **8 sellos** el cliente desbloquea su premio (**comida gratis**).

- **Personal** (con clave): registra clientes, agrega sellos, entrega premios, ve el historial y comparte la tarjeta (QR / WhatsApp).
- **Cliente** (sin clave): abre su link o QR personal y ve su tarjeta en vivo; al completar 8 sellos aparece "¡Premio desbloqueado!".

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html` | Toda la app (diseño, pantallas del personal y del cliente). |
| `config.js` | Datos de conexión a Supabase y textos (premio, sellos, lema). |
| `supabase/schema.sql` | Base de datos: tablas y funciones. Se puede volver a correr sin perder datos. |
| `sw.js` | Permite abrir la app rápido y sin internet. **Sube `VERSION`** cada vez que cambies algo. |
| `manifest.webmanifest`, `img/` | Ícono y datos para instalar la app. Logo tomado del menú de Tacos ALV. |
| `vendor/qrcode.js` | Generador de códigos QR (Kazuhiko Arase, licencia MIT). |

## Cómo funciona la seguridad

- Las tablas no se pueden leer directo; todo pasa por funciones de la base de datos.
- Las funciones `personal_*` piden la **clave del personal** (se guarda solo su hash bcrypt). Muchos intentos fallidos hacen lento cada intento.
- `cliente_tarjeta` solo regresa el **nombre de pila y los sellos** de un cliente, y solo con su token secreto (24 caracteres aleatorios) que va en su link/QR. Si un cliente pierde o comparte su link, el personal puede generarle uno nuevo ("Link nuevo").
- La "publishable key" de `config.js` es pública a propósito.

## Poner en marcha (una sola vez)

1. Crear un proyecto en [Supabase](https://supabase.com) (región `us-east-1` está bien).
2. Correr `supabase/schema.sql` (en el *SQL Editor* del panel, o con la CLI:
   `npx supabase db query --remote=<ref-del-proyecto> --file supabase/schema.sql`).
3. Crear la clave del personal (cámbiala por la tuya, mínimo 8 caracteres):
   ```sql
   insert into private.config(id, clave_hash) values (1, extensions.crypt('LA-CLAVE', extensions.gen_salt('bf', 8)))
   on conflict (id) do update set clave_hash = excluded.clave_hash;
   ```
   Después se puede cambiar desde la app (⚙️ Ajustes).
4. En `config.js` poner `SUPABASE_URL` (`https://<ref>.supabase.co`) y `SUPABASE_KEY` (Project Settings → API Keys → *publishable key*).
5. Publicar: el repositorio usa GitHub Pages (rama `main`, carpeta raíz).

## Uso diario

1. El personal instala la app desde el link (Chrome → *Instalar app* / Safari → *Agregar a inicio*) y entra con la clave.
2. **Cliente nuevo**: botón *Nuevo* → nombre y teléfono → se le da su primer sello y aparece su **QR** para que lo escanee (o se le manda por WhatsApp).
3. **Cliente que regresa**: buscarlo por nombre o teléfono → *Agregar sello*. Si ya recibió un sello hace menos de 3 horas, la app pregunta antes de dar otro. Cada sello se puede *Deshacer*.
4. Con 8 sellos aparece **🎁 Entregar premio**: al entregarlo la tarjeta vuelve a 0 y se cuenta el premio en su historial.

## Cambiar reglas o textos

- Premio, lema y pie de la tarjeta: `config.js`.
- Número de sellos: `META` en `config.js` **y** `private.meta()` y el `check (sellos between 0 and 8)` en `supabase/schema.sql` (volver a correrlo).

## Probar en la computadora

```
python -m http.server 8080
```
y abrir http://localhost:8080
