export type UserRole = "viewer" | "receiving" | "admin" | "entry_approver"

export interface Profile {
  id: string
  full_name: string
  email: string
  department: string | null
  role: UserRole
  is_active: boolean
}

export const ROLE_LABELS: Record<UserRole, string> = {
  viewer: "Visualizador",
  receiving: "Recebimento",
  admin: "Administrador",
  entry_approver: "Aprovador de entrada",
}

export const DEACTIVATED_MESSAGE = "Conta desativada, procure o TI"
