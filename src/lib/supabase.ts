import { createClient } from "@supabase/supabase-js"

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

if (!url || !key) {
  throw new Error("Defina VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY no .env.local")
}

/**
 * Hash da URL no carregamento, capturado antes de o supabase-js consumi-lo.
 * Usado pela página /aceitar-convite para detectar link expirado/inválido
 * (ex.: #error=access_denied&error_code=otp_expired).
 */
export const initialUrlHash = typeof window !== "undefined" ? window.location.hash : ""

export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})
