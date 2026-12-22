// agent-start-batch — abre um ciclo de varredura (docs/FUNCTIONS.md).
import { parseCount, serveAgent } from "../_shared/agent.ts"
import { errorResponse, json } from "../_shared/http.ts"

serveAgent(async ({ agentId, db, body }) => {
  const filesFound = parseCount(body.files_found)
  if (filesFound === null) return errorResponse(400, "invalid_files_found")

  const { data, error } = await db.rpc("start_import_batch", { p_agent_id: agentId, p_files_found: filesFound }).single()
  if (error) throw error
  return json(data)
})
