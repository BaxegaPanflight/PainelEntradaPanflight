import { useEffect, useState, type FormEvent } from "react"
import { useNavigate } from "react-router-dom"
import { AlertCircleIcon, Loader2Icon } from "lucide-react"
import { useAuth } from "@/auth/AuthProvider"
import { AppBrand } from "@/components/AppBrand"
import { ProfileError } from "@/components/FullPageError"
import { PasswordFields, validatePasswords } from "@/components/PasswordFields"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { initialUrlHash, supabase } from "@/lib/supabase"
import { DEACTIVATED_MESSAGE } from "@/lib/types"

const linkError = new URLSearchParams(initialUrlHash.replace(/^#/, "")).get("error")

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/40 p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center">
          <AppBrand />
        </div>
        {children}
      </div>
    </div>
  )
}

export default function AcceptInvitePage() {
  const { session, profile, loading, profileFailed, deactivated, refreshProfile } = useAuth()
  const navigate = useNavigate()
  const [fullName, setFullName] = useState("")
  const [department, setDepartment] = useState("")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [prefilled, setPrefilled] = useState(false)

  useEffect(() => {
    if (profile && !prefilled) {
      setFullName(profile.full_name === profile.email ? "" : profile.full_name)
      setDepartment(profile.department ?? "")
      setPrefilled(true)
    }
  }, [profile, prefilled])

  if (loading) {
    return (
      <Shell>
        <Card>
          <CardHeader>
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-64" />
          </CardHeader>
          <CardContent className="grid gap-4">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </CardContent>
        </Card>
      </Shell>
    )
  }

  if (profileFailed && !linkError) return <ProfileError />

  if (linkError || !session || !profile) {
    return (
      <Shell>
        <Alert variant="destructive">
          <AlertCircleIcon />
          <AlertTitle>{deactivated ? DEACTIVATED_MESSAGE : "Link expirado, peça um novo convite ao TI"}</AlertTitle>
          {!deactivated && (
            <AlertDescription>O link de convite é válido por tempo limitado e só pode ser usado uma vez.</AlertDescription>
          )}
        </Alert>
        <Button variant="outline" className="w-full" onClick={() => navigate("/login")}>
          Ir para o login
        </Button>
      </Shell>
    )
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setSaveError(null)
    const pwError = validatePasswords(password, confirm)
    setFieldError(pwError)
    if (pwError || !profile) return
    setSaving(true)
    try {
      const { error: pwErr } = await supabase.auth.updateUser({
        password,
        data: { full_name: fullName.trim() },
      })
      if (pwErr) throw pwErr
      const { error: profErr } = await supabase
        .from("profiles")
        .update({ full_name: fullName.trim(), department: department.trim() || null })
        .eq("id", profile.id)
      if (profErr) throw profErr
      await refreshProfile()
      navigate("/notas-pendentes", { replace: true })
    } catch (err) {
      const msg = err instanceof Error ? err.message : ""
      setSaveError(
        /different from the old|same password/i.test(msg)
          ? "A nova senha deve ser diferente da anterior"
          : "Não foi possível ativar o acesso. Tente novamente",
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <Shell>
      <Card>
        <CardHeader>
          <CardTitle>Bem-vindo ao painel</CardTitle>
          <CardDescription>Defina seu nome e sua senha para ativar o acesso.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="grid gap-4">
            {saveError && (
              <Alert variant="destructive">
                <AlertCircleIcon />
                <AlertDescription>{saveError}</AlertDescription>
              </Alert>
            )}
            <div className="grid gap-2">
              <Label htmlFor="email">E-mail do convite</Label>
              <Input id="email" value={profile.email} readOnly disabled />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="full_name">Nome completo</Label>
              <Input
                id="full_name"
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                disabled={saving}
                required
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="department">Departamento</Label>
              <Input
                id="department"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="Informe seu departamento"
                disabled={saving}
              />
            </div>
            <PasswordFields
              password={password}
              confirm={confirm}
              onPassword={setPassword}
              onConfirm={setConfirm}
              error={fieldError}
              disabled={saving}
            />
            <Button type="submit" size="lg" disabled={saving || !fullName.trim()}>
              {saving && <Loader2Icon className="animate-spin" />}
              {saving ? "Ativando..." : "Ativar acesso"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </Shell>
  )
}
