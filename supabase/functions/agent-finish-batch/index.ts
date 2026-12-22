// agent-finish-batch — fecha o ciclo e consolida os contadores (docs/FUNCTIONS.md).
import { parseCount, serveAgent } from "../_shared/agent.ts"
import { errorResponse, json } from "../_shared/http.ts"

const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

serveAgent(async ({ agentId, db, body }) => {
  const batchId = body.batch_id
  if (typeof batchId !== "string" || !UUID_RE.test(batchId)) return errorResponse(400, "invalid_batch_id")
  const filesFound = body.files_found === undefined ? undefined : parseCount(body.files_found)
  if (filesFound === null) return errorResponse(400, "invalid_files_found")

  const { data, error } = await db
    .rpc("finish_import_batch", { p_batch_id: batchId, p_agent_id: agentId, p_files_found: filesFound ?? null })
    .maybeSingle()
  if (error) throw error
  // Sem linha: o lote não existe ou é de outro agente.
  if (!data) return errorResponse(403, "batch_not_allowed")
  return json(data)
})
