import { useEffect, useState, type FormEvent } from "react"
import { Loader2Icon, LogOutIcon } from "lucide-react"
import { toast } from "sonner"
import { useAuth } from "@/auth/AuthProvider"
import { PasswordFields, validatePasswords } from "@/components/PasswordFields"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { supabase } from "@/lib/supabase"
import { ROLE_LABELS } from "@/lib/types"

export default function MyAccountPage() {
  const { profile, refreshProfile, signOut, passwordRecovery } = useAuth()
  const [fullName, setFullName] = useState(profile?.full_name ?? "")
  const [department, setDepartment] = useState(profile?.department ?? "")
  const [savingProfile, setSavingProfile] = useState(false)

  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [pwError, setPwError] = useState<string | null>(null)
  const [savingPw, setSavingPw] = useState(false)

  useEffect(() => {
    setFullName(profile?.full_name ?? "")
    setDepartment(profile?.department ?? "")
  }, [profile])

  if (!profile) return null

  async function saveProfile(e: FormEvent) {
    e.preventDefault()
    if (!profile) return
    setSavingProfile(true)
    const { error } = await supabase
      .from("profiles")
      .update({ full_name: fullName.trim(), department: department.trim() || null })
      .eq("id", profile.id)
    setSavingProfile(false)
    if (error) {
      toast.error("Não foi possível salvar o perfil. Tente novamente")
      return
    }
    await refreshProfile()
    toast.success("Perfil atualizado")
  }

  async function savePassword(e: FormEvent) {
    e.preventDefault()
    const err = validatePasswords(password, confirm)
    setPwError(err)
    if (err) return
    setSavingPw(true)
    const { error } = await supabase.auth.updateUser({ password })
    setSavingPw(false)
    if (error) {
      if (/different from the old|same password/i.test(error.message)) {
        setPwError("A nova senha deve ser diferente da anterior")
      } else {
        toast.error("Não foi possível alterar a senha. Tente novamente")
      }
      return
    }
    setPassword("")
    setConfirm("")
    toast.success("Senha alterada")
  }

  return (
    <div className="mx-auto grid max-w-2xl gap-6">
      <div>
        <h1 className="text-xl font-semibold">Minha conta</h1>
        <p className="text-sm text-muted-foreground">Atualize seus dados e sua senha.</p>
      </div>

      {passwordRecovery && (
        <Alert>
          <AlertDescription>Você entrou pelo link de recuperação. Defina uma nova senha abaixo.</AlertDescription>
        </Alert>
      )}

      <Card>
        <form onSubmit={saveProfile}>
          <CardHeader>
            <CardTitle>Perfil</CardTitle>
            <CardDescription>Papel e status são definidos pelo administrador de TI.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 py-4">
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="email">E-mail</Label>
                <Input id="email" value={profile.email} readOnly disabled />
              </div>
              <div className="grid gap-2">
                <Label>Papel</Label>
                <div className="flex min-h-8 items-center">
                  <Badge variant="secondary">{ROLE_LABELS[profile.role]}</Badge>
                </div>
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="full_name">Nome</Label>
              <Input
                id="full_name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                disabled={savingProfile}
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
                disabled={savingProfile}
              />
            </div>
          </CardContent>
          <CardFooter className="justify-end">
            <Button type="submit" disabled={savingProfile || !fullName.trim()}>
              {savingProfile && <Loader2Icon className="animate-spin" />}
              Salvar
            </Button>
          </CardFooter>
        </form>
      </Card>

      <Card>
        <form onSubmit={savePassword}>
          <CardHeader>
            <CardTitle>Alterar senha</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 py-4">
            <PasswordFields
              password={password}
              confirm={confirm}
              onPassword={setPassword}
              onConfirm={setConfirm}
              error={pwError}
              disabled={savingPw}
              passwordLabel="Nova senha"
            />
          </CardContent>
          <CardFooter className="justify-end">
            <Button type="submit" disabled={savingPw}>
              {savingPw && <Loader2Icon className="animate-spin" />}
              Alterar senha
            </Button>
          </CardFooter>
        </form>
      </Card>

      <div>
        <Button variant="outline" onClick={() => void signOut()}>
          <LogOutIcon />
          Sair
        </Button>
      </div>
    </div>
  )
}
