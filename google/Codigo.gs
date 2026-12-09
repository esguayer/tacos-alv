// Tacos ALV · Tarjeta de sellos · servidor en Google Apps Script
//
// Este código va pegado en la hoja de cálculo (Extensiones → Apps Script) y se publica como
// "Aplicación web". La app (index.html) le manda peticiones POST con { fn, args }.
//
// Seguridad:
//  * Las funciones personal_* piden la clave del personal. Solo se guarda su hash (Propiedades del script),
//    nunca la clave. Muchos intentos fallidos hacen lento cada intento.
//  * cliente_tarjeta solo regresa el nombre de pila y los sellos de un cliente, con su token secreto.
//  * El token de cada cliente está en la columna B (oculta) de la hoja Clientes: no la compartas.

const META = 8;                 // sellos para el premio (igual que META en config.js)
const ZONA = 'America/Cancun';  // hora de Playa del Carmen
const H_CLIENTES = 'Clientes', H_MOV = 'Movimientos';
const COLS = ['id', 'token', 'nombre', 'telefono', 'nota', 'sellos', 'premios', 'ultimo_sello', 'creado', 'actualizado'];
const TITULOS = ['ID', 'Token (link secreto)', 'Nombre', 'Teléfono', 'Nota', 'Sellos', 'Premios canjeados', 'Último sello', 'Alta', 'Actualizado'];
const FECHAS = ['ultimo_sello', 'creado', 'actualizado'];
const TIPOS = { alta: 'Alta', sello: 'Sello', quitar: 'Sello quitado', canje: 'Premio entregado' };

// ───────────── Configuración inicial ─────────────
// Para crear o cambiar la clave desde este editor:
//   1) escribe la clave entre las comillas de CLAVE_INICIAL y guarda (💾);
//   2) arriba elige la función "configurar" y presiona ▶ Ejecutar;
//   3) BORRA la clave de CLAVE_INICIAL y guarda otra vez.
const CLAVE_INICIAL = '';

function configurar() {
  if (CLAVE_INICIAL.length < 8) throw new Error('Escribe en CLAVE_INICIAL una clave de mínimo 8 caracteres, guarda y vuelve a ejecutar.');
  guardarClave(CLAVE_INICIAL);
  hojaClientes(); hojaMov();
  console.log('Listo: clave guardada. Los datos están en esta hoja: ' + libro().getUrl());
  console.log('Ahora borra la clave de CLAVE_INICIAL y guarda.');
}

// La hoja de datos: la hoja donde está pegado este código o, si el código está aparte,
// una hoja "Tacos ALV · Sellos" que se crea una sola vez y se recuerda.
function libro() {
  const ss = SpreadsheetApp.getActive();
  if (ss) return ss;
  const p = PropertiesService.getScriptProperties(), id = p.getProperty('hoja_id');
  if (id) return SpreadsheetApp.openById(id);
  const nuevo = SpreadsheetApp.create('Tacos ALV · Sellos');
  p.setProperty('hoja_id', nuevo.getId());
  return nuevo;
}

// ───────────── Menú en la hoja (solo si el código está dentro de la hoja) ─────────────

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Tacos ALV')
    .addItem('Crear o cambiar la clave del personal', 'menuClave')
    .addToUi();
}

function menuClave() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('Clave del personal', 'Escribe la nueva clave (mínimo 8 caracteres). Los celulares que ya entraron tendrán que volver a entrar.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const k = r.getResponseText();
  if (k.length < 8) { ui.alert('La clave debe tener mínimo 8 caracteres.'); return; }
  guardarClave(k);
  hojaClientes(); hojaMov();
  ui.alert('Listo: clave guardada.');
}

// ───────────── Web app ─────────────

function doGet() {
  return ContentService.createTextOutput('Tacos ALV · servidor de sellos funcionando.');
}

function doPost(e) {
  let res;
  try {
    const pet = JSON.parse(e.postData.contents);
    const f = Object.prototype.hasOwnProperty.call(API, pet.fn) ? API[pet.fn] : null;
    res = f ? f(pet.args || {}) : { ok: false, error: 'desconocida' };
  } catch (err) {
    console.error(err);
    res = { ok: false, error: 'servidor' };
  }
  return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
}

