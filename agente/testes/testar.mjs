// Teste do agente com um painel simulado e pastas fictícias. Rodar no Windows: node agente/testes/testar.mjs
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"

const KEY = "nfa_chave-ficticia-de-teste-0123456789"
const root = fs.mkdtempSync(path.join(os.tmpdir(), "nfe-agente-"))
const exe = path.join(root, "nfe-local-agent.exe")
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const sha = (b) => createHash("sha256").update(b).digest("hex")

/** Painel simulado: guarda o que recebeu e falha quando `fail` mandar. */
async function panel(folder) {
  const p = { folder, interval: 30, heartbeats: 0, batches: [], ingests: [], known: new Set(), active: 0, peak: 0, scans: [], request: false, fail: () => null }
  p.server = http.createServer((req, res) => {
    let data = ""
    req.on("data", (c) => (data += c)).on("end", async () => {
      const send = (status, body) => res.writeHead(status, { "content-type": "application/json" }).end(typeof body === "string" ? body : JSON.stringify(body))
      const name = req.url.split("/").pop()
      const body = JSON.parse(data || "{}")
      if (req.headers["x-agent-key"] !== KEY) return send(401, { error: "invalid_agent" })
      const failure = p.fail(name, body)
      if (failure) return send(...failure)
      if (name === "agent-heartbeat") {
        p.heartbeats++
        p.hello = body
        return send(200, { watched_folder_path: p.folder, agent_poll_interval_seconds: p.interval })
      }
      if (name === "agent-wait-scan") {
        assert.ok(body.wait_seconds >= 0 && body.wait_seconds <= 60)
        if ("scan_ok" in body) p.scans.push(body.scan_ok)
        const end = Date.now() + body.wait_seconds * 1000
        while (Date.now() < end && !p.request && !res.destroyed) await sleep(50)
        const requested = p.request && body.wait_seconds > 0
        if (requested) p.request = false
        return send(200, { scan_requested: requested })
      }
      if (name === "agent-get-known-hashes") return send(200, { known: body.hashes.filter((h) => p.known.has(h)), next_cursor: null })
      if (name === "agent-start-batch") {
        p.batches.push({ id: `lote-${p.batches.length + 1}`, found: body.files_found, finished: false })
        return send(200, { batch_id: p.batches.at(-1).id })
      }
      if (name === "agent-finish-batch") {
        p.batches.find((b) => b.id === body.batch_id).finished = true
        return send(200, {})
      }
      p.peak = Math.max(p.peak, ++p.active)
      await sleep(5)
      p.active--
      const content = Buffer.from(body.content_base64, "base64")
      assert.equal(sha(content), body.file_hash)
      const text = content.toString()
      const status = text.includes("CORROMPIDO") ? "error" : text.includes("OUTRO") ? "rejected" : "imported"
      p.ingests.push({ name: body.file_name, status, batch: body.batch_id })
      if (status !== "error") p.known.add(body.file_hash)
      send(200, { status, reason: status === "imported" ? null : "motivo de teste" })
    })
  })
  await new Promise((r) => p.server.listen(0, "127.0.0.1", r))
  p.url = `http://127.0.0.1:${p.server.address().port}/functions/v1`
  p.sent = () => p.ingests.map((i) => i.name).sort()
  return p
}

function run(args, input) {
  return new Promise((resolve) => {
    const child = spawn(exe, args)
    let out = ""
    child.stdout.on("data", (d) => (out += d))
    child.stderr.on("data", (d) => (out += d))
    child.on("close", (code) => resolve({ code, out }))
    child.stdin.end(input ?? "")
  })
}

/** Pasta de XMLs, pasta de dados configurada e painel, isolados por cenário. */
async function setup(name, { configure = true } = {}) {
  const xml = path.join(root, name, "xml")
  const data = path.join(root, name, "dados")
  fs.mkdirSync(xml, { recursive: true })
  const p = await panel(xml)
  const t = {
    p, xml, data,
    put(file, content, ageSeconds = 3600) {
      const full = path.join(xml, file)
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, content)
      const time = Date.now() / 1000 - ageSeconds
      fs.utimesSync(full, time, time)
    },
    once: () => run(["--uma-vez", "--dados", data]),
    log: () => fs.readdirSync(path.join(data, "logs")).map((f) => fs.readFileSync(path.join(data, "logs", f), "utf8")).join(""),
  }
  if (configure) assert.equal((await run(["--configurar", p.url, "--dados", data], KEY + "\r\n")).code, 0)
  return t
}

