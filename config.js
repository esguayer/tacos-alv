// Configuración de la app de sellos de Tacos ALV.
// SUPABASE_URL y SUPABASE_KEY son públicos a propósito (la "publishable key"):
// los datos están protegidos por las funciones del archivo supabase/schema.sql,
// que piden la clave del personal o el link secreto de cada cliente.
window.CONFIG = {
  SUPABASE_URL: '',          // p. ej. 'https://xxxxxxxxxxxx.supabase.co'
  SUPABASE_KEY: '',          // p. ej. 'sb_publishable_...'
  META: 8,                   // sellos para el premio (debe coincidir con private.meta() en la base)
  PREMIO: 'Comida gratis',   // lo que gana el cliente al completar la tarjeta
  NEGOCIO: 'Tacos ALV',
  LEMA: 'Tu antojo también tiene recompensa.',
  PIE: ['Comida mexicana', '100% vegana', 'Playa del Carmen'],
  ZONA: 'America/Cancun'
};