const API = {
  personal_entrar(a) {
    if (!PropertiesService.getScriptProperties().getProperty('clave_hash')) return { ok: false, error: 'sin_clave' };
    return { ok: claveOk(a.p_clave), meta: META };
  },

  personal_clientes(a) {
    if (!claveOk(a.p_clave)) return { ok: false, error: 'clave' };
    const lista = leer().filas.map(f => f.c);
    lista.sort((x, y) => String(y.actualizado).localeCompare(String(x.actualizado)));
    return { ok: true, meta: META, clientes: lista, hoy: resumenHoy() };
  },

  personal_alta(a) {
    if (!claveOk(a.p_clave)) return { ok: false, error: 'clave' };
    const nombre = limpiarNombre(a.p_nombre), tel = soloDigitos(a.p_telefono);
    if (!nombre) return { ok: false, error: 'nombre' };
    if (tel && (tel.length < 7 || tel.length > 15)) return { ok: false, error: 'telefono' };
    return conCandado(() => {
      const { h, filas } = leer();
      if (tel && filas.some(f => f.c.telefono === tel)) return { ok: false, error: 'repetido' };
      const ahora = new Date().toISOString();
      const c = { id: Utilities.getUuid(), token: nuevoToken(), nombre, telefono: tel, nota: limpiarNota(a.p_nota),
        sellos: 0, premios: 0, ultimo_sello: null, creado: ahora, actualizado: ahora };
      escribir(h, h.getLastRow() + 1, c);
      movimiento(c, 'alta');
      return { ok: true, cliente: c };
    });
  },

  personal_editar(a) {
    if (!claveOk(a.p_clave)) return { ok: false, error: 'clave' };
    const nombre = limpiarNombre(a.p_nombre), tel = soloDigitos(a.p_telefono);
    if (!nombre) return { ok: false, error: 'nombre' };
    if (tel && (tel.length < 7 || tel.length > 15)) return { ok: false, error: 'telefono' };
    return conCandado(() => {
      const { h, filas } = leer();
      if (tel && filas.some(f => f.c.telefono === tel && f.c.id !== a.p_id)) return { ok: false, error: 'repetido' };
      return cambiar(h, filas, a.p_id, c => {
        c.nombre = nombre; c.telefono = tel; c.nota = limpiarNota(a.p_nota);
      });
    });
  },

  // Agrega un sello. No pasa de la meta: al llegar, hay que entregar el premio primero.
  personal_sellar(a) {
    if (!claveOk(a.p_clave)) return { ok: false, error: 'clave' };
    return conCandado(() => {
      const { h, filas } = leer();
      const f = filas.find(f => f.c.id === a.p_id);
      if (!f) return { ok: false, error: 'no_existe' };
      if (f.c.sellos >= META) return { ok: false, error: 'completa', cliente: f.c };
      return cambiar(h, filas, a.p_id, c => { c.sellos++; c.ultimo_sello = new Date().toISOString(); }, 'sello');
    });
  },

  // Quita un sello (para corregir un error).
  personal_quitar(a) {
    if (!claveOk(a.p_clave)) return { ok: false, error: 'clave' };
    return conCandado(() => {
      const { h, filas } = leer();
      const f = filas.find(f => f.c.id === a.p_id);
      if (!f || f.c.sellos <= 0) return { ok: false, error: 'vacia' };
      return cambiar(h, filas, a.p_id, c => { c.sellos--; }, 'quitar');
    });
  },

  // Entrega el premio: la tarjeta vuelve a 0 y se cuenta un premio canjeado.
  personal_canjear(a) {
    if (!claveOk(a.p_clave)) return { ok: false, error: 'clave' };
    return conCandado(() => {
      const { h, filas } = leer();
      const f = filas.find(f => f.c.id === a.p_id);
      if (!f || f.c.sellos < META) return { ok: false, error: 'incompleta' };
      return cambiar(h, filas, a.p_id, c => { c.sellos = 0; c.premios++; }, 'canje');
    });
  },

  personal_historial(a) {
    if (!claveOk(a.p_clave)) return { ok: false, error: 'clave' };
    const h = hojaMov(), n = h.getLastRow();
    const movs = [];
    if (n > 1) {
      const v = h.getRange(2, 1, n - 1, 5).getValues();
      for (let i = v.length - 1; i >= 0 && movs.length < 100; i--) {
        if (v[i][1] === a.p_id) movs.push({ tipo: tipoInterno(v[i][3]), sellos: Number(v[i][4]) || 0, ts: iso(v[i][0]) });
      }
    }
    return { ok: true, movimientos: movs };
  },

  personal_borrar(a) {
    if (!claveOk(a.p_clave)) return { ok: false, error: 'clave' };
    return conCandado(() => {
      const { h, filas } = leer();
      const f = filas.find(f => f.c.id === a.p_id);
      if (f) h.deleteRow(f.fila);
      return { ok: true };
    });
  },

  // Cambia el link del cliente (si lo perdió o lo compartió por error). El anterior deja de servir.
  personal_nuevo_link(a) {
    if (!claveOk(a.p_clave)) return { ok: false, error: 'clave' };
    return conCandado(() => {
      const { h, filas } = leer();
      return cambiar(h, filas, a.p_id, c => { c.token = nuevoToken(); });
    });
  },

  personal_cambiar_clave(a) {
    if (!claveOk(a.p_clave)) return { ok: false, error: 'clave' };
    if (!a.p_nueva || String(a.p_nueva).length < 8) return { ok: false, error: 'corta' };
    guardarClave(String(a.p_nueva));
    return { ok: true };
  },

  // Lo que ve el cliente con su link: solo su nombre de pila y sus sellos.
  cliente_tarjeta(a) {
    const t = String(a.p_token || '');
    if (t.length < 20) return { ok: false };
    const f = leer().filas.find(f => f.c.token === t);
    if (!f) return { ok: false };
    const c = f.c;
    return { ok: true, nombre: c.nombre.split(' ')[0], sellos: c.sellos, premios: c.premios, meta: META, ultimo_sello: c.ultimo_sello };
  }
};