const tests = {
  async "configuração e proteção da chave"() {
    const t = await setup("config", { configure: false })
    const semConfig = await t.once()
    assert.equal(semConfig.code, 1)
    assert.match(semConfig.out, /não configurado/)
    assert.equal((await run(["--configurar", "http://painel.exemplo", "--dados", t.data], KEY)).code, 1)
    assert.equal((await run(["--configurar", t.p.url, "--dados", t.data], "curta")).code, 1)
    assert.equal(fs.existsSync(path.join(t.data, "chave.bin")), false)
    assert.equal((await run(["--configurar", t.p.url, "--dados", t.data], KEY)).code, 0)
    assert.equal((await t.once()).code, 0)
    assert.equal(t.p.hello.hostname.toUpperCase(), os.hostname().toUpperCase())
    for (const f of fs.readdirSync(t.data, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()))
      assert.equal(fs.readFileSync(path.join(f.parentPath, f.name)).includes(KEY), false, `chave aberta em ${f.name}`)
    assert.equal((await run(["--opcao-errada"])).code, 2)
    assert.equal((await run([])).code, 2)
  },

  async "carga inicial, subpastas, cópias e tipos de arquivo"() {
    const t = await setup("carga")
    for (let i = 0; i < 620; i++) t.put(`2026/${i % 12}/nota ${i} ção.xml`, `<n>${i}</n>`, 10000 - i)
    t.put("MAIUSCULA.XML", "<n>maiúscula</n>")
    t.put("copia 1.xml", "<n>igual</n>")
    t.put("sub/copia 2.xml", "<n>igual</n>")
    t.put("outro.xml", "<n>OUTRO</n>")
    t.put("leia.txt", "x")
    t.put("nota.xmlx", "x")
    t.put("grande.xml", Buffer.alloc(5 * 1024 * 1024 + 1, 32))
    t.put("vazio.xml", "")
    const before = fs.readdirSync(t.xml, { recursive: true }).sort().map((f) => [f, fs.statSync(path.join(t.xml, f)).mtimeMs])
    const r = await t.once()
    assert.equal(r.code, 0, r.out)
    assert.equal(t.p.ingests.length, 624)
    assert.equal(t.p.sent().filter((n) => n.startsWith("copia")).length, 1)
    assert.ok(t.p.sent().includes("nota 7 ção.xml"))
    assert.deepEqual(t.p.batches.map((b) => b.finished), [true, true])
    assert.equal(t.p.batches[0].found + t.p.batches[1].found, 624)
    assert.ok(t.p.peak > 1 && t.p.peak <= 5, `envios simultâneos: ${t.p.peak}`)
    assert.match(t.log(), /maior que 5 MB/)
    assert.match(t.log(), /Rejeitado: .*outro\.xml/)
    assert.deepEqual(fs.readdirSync(t.xml, { recursive: true }).sort().map((f) => [f, fs.statSync(path.join(t.xml, f)).mtimeMs]), before, "a pasta foi alterada")
    // Sem novidade: não envia nem abre lote, com ou sem o índice local.
    await t.once()
    fs.rmSync(path.join(t.data, "arquivos.tsv"))
    await t.once()
    assert.equal(t.p.ingests.length, 624)
    assert.equal(t.p.batches.length, 2)
  },

  async "arquivo com erro, sendo gravado ou em uso"() {
    const t = await setup("erros")
    t.put("ruim.xml", "CORROMPIDO")
    t.put("em-uso.xml", "<n>em uso</n>")
    const file = path.join(t.xml, "em-uso.xml").replace(/'/g, "''")
    const lock = spawn("powershell", ["-NoProfile", "-Command", `$f=[IO.File]::Open('${file}','Open','ReadWrite','Read'); 'ok'; [Console]::In.ReadLine() | Out-Null; $f.Close()`])
    const unlocked = new Promise((r) => lock.on("close", r))
    try {
      await new Promise((r) => lock.stdout.once("data", r))
      // Gravado logo antes da leitura, para ainda ser recente.
      t.put("recente.xml", "<n>recente</n>", 0)
      await t.once()
      assert.deepEqual(t.p.sent(), ["ruim.xml"])
      assert.match(t.log(), /em uso/)
    } finally {
      lock.stdin.end("\n")
      await unlocked
    }
    t.put("recente.xml", "<n>recente</n>")
    await t.once()
    // O arquivo com erro não é reenviado enquanto não mudar.
    assert.deepEqual(t.p.sent(), ["em-uso.xml", "recente.xml", "ruim.xml"])
    t.put("ruim.xml", "<n>corrigido</n>", 60)
    await t.once()
    assert.equal(t.p.ingests.at(-1).name, "ruim.xml")
    assert.equal(t.p.ingests.at(-1).status, "imported")
    // Arquivo apagado da pasta sai do índice.
    fs.rmSync(path.join(t.xml, "ruim.xml"))
    await t.once()
    assert.equal(fs.readFileSync(path.join(t.data, "arquivos.tsv"), "utf8").includes("ruim.xml"), false)
  },

  async "falha passageira, painel fora e recuperação"() {
    const t = await setup("falhas")
    for (let i = 0; i < 40; i++) t.put(`n${i}.xml`, `<n>${i}</n>`)
    let count = 0
    t.p.fail = (name) => (name === "agent-ingest-xml" && ++count <= 2 ? [500, { error: "internal_error" }] : null)
    assert.equal((await t.once()).code, 0)
    assert.equal(t.p.ingests.length, 40)

    for (let i = 40; i < 80; i++) t.put(`n${i}.xml`, `<n>${i}</n>`)
    let attempts = 0
    t.p.fail = (name) => (name === "agent-ingest-xml" ? (attempts++, [503, "<html>fora</html>"]) : null)
    const down = await t.once()
    assert.equal(down.code, 1)
    assert.match(down.out, /erro 503/)
    assert.ok(attempts <= 40, `insistiu demais: ${attempts}`)
    assert.equal(t.p.batches.at(-1).finished, true)
    t.p.fail = () => null
    assert.equal((await t.once()).code, 0)
    assert.equal(new Set(t.p.sent()).size, 80)
    assert.equal(t.p.ingests.length, 80)
  },

  async "chave recusada, painel sem cadastro, bloqueio de proxy e pasta inacessível"() {
    const t = await setup("recusas")
    t.put("a.xml", "<n>a</n>")
    for (const [answer, message] of [
      [[401, { error: "invalid_agent" }], /Chave recusada/],
      [[503, { error: "settings_missing" }], /Faltam os dados da empresa/],
      [[302, ""], /erro 302/],
      [[200, "<html>bloqueado</html>"], /proxy ou firewall/],
    ]) {
      t.p.fail = () => answer
      const r = await t.once()
      assert.equal(r.code, 1)
      assert.match(r.out, message)
    }
    t.p.fail = () => null
    t.p.folder = path.join(root, "nao-existe")
    assert.match((await t.once()).out, /Não foi possível ler a pasta/)
    assert.equal(t.p.batches.length, 0)
    t.p.server.close()
    t.p.server.closeAllConnections()
    const off = await t.once()
    assert.equal(off.code, 1)
    assert.match(off.out, /Sem conexão com o painel/)
  },

  async "funcionamento contínuo"() {
    const t = await setup("continuo")
    t.put("primeira.xml", "<n>1</n>")
    const child = spawn(exe, ["--console", "--dados", t.data])
    const closed = new Promise((r) => child.on("close", r))
    try {
      for (let i = 0; i < 50 && t.p.ingests.length < 1; i++) await sleep(100)
      assert.deepEqual(t.p.sent(), ["primeira.xml"])
      assert.match((await t.once()).out, /já está em execução/)
      t.put("segunda.xml", "<n>2</n>")
      for (let i = 0; i < 380 && t.p.ingests.length < 2; i++) await sleep(100)
      assert.deepEqual(t.p.sent(), ["primeira.xml", "segunda.xml"])
      assert.equal(t.p.heartbeats, 2)
      assert.equal(t.p.batches.length, 2)
    } finally {
      child.kill()
      await closed
    }
  },
}

tests["Atualizar agora"] = async () => {
  const t = await setup("agora")
  t.p.interval = 3600
  const child = spawn(exe, ["--console", "--dados", t.data])
  const closed = new Promise((r) => child.on("close", r))
  const until = async (ok) => {
    for (let i = 0; i < 100 && !ok(); i++) await sleep(50)
    assert.ok(ok(), "demorou mais de 5 segundos: " + ok)
  }
  try {
    await until(() => t.p.scans.length === 1)
    t.put("nova.xml", "<n>nova</n>")
    await sleep(1000)
    assert.equal(t.p.ingests.length, 0)
    t.p.request = true
    await until(() => t.p.ingests.length === 1 && t.p.scans.length === 2)
    // Pasta inacessível: avisa o painel que a leitura falhou.
    t.p.folder = path.join(root, "nao-existe-agora")
    t.p.request = true
    await until(() => t.p.scans.length === 3)
    assert.deepEqual(t.p.scans, [true, true, false])
    assert.match(t.log(), /Leitura pedida pelo painel/)
  } finally {
    child.kill()
    await closed
  }
}

let failed = 0
try {
  execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(import.meta.dirname, "..", "compilar.ps1"), "-Saida", exe], { stdio: "inherit" })
  // Os cenários não dependem um do outro.
  await Promise.all(Object.entries(tests).map(async ([name, fn]) => {
    const start = Date.now()
    try {
      await fn()
      console.log(`ok      ${name} (${Date.now() - start} ms)`)
    } catch (error) {
      failed++
      console.log(`FALHOU  ${name}\n${error.stack}`)
    }
  }))
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
process.exit(failed ? 1 : 0)
