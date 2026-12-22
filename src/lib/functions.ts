import { FunctionsHttpError } from "@supabase/supabase-js"

/** Mensagem em português devolvida pela Edge Function, ou o texto padrão. */
export async function functionErrorMessage(error: unknown, fallback: string): Promise<string> {
  if (!(error instanceof FunctionsHttpError)) return fallback
  try {
    const body = (await error.context.json()) as { message?: string }
    return body.message ?? fallback
  } catch {
    return fallback
  }
}