// ───────────── Clave ─────────────

function hashClave(k, sal) {
  let d = sal + '|' + k;
  for (let i = 0; i < 100; i++) {
    d = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, d + sal, Utilities.Charset.UTF_8));
  }
  return d;
}
function guardarClave(k) {
  const sal = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperties({ clave_sal: sal, clave_hash: hashClave(k, sal) });
}
function claveOk(k) {
  const p = PropertiesService.getScriptProperties(), h = p.getProperty('clave_hash'), sal = p.getProperty('clave_sal');
  const cache = CacheService.getScriptCache();
  const fallos = Number(cache.get('fallos') || 0);
  if (fallos >= 20) Utilities.sleep(2000);
  if (h && sal && typeof k === 'string' && k && hashClave(k, sal) === h) return true;
  cache.put('fallos', String(fallos + 1), 600);
  return false;
}

// ───────────── Hojas ─────────────

function hojaClientes() {
  const ss = libro();
  let h = ss.getSheetByName(H_CLIENTES);
  if (!h) {
    h = ss.insertSheet(H_CLIENTES, 0);
    h.getRange(1, 1, 1, COLS.length).setValues([TITULOS]).setFontWeight('bold').setBackground('#D6145F').setFontColor('#FFFFFF');
    h.setFrozenRows(1);
    h.getRange('D:D').setNumberFormat('@');
    h.getRange('H:J').setNumberFormat('dd/mm/yyyy h:mm');
    h.hideColumns(1, 2);
    h.setColumnWidth(3, 200);
  }
  return h;
}
function hojaMov() {
  const ss = libro();
  let h = ss.getSheetByName(H_MOV);
  if (!h) {
    h = ss.insertSheet(H_MOV);
    h.getRange(1, 1, 1, 5).setValues([['Fecha', 'ID cliente', 'Cliente', 'Movimiento', 'Sellos después']])
      .setFontWeight('bold').setBackground('#0E1F4D').setFontColor('#FFFFFF');
    h.setFrozenRows(1);
    h.getRange('A:A').setNumberFormat('dd/mm/yyyy h:mm');
    h.hideColumns(2);
    h.setColumnWidth(3, 200);
  }
  return h;
}
function leer() {
  const h = hojaClientes(), n = h.getLastRow();
  if (n < 2) return { h, filas: [] };
  const v = h.getRange(2, 1, n - 1, COLS.length).getValues();
  const filas = [];
  v.forEach((r, i) => { if (r[0]) filas.push({ fila: i + 2, c: aObjeto(r) }); });
  return { h, filas };
}
function aObjeto(r) {
  const c = {};
  COLS.forEach((k, i) => { c[k] = r[i]; });
  c.id = String(c.id); c.token = String(c.token); c.nombre = String(c.nombre);
  c.telefono = c.telefono === '' || c.telefono === null ? null : String(c.telefono);
  c.nota = String(c.nota || '');
  c.sellos = Math.max(0, Math.min(META, Number(c.sellos) || 0));
  c.premios = Number(c.premios) || 0;
  FECHAS.forEach(k => { c[k] = iso(c[k]); });
  return c;
}
function escribir(h, fila, c) {
  h.getRange(fila, 1, 1, COLS.length).setValues([COLS.map(k => {
    if (FECHAS.indexOf(k) >= 0) return c[k] ? new Date(c[k]) : '';
    if (k === 'nombre' || k === 'nota') return textoSeguro(c[k]);
    return c[k] === null || c[k] === undefined ? '' : c[k];
  })]);
}
// Aplica un cambio a un cliente, lo guarda y (opcional) anota el movimiento.
function cambiar(h, filas, id, fn, tipo) {
  const f = filas.find(f => f.c.id === id);
  if (!f) return { ok: false, error: 'no_existe' };
  fn(f.c);
  f.c.actualizado = new Date().toISOString();
  escribir(h, f.fila, f.c);
  if (tipo) movimiento(f.c, tipo);
  return { ok: true, cliente: f.c };
}
function movimiento(c, tipo) {
  hojaMov().appendRow([new Date(), c.id, textoSeguro(c.nombre), TIPOS[tipo], c.sellos]);
}
function resumenHoy() {
  const h = hojaMov(), n = h.getLastRow(), r = { sellos: 0, canjes: 0, altas: 0 };
  if (n < 2) return r;
  const hoy = Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd');
  const desde = Math.max(2, n - 3000);
  const v = h.getRange(desde, 1, n - desde + 1, 4).getValues();
  for (let i = v.length - 1; i >= 0; i--) {
    const d = v[i][0];
    if (!(d instanceof Date)) continue;
    if (Utilities.formatDate(d, ZONA, 'yyyy-MM-dd') !== hoy) break;
    const t = tipoInterno(v[i][3]);
    if (t === 'sello') r.sellos++; else if (t === 'quitar') r.sellos--; else if (t === 'canje') r.canjes++; else if (t === 'alta') r.altas++;
  }
  return r;
}

// ───────────── Utilidades ─────────────

function conCandado(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'ocupado' };
  try { return fn(); } finally { lock.releaseLock(); }
}
function nuevoToken() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 40); }
function soloDigitos(s) { const d = String(s || '').replace(/\D/g, ''); return d || null; }
function limpiarNombre(s) { return String(s || '').trim().slice(0, 80); }
function limpiarNota(s) { return String(s || '').trim().slice(0, 300); }
// Evita que un texto que empieza con = + - @ se tome como fórmula en la hoja.
function textoSeguro(s) { s = String(s || ''); return /^[=+\-@]/.test(s) ? "'" + s : s; }
function iso(v) { return v instanceof Date ? v.toISOString() : (v ? String(v) : null); }
function tipoInterno(t) { for (const k in TIPOS) if (TIPOS[k] === t) return k; return String(t); }
