import { useState, type FormEvent } from "react"
import { Navigate } from "react-router-dom"
import { AlertCircleIcon, Loader2Icon } from "lucide-react"
import { AuthError } from "@supabase/supabase-js"
import { useAuth } from "@/auth/AuthProvider"
import { FullPageLoader } from "@/auth/guards"
import { AppBrand } from "@/components/AppBrand"
import { ProfileError } from "@/components/FullPageError"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { supabase } from "@/lib/supabase"
import { DEACTIVATED_MESSAGE } from "@/lib/types"

const NETWORK_ERROR = "Não foi possível conectar. Tente novamente"

function isNetworkError(err: unknown): boolean {
  return !(err instanceof AuthError) || err.status === 0 || err.name === "AuthRetryableFetchError"
}

export default function LoginPage() {
  const { session, profile, loading, profileFailed, deactivated, clearDeactivated } = useAuth()
  const [mode, setMode] = useState<"login" | "forgot">("login")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  if (session && profile) return <Navigate to="/notas-pendentes" replace />
  if (loading && session) return <FullPageLoader />
  if (profileFailed) return <ProfileError />

  async function handleLogin(e: FormEvent) {
    e.preventDefault()
    setError(null)
    clearDeactivated()
    setSubmitting(true)
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (error) setError(isNetworkError(error) ? NETWORK_ERROR : "E-mail ou senha inválidos")
    } catch {
      setError(NETWORK_ERROR)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleForgot(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setInfo(null)
    setSubmitting(true)
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/minha-conta`,
      })
      if (error && isNetworkError(error)) {
        setError(NETWORK_ERROR)
      } else {
        // Mesma mensagem mesmo se o e-mail não existir, para não revelar contas.
        setInfo("Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha.")
      }
    } catch {
      setError(NETWORK_ERROR)
    } finally {
      setSubmitting(false)
    }
  }

  const shownError = error ?? (deactivated ? DEACTIVATED_MESSAGE : null)
  const submitLabel =
    mode === "login" ? (submitting ? "Entrando..." : "Entrar") : submitting ? "Enviando..." : "Enviar link"

  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/40 p-4">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex justify-center">
          <AppBrand />
        </div>
        <Card>
          <CardHeader>
            <CardTitle>{mode === "login" ? "Entrar" : "Esqueci a senha"}</CardTitle>
            <CardDescription>
              {mode === "login"
                ? "Use o e-mail e a senha do seu convite."
                : "Informe seu e-mail para receber o link de redefinição."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={mode === "login" ? handleLogin : handleForgot} className="grid gap-4">
              {shownError && (
                <Alert variant="destructive">
                  <AlertCircleIcon />
                  <AlertDescription>{shownError}</AlertDescription>
                </Alert>
              )}
              {info && (
                <Alert>
                  <AlertDescription>{info}</AlertDescription>
                </Alert>
              )}
              <div className="grid gap-2">
                <Label htmlFor="email">E-mail</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>
              {mode === "login" && (
                <div className="grid gap-2">
                  <Label htmlFor="password">Senha</Label>
                  <Input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={submitting}
                    required
                  />
                </div>
              )}
              <Button type="submit" size="lg" disabled={submitting}>
                {submitting && <Loader2Icon className="animate-spin" />}
                {submitLabel}
              </Button>
              <Button
                type="button"
                variant="link"
                onClick={() => {
                  setMode(mode === "login" ? "forgot" : "login")
                  setError(null)
                  setInfo(null)
                }}
              >
                {mode === "login" ? "Esqueci a senha" : "Voltar para o login"}
              </Button>
            </form>
          </CardContent>
        </Card>
        <p className="text-center text-sm text-muted-foreground">
          Acesso liberado pelo TI. Não tem conta? Solicite ao administrador.
        </p>
      </div>
    </div>
  )
}
