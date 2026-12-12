// =====================================================================
//  Configuración de conexión a Supabase
//  1. En Supabase: Project Settings > API (o "API Keys").
//  2. Copia la "Project URL" y la llave pública ("publishable" o "anon").
//  3. Pégalas abajo, guarda y sube este archivo a GitHub.
//
//  Estas dos llaves SON PÚBLICAS por diseño: la seguridad la dan las
//  reglas RLS de supabase/esquema.sql. NUNCA pongas aquí la llave
//  "service_role" o "secret".
//
//  Si las dejas vacías, la app abre en MODO DEMO (datos de ejemplo
//  guardados solo en tu navegador).
// =====================================================================
export const CONFIG = {
  SUPABASE_URL: 'https://lsxewwbzmleekagzmoho.supabase.co',        // ej. 'https://abcdefghijklmnop.supabase.co'
  SUPABASE_ANON_KEY: 'sb_publishable_dnKtFd5-7aBHAuDT-K5mjQ_Aqk-JQ1U',   // ej. 'sb_publishable_...' o 'eyJhbGciOi...'
};
