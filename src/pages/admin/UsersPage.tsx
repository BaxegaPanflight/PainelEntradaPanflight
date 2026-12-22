import { useCallback, useEffect, useState } from "react"
import { UserPlusIcon } from "lucide-react"
import { toast } from "sonner"
import { useAuth } from "@/auth/AuthProvider"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { NativeSelect } from "@/components/ui/native-select"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { supabase } from "@/lib/supabase"
import { DEPARTMENTS, ROLE_LABELS, type PanelUser, type UserRole } from "@/lib/types"
import { InviteUserDialog } from "@/pages/admin/InviteUserDialog"

const dateFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" })

function roleErrorMessage(message: string): string {
  if (message.includes("last_active_admin")) return "O painel precisa de pelo menos um administrador ativo"
  if (message.includes("cannot_demote_or_deactivate_self")) return "Você não pode alterar o próprio acesso"
  return "Não foi possível alterar o acesso. Tente novamente"
}

export default function UsersPage() {
  const { profile } = useAuth()
  const [users, setUsers] = useState<PanelUser[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(new Set())
  const [inviteOpen, setInviteOpen] = useState(false)
  const [roleFilter, setRoleFilter] = useState("")
  const [departmentFilter, setDepartmentFilter] = useState("")
  const [statusFilter, setStatusFilter] = useState("")

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("list_panel_users")
    setLoadError(!!error)
    if (!error) setUsers(data as PanelUser[])
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function changeAccess(user: PanelUser, change: { role?: UserRole; is_active?: boolean }) {
    const next = { role: change.role ?? user.role, is_active: change.is_active ?? user.is_active }
    const apply = (values: typeof next) =>
      setUsers((list) => list?.map((u) => (u.id === user.id ? { ...u, ...values } : u)) ?? null)

    apply(next)
    setSavingIds((ids) => new Set(ids).add(user.id))
    const { error } = await supabase.rpc("set_user_role", {
      p_user_id: user.id,
      p_role: next.role,
      p_is_active: next.is_active,
    })
    setSavingIds((ids) => {
      const rest = new Set(ids)
      rest.delete(user.id)
      return rest
    })
    if (error) {
      apply({ role: user.role, is_active: user.is_active })
      toast.error(roleErrorMessage(error.message))
      return
    }
    toast.success("Acesso atualizado")
  }

  const departments = [...new Set([...DEPARTMENTS, ...(users ?? []).flatMap((u) => u.department ?? [])])]
  const visible = (users ?? []).filter(
    (u) =>
      (!roleFilter || u.role === roleFilter) &&
      (!departmentFilter || u.department === departmentFilter) &&
      (!statusFilter ||
        (statusFilter === "pending" ? u.invite_pending : u.is_active === (statusFilter === "active"))),
  )
  const onlyMe = users?.length === 1 && users[0].id === profile?.id

  return (
    <div className="mx-auto grid max-w-6xl grid-cols-1 gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Usuários</h1>
          <p className="text-sm text-muted-foreground">Convide pessoas e defina o que cada uma pode acessar.</p>
        </div>
        <Button onClick={() => setInviteOpen(true)}>
          <UserPlusIcon />
          Convidar usuário
        </Button>
      </div>

      <div className="grid gap-2 sm:flex">
        <NativeSelect aria-label="Filtrar por papel" className="sm:w-48" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
          <option value="">Todos os papéis</option>
          {Object.entries(ROLE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Filtrar por departamento" className="sm:w-52" value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)}>
          <option value="">Todos os departamentos</option>
          {departments.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Filtrar por situação" className="sm:w-44" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">Todas as situações</option>
          <option value="active">Ativos</option>
          <option value="inactive">Inativos</option>
          <option value="pending">Convite pendente</option>
        </NativeSelect>
      </div>

      {loadError && (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            Não foi possível carregar os usuários.
            <Button size="sm" variant="outline" onClick={() => void load()}>
              Tentar novamente
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {!users && !loadError && (
        <div className="grid gap-2" aria-label="Carregando usuários">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      )}

      {users && (
        <div className="rounded-xl border bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Nome</TableHead>
                <TableHead>Departamento</TableHead>
                <TableHead>Papel</TableHead>
                <TableHead>Ativo</TableHead>
                <TableHead className="pr-4">Criado em</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((u) => {
                const isMe = u.id === profile?.id
                const locked = isMe || savingIds.has(u.id)
                return (
                  <TableRow key={u.id}>
                    <TableCell className="pl-4">
                      <div className="flex items-center gap-2 font-medium">
                        {u.full_name}
                        {isMe && <Badge variant="secondary">Você</Badge>}
                        {u.invite_pending && <Badge variant="outline">Convite pendente</Badge>}
                      </div>
                      <div className="text-xs text-muted-foreground">{u.email}</div>
                    </TableCell>
                    <TableCell>{u.department ?? "—"}</TableCell>
                    <TableCell>
                      <NativeSelect
                        aria-label={`Papel de ${u.full_name}`}
                        className="w-44"
                        value={u.role}
                        disabled={locked}
                        onChange={(e) => void changeAccess(u, { role: e.target.value as UserRole })}
                      >
                        {Object.entries(ROLE_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </NativeSelect>
                    </TableCell>
                    <TableCell>
                      <Switch
                        aria-label={`Acesso de ${u.full_name}`}
                        checked={u.is_active}
                        disabled={locked}
                        onCheckedChange={(checked) => void changeAccess(u, { is_active: checked })}
                      />
                    </TableCell>
                    <TableCell className="pr-4 text-muted-foreground">{dateFormat.format(new Date(u.created_at))}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          {visible.length === 0 && (
            <p className="p-6 text-center text-sm text-muted-foreground">Nenhum usuário com esses filtros.</p>
          )}
          {onlyMe && visible.length > 0 && (
            <p className="border-t p-6 text-center text-sm text-muted-foreground">
              Só você por aqui. Convide os departamentos para acessar o painel.
            </p>
          )}
        </div>
      )}

      <InviteUserDialog open={inviteOpen} onOpenChange={setInviteOpen} onInvited={() => void load()} />
    </div>
  )
}
