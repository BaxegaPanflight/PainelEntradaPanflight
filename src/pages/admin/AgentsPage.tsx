import { useCallback, useEffect, useState } from "react"
import { PlusIcon } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { AGENT_REFRESH_MS, OFFLINE_AFTER_MS } from "@/lib/agents"
import { formatDateTime } from "@/lib/format"
import { supabase } from "@/lib/supabase"
import { NewAgentDialog } from "@/pages/admin/NewAgentDialog"

interface Agent {
  id: string
  name: string
  hostname: string | null
  agent_version: string | null
  is_active: boolean
  last_heartbeat_at: string | null
}

/** Queda registrada pela rotina cron_mark_stale_agents. */
interface OfflineAlert {
  id: string
  created_at: string
  payload: { name: string; last_heartbeat_at: string }
}

const RECENT_ALERTS = 10
const FUNCTIONS_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1`

const relativeFormat = new Intl.RelativeTimeFormat("pt-BR", { numeric: "auto" })

function relativeTime(iso: string, now: number): string {
  const minutes = Math.round((new Date(iso).getTime() - now) / 60_000)
  if (minutes > -1) return "agora"
  if (minutes > -60) return relativeFormat.format(minutes, "minute")
  if (minutes > -60 * 24) return relativeFormat.format(Math.round(minutes / 60), "hour")
  return relativeFormat.format(Math.round(minutes / 60 / 24), "day")
}

export default function AgentsPage() {
  const [agents, setAgents] = useState<Agent[] | null>(null)
  const [alerts, setAlerts] = useState<OfflineAlert[]>([])
  const [now, setNow] = useState(() => Date.now())
  const [loadError, setLoadError] = useState(false)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)

  const load = useCallback(async () => {
    // Colunas explícitas: o hash da chave não precisa chegar ao navegador.
    const [{ data, error }, history] = await Promise.all([
      supabase.from("local_agents").select("id, name, hostname, agent_version, is_active, last_heartbeat_at").order("name"),
      supabase
        .from("audit_logs")
        .select("id, created_at, payload")
        .eq("entity", "local_agents")
        .eq("action", "agent_offline_alert")
        .order("created_at", { ascending: false })
        .limit(RECENT_ALERTS),
    ])
    setLoadError(!!error || !!history.error)
    setNow(Date.now())
    if (!error) setAgents(data as Agent[])
    if (!history.error) setAlerts(history.data as OfflineAlert[])
  }, [])

  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), AGENT_REFRESH_MS)
    return () => clearInterval(timer)
  }, [load])

  async function toggle(agent: Agent, isActive: boolean) {
    const apply = (value: boolean) =>
      setAgents((list) => list?.map((a) => (a.id === agent.id ? { ...a, is_active: value } : a)) ?? null)
    apply(isActive)
    setSavingId(agent.id)
    const { data, error } = await supabase.from("local_agents").update({ is_active: isActive }).eq("id", agent.id).select("id")
    setSavingId(null)
    if (error || data.length === 0) {
      apply(!isActive)
      toast.error("Não foi possível alterar o agente. Tente novamente")
      return
    }
    toast.success(isActive ? "Agente ativado" : "Agente desativado. A chave dele deixou de funcionar")
  }

  const isOnline = (a: Agent) => !!a.last_heartbeat_at && now - new Date(a.last_heartbeat_at).getTime() < OFFLINE_AFTER_MS
  const stopped = (agents ?? []).filter((a) => a.is_active && a.last_heartbeat_at && !isOnline(a))

  return (
    <div className="mx-auto grid max-w-6xl grid-cols-1 gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Agentes</h1>
          <p className="text-sm text-muted-foreground">Programas na rede da empresa que leem a pasta dos XMLs.</p>
        </div>
        <Button onClick={() => setDialogOpen(true)}>
          <PlusIcon />
          Novo agente
        </Button>
      </div>

      {stopped.length > 0 && (
        <Alert variant="destructive">
          <AlertDescription>
            {stopped.map((a) => (
              <p key={a.id}>
                <strong>{a.name}</strong> está sem sinal desde {formatDateTime(a.last_heartbeat_at!)}.
              </p>
            ))}
            <p>Um agente parado não importa notas novas. Confira se o computador está ligado e conectado.</p>
          </AlertDescription>
        </Alert>
      )}

      {loadError && (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            Não foi possível carregar os agentes.
            <Button size="sm" variant="outline" onClick={() => void load()}>
              Tentar novamente
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {!agents && !loadError && (
        <div className="grid gap-2" aria-label="Carregando agentes">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      )}

      {agents?.length === 0 && (
        <p className="rounded-xl border bg-background p-8 text-center text-sm text-muted-foreground">
          Nenhum agente cadastrado. Cadastre o agente local para começar a importar os XMLs da pasta compartilhada.
        </p>
      )}

      {agents && agents.length > 0 && (
        <div className="rounded-xl border bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Nome</TableHead>
                <TableHead>Versão</TableHead>
                <TableHead>Último sinal</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead className="pr-4">Ativo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {agents.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="pl-4">
                    <div className="font-medium">{a.name}</div>
                    <div className="text-xs text-muted-foreground">{a.hostname ?? "Ainda não instalado"}</div>
                  </TableCell>
                  <TableCell>{a.agent_version ?? "—"}</TableCell>
                  <TableCell>{a.last_heartbeat_at ? relativeTime(a.last_heartbeat_at, now) : "Nunca"}</TableCell>
                  <TableCell>
                    {!a.is_active ? (
                      <Badge variant="secondary">Desativado</Badge>
                    ) : isOnline(a) ? (
                      <Badge className="bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300">Online</Badge>
                    ) : a.last_heartbeat_at ? (
                      <Badge variant="destructive">Offline</Badge>
                    ) : (
                      <Badge variant="outline">Aguardando instalação</Badge>
                    )}
                  </TableCell>
                  <TableCell className="pr-4">
                    <Switch
                      aria-label={`Ativar ${a.name}`}
                      checked={a.is_active}
                      disabled={savingId === a.id}
                      onCheckedChange={(checked) => void toggle(a, checked)}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {alerts.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Últimas quedas</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 text-sm">
              {alerts.map((alert) => (
                <li key={alert.id} className="flex flex-wrap justify-between gap-x-4">
                  <span className="font-medium">{alert.payload.name}</span>
                  <span className="text-muted-foreground">Parou de dar sinal em {formatDateTime(alert.payload.last_heartbeat_at)}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Como configurar o agente</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm text-muted-foreground">
          <p>Siga o guia agente/LEIA-ME.md, que acompanha o projeto. O instalador pede o endereço abaixo e a chave gerada em “Novo agente”.</p>
          <code className="overflow-x-auto rounded-md bg-muted px-2.5 py-2 text-xs text-foreground">{FUNCTIONS_URL}</code>
          <p>A pasta e o intervalo de leitura vêm da tela Configurações.</p>
        </CardContent>
      </Card>

      <NewAgentDialog open={dialogOpen} onOpenChange={setDialogOpen} onCreated={() => void load()} />
    </div>
  )
}
