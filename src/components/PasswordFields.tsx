import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

export const MIN_PASSWORD_LENGTH = 8

export function passwordScore(pw: string): number {
  let score = 0
  if (pw.length >= MIN_PASSWORD_LENGTH) score++
  if (pw.length >= 12) score++
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++
  if (/\d/.test(pw)) score++
  if (/[^A-Za-z0-9]/.test(pw)) score++
  return Math.min(score, 4)
}

/** Retorna a mensagem de erro dos campos de senha, ou null se estiverem válidos. */
export function validatePasswords(pw: string, confirm: string): string | null {
  if (pw.length < MIN_PASSWORD_LENGTH) return `A senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres`
  if (passwordScore(pw) < 2) return "Senha fraca: combine letras maiúsculas, minúsculas e números"
  if (pw !== confirm) return "As senhas não conferem"
  return null
}

const LABELS = ["Muito fraca", "Fraca", "Razoável", "Boa", "Forte"]
const COLORS = ["bg-red-500", "bg-red-500", "bg-amber-500", "bg-emerald-500", "bg-emerald-600"]

export function PasswordFields(props: {
  password: string
  confirm: string
  onPassword: (v: string) => void
  onConfirm: (v: string) => void
  error?: string | null
  disabled?: boolean
  passwordLabel?: string
}) {
  const score = passwordScore(props.password)
  return (
    <>
      <div className="grid gap-2">
        <Label htmlFor="password">{props.passwordLabel ?? "Senha"}</Label>
        <Input
          id="password"
          type="password"
          autoComplete="new-password"
          value={props.password}
          onChange={(e) => props.onPassword(e.target.value)}
          disabled={props.disabled}
          required
        />
        {props.password && (
          <div className="flex items-center gap-2" aria-live="polite">
            <div className="flex flex-1 gap-1">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className={cn("h-1 flex-1 rounded-full bg-muted", i < score && COLORS[score])} />
              ))}
            </div>
            <span className="text-xs text-muted-foreground">{LABELS[score]}</span>
          </div>
        )}
      </div>
      <div className="grid gap-2">
        <Label htmlFor="confirm">Confirmar senha</Label>
        <Input
          id="confirm"
          type="password"
          autoComplete="new-password"
          value={props.confirm}
          onChange={(e) => props.onConfirm(e.target.value)}
          disabled={props.disabled}
          aria-invalid={!!props.error}
          required
        />
        {props.error && <p className="text-sm text-destructive">{props.error}</p>}
      </div>
    </>
  )
}
