import { useState, type FormEvent } from "react"
import { CheckIcon, CopyIcon, Loader2Icon } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { functionErrorMessage } from "@/lib/functions"
import { supabase } from "@/lib/supabase"

export function NewAgentDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: () => void
}) {
  const [name, setName] = useState("")
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [apiKey, setApiKey] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  function close() {
    setName("")
    setError(null)
    setApiKey(null)
    setCopied(false)
    onOpenChange(false)
  }

  async function create(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setCreating(true)
    const { data, error: err } = await supabase.functions.invoke<{ api_key: string }>("admin-create-agent", {
      body: { name: name.trim() },
    })
    const message = err || !data ? await functionErrorMessage(err, "Não foi possível cadastrar o agente. Tente novamente") : null
    setCreating(false)
    if (message || !data) {
      setError(message)
      return
    }
    setApiKey(data.api_key)
    onCreated()
  }

  async function copy() {
    if (!apiKey) return
    try {
      await navigator.clipboard.writeText(apiKey)
      setCopied(true)
    } catch {
      toast.error("Não foi possível copiar. Selecione a chave e copie manualmente")
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next, details) => {
        if (next) return onOpenChange(true)
        if (creating) return
        // A chave só aparece uma vez: um clique fora ou Esc não pode descartá-la.
        if (apiKey && (details.reason === "outside-press" || details.reason === "escape-key")) return
        close()
      }}
    >
      {apiKey ? (
        <DialogContent title="Chave do agente" description="Use esta chave ao instalar o agente no computador da rede.">
          <Alert>
            <AlertDescription>Guarde agora, ela não será exibida novamente.</AlertDescription>
          </Alert>
          <div className="flex gap-2">
            <Input aria-label="Chave do agente" className="font-mono" readOnly value={apiKey} onFocus={(e) => e.target.select()} />
            <Button type="button" variant="outline" onClick={() => void copy()}>
              {copied ? <CheckIcon /> : <CopyIcon />}
              {copied ? "Copiada" : "Copiar"}
            </Button>
          </div>
          <Button className="justify-self-end" onClick={close}>
            Já guardei a chave
          </Button>
        </DialogContent>
      ) : (
        <DialogContent title="Novo agente" description="Cadastre o computador que vai ler a pasta dos XMLs.">
          <form onSubmit={create} className="grid gap-4">
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <div className="grid gap-2">
              <Label htmlFor="agent-name">Nome</Label>
              <Input
                id="agent-name"
                value={name}
                maxLength={100}
                placeholder="Ex.: Servidor Fiscal"
                onChange={(e) => setName(e.target.value)}
                disabled={creating}
                required
              />
            </div>
            <Button type="submit" className="justify-self-end" disabled={creating || !name.trim()}>
              {creating && <Loader2Icon className="animate-spin" />}
              Gerar chave
            </Button>
          </form>
        </DialogContent>
      )}
    </Dialog>
  )
}
