import { useState, type FormEvent } from "react"
import { FunctionsHttpError } from "@supabase/supabase-js"
import { Loader2Icon } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { supabase } from "@/lib/supabase"
import { DEPARTMENTS, ROLE_LABELS, type UserRole } from "@/lib/types"

const GENERIC_ERROR = "Não foi possível enviar o convite. Tente novamente"

async function inviteErrorMessage(error: unknown): Promise<string> {
  if (!(error instanceof FunctionsHttpError)) return GENERIC_ERROR
  try {
    const body = (await error.context.json()) as { message?: string }
    return body.message ?? GENERIC_ERROR
  } catch {
    return GENERIC_ERROR
  }
}

function InviteForm({ onDone, onSending }: { onDone: () => void; onSending: (v: boolean) => void }) {
  const [email, setEmail] = useState("")
  const [fullName, setFullName] = useState("")
  const [department, setDepartment] = useState("")
  const [role, setRole] = useState<UserRole>("viewer")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setSending(true)
    onSending(true)
    const { error: err } = await supabase.functions.invoke("admin-invite-user", {
      body: { email: email.trim(), full_name: fullName.trim(), department, role },
    })
    const message = err ? await inviteErrorMessage(err) : null
    setSending(false)
    onSending(false)
    if (message) {
      setError(message)
      return
    }
    toast.success(`Convite enviado para ${email.trim()}`)
    onDone()
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-2">
        <Label htmlFor="invite-email">E-mail</Label>
        <Input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={sending} required />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="invite-name">Nome</Label>
        <Input id="invite-name" value={fullName} onChange={(e) => setFullName(e.target.value)} disabled={sending} required />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="invite-department">Departamento</Label>
          <NativeSelect id="invite-department" value={department} onChange={(e) => setDepartment(e.target.value)} disabled={sending} required>
            <option value="" disabled>
              Selecione
            </option>
            {DEPARTMENTS.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="invite-role">Papel</Label>
          <NativeSelect id="invite-role" value={role} onChange={(e) => setRole(e.target.value as UserRole)} disabled={sending}>
            {Object.entries(ROLE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      <Button type="submit" className="justify-self-end" disabled={sending || !fullName.trim()}>
        {sending && <Loader2Icon className="animate-spin" />}
        Enviar convite
      </Button>
    </form>
  )
}

export function InviteUserDialog({
  open,
  onOpenChange,
  onInvited,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onInvited: () => void
}) {
  const [sending, setSending] = useState(false)
  return (
    <Dialog open={open} onOpenChange={(next) => !sending && onOpenChange(next)}>
      <DialogContent title="Convidar usuário" description="A pessoa recebe um e-mail com o link para criar a senha.">
        <InviteForm
          onSending={setSending}
          onDone={() => {
            onOpenChange(false)
            onInvited()
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
