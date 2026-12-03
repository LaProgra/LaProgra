// Shim mínimo de @supabase/supabase-js para el typecheck de las Edge Functions.
// Solo lo que usa swiftair-sync; el paquete real no se instala aquí.
export function createClient(url: string, key: string, options?: unknown): any;
