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

export type ImportStatus = "imported" | "duplicate" | "rejected" | "error"

export const IMPORT_STATUS_LABELS: Record<ImportStatus, string> = {
  imported: "Importados",
  duplicate: "Duplicados",
  rejected: "Rejeitados",
  error: "Com erro",
}

export interface InvoiceTax {
  id: string
  item_number: number | null
  tax_type: "ICMS" | "ICMS_ST" | "IPI" | "PIS" | "COFINS" | "FCP"
  cst: string | null
  tax_base: number | null
  tax_rate: number | null
  tax_amount: number
}

/** Resposta da RPC get_invoice_detail. */
export interface InvoiceDetail {
  invoice: {
    id: string
    access_key: string
    invoice_number: string
    series: string
    model: string | null
    issue_date: string
    operation_nature: string | null
    total_products: number | null
    total_freight: number | null
    total_discount: number | null
    total_amount: number
    additional_info: string | null
    purchase_order_number: string | null
    purchase_order_raw_match: string | null
    supplier_status: ValidationStatus
    purchase_order_status: ValidationStatus
    taxes_status: ValidationStatus
    arrival_status: ValidationStatus
    entry_status: "pending_entry" | "entered" | "ignored"
    is_cancelled: boolean
    xml_storage_path: string
    last_erp_check_at: string | null
  }
  supplier: {
    cnpj: string
    legal_name: string
    trade_name: string | null
    state_registration: string | null
    city: string | null
    state: string | null
  }
  items: {
    id: string
    item_number: number
    product_code: string | null
    description: string
    ncm: string | null
    cfop: string | null
    unit: string | null
    quantity: number
    unit_price: number
    total_price: number
    item_additional_info: string | null
    item_purchase_order_ref: string | null
  }[]
  taxes: { totals: InvoiceTax[]; by_item: InvoiceTax[] }
  validations: {
    id: string
    validation_type: "supplier" | "purchase_order" | "taxes" | "arrival"
    status: ValidationStatus
    source: "xml_regex" | "erp_odbc" | "manual"
    created_at: string
    validated_by_name: string | null
  }[]
  events: {
    id: string
    event_type: "110111" | "110110"
    event_sequence: number
    event_date: string | null
    description: string | null
  }[]
}
