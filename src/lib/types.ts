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

/** Linha devolvida pela RPC list_panel_users (somente admin). */
export interface PanelUser extends Profile {
  created_at: string
  invite_pending: boolean
}

export const DEPARTMENTS = ["Compras", "Fiscal", "Financeiro", "Recebimento", "Outros"]

export type ValidationStatus = "pending" | "ok" | "not_ok"

export const STATUS_LABELS: Record<ValidationStatus, string> = {
  ok: "OK",
  not_ok: "Não OK",
  pending: "Aguardando",
}

/** Linha devolvida pela RPC get_pending_invoices. */
export interface PendingInvoice {
  id: string
  access_key: string
  invoice_number: string
  series: string
  issue_date: string
  total_amount: number
  supplier_id: string
  supplier_name: string
  supplier_cnpj: string
  purchase_order_number: string | null
  supplier_status: ValidationStatus
  purchase_order_status: ValidationStatus
  taxes_status: ValidationStatus
  arrival_status: ValidationStatus
  total_count: number
}
