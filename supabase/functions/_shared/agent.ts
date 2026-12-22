import { serviceClient } from "./auth.ts"
import { corsHeaders, errorResponse } from "./http.ts"

export interface AgentContext {
  agentId: string
  db: ReturnType<typeof serviceClient>
  body: Record<string, unknown>
  url: URL
}

export async function sha256Hex(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")
}

/** Inteiro entre 0 e 1.000.000, ou null se inválido. */
export function parseCount(value: unknown): number | null {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 1_000_000 ? (value as number) : null
}

/**
 * Passo comum das functions agent-*: só aceita POST, valida o x-agent-key contra
 * local_agents.api_key_hash (agente ativo) e lê o JSON do corpo (vazio = {}).
 */
export function serveAgent(handler: (ctx: AgentContext) => Promise<Response>): void {
  Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })
    if (req.method !== "POST") return errorResponse(405, "method_not_allowed")
    try {
      const key = req.headers.get("x-agent-key")
      if (!key) return errorResponse(401, "invalid_agent")

      const db = serviceClient()
      const { data: agent, error } = await db
        .from("local_agents")
        .select("id")
        .eq("api_key_hash", await sha256Hex(new TextEncoder().encode(key)))
        .eq("is_active", true)
        .maybeSingle()
      if (error) throw error
      if (!agent) return errorResponse(401, "invalid_agent")

      let body: unknown = {}
      const text = await req.text()
      if (text) {
        try {
          body = JSON.parse(text)
        } catch {
          return errorResponse(400, "invalid_json")
        }
      }
      if (typeof body !== "object" || body === null || Array.isArray(body)) return errorResponse(400, "invalid_json")

      return await handler({ agentId: agent.id, db, body: body as Record<string, unknown>, url: new URL(req.url) })
    } catch (error) {
      console.error("agent function failed", error)
      return errorResponse(500, "internal_error")
    }
  })
}
