// Configuración de la app de sellos de Tacos ALV.
// API_URL es la dirección de la "Aplicación web" de Google Apps Script (termina en /exec).
// Es pública a propósito: los datos están protegidos por google/Codigo.gs, que pide la clave
// del personal o el link secreto de cada cliente.
window.CONFIG = {
  API_URL: '',               // p. ej. 'https://script.google.com/macros/s/AKfy.../exec'
  META: 8,                   // sellos para el premio (debe coincidir con META en google/Codigo.gs)
  PREMIO: 'Comida gratis',   // lo que gana el cliente al completar la tarjeta
  NEGOCIO: 'Tacos ALV',
  LEMA: 'Tu antojo también tiene recompensa.',
  PIE: ['Comida mexicana', '100% vegana', 'Playa del Carmen'],
  ZONA: 'America/Cancun'
};
