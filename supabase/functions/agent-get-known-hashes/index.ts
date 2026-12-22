// agent-get-known-hashes — hashes já processados, para o agente não reenviar (docs/FUNCTIONS.md).
import { serveAgent } from "../_shared/agent.ts"
import { errorResponse, json } from "../_shared/http.ts"

const MAX_HASHES = 5000
const HASH_RE = /^[0-9a-f]{64}$/

serveAgent(async ({ db, body, url }) => {
  if (body.hashes !== undefined) {
    const hashes = body.hashes
    if (!Array.isArray(hashes) || hashes.length > MAX_HASHES || !hashes.every((h) => typeof h === "string" && HASH_RE.test(h))) {
      return errorResponse(400, "invalid_hashes", `Envie até ${MAX_HASHES} hashes SHA-256 em hexadecimal minúsculo`)
    }
    const { data, error } = await db.rpc("known_file_hashes", { p_hashes: hashes })
    if (error) throw error
    return json({ known: data, next_cursor: null })
  }

  const cursor = url.searchParams.get("cursor") ?? ""
  if (cursor && !HASH_RE.test(cursor)) return errorResponse(400, "invalid_cursor")
  const { data, error } = await db.rpc("known_file_hashes_page", { p_cursor: cursor, p_limit: MAX_HASHES })
  if (error) throw error
  const known = data as string[]
  return json({ known, next_cursor: known.length === MAX_HASHES ? known[known.length - 1] : null })
})
