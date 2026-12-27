import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react"
import { Loader2Icon } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { cnpjDigits, formatCnpj, isValidCnpj } from "@/lib/cnpj"
import { reprocessInvoices, showReprocessResult } from "@/lib/reprocess"
import { supabase } from "@/lib/supabase"

const DEFAULT_REGEX = String.raw`pedido\s*de\s*compra\s*:?\s*(\d{2}\s*/\s*\d{6})`

interface FormValues {
  cnpj: string
  name: string
  folder: string
  interval: string
  regex: string
}

type FormErrors = Partial<Record<keyof FormValues, string>>

const EMPTY: FormValues = { cnpj: "", name: "", folder: "", interval: "60", regex: DEFAULT_REGEX }

/** Compila a regex se ela for válida e tiver grupo de captura. */
function compileRegex(source: string): RegExp | null {
  try {
    const groups = new RegExp(`${source}|`).exec("")
    return source && groups && groups.length > 1 ? new RegExp(source, "i") : null
  } catch {
    return null
  }
}

function validate(values: FormValues): FormErrors {
  const errors: FormErrors = {}
  const interval = Number(values.interval)
  if (!isValidCnpj(values.cnpj)) errors.cnpj = "CNPJ inválido. Confira os 14 números"
  if (!values.name.trim()) errors.name = "Informe a razão social"
  if (!values.folder.trim()) errors.folder = "Informe o caminho da pasta"
  if (!Number.isInteger(interval) || interval < 30 || interval > 3600) errors.interval = "Use um valor entre 30 e 3600 segundos"
  if (!compileRegex(values.regex)) errors.regex = "Padrão inválido. Ele precisa ter um trecho entre parênteses"
  return errors
}

const SERVER_ERRORS: [code: string, field: keyof FormValues, message: string][] = [
  ["invalid_cnpj", "cnpj", "CNPJ inválido. Confira os 14 números"],
  ["invalid_company_name", "name", "Informe a razão social"],
  ["invalid_folder", "folder", "Informe o caminho da pasta"],
  ["invalid_interval", "interval", "Use um valor entre 30 e 3600 segundos"],
  ["invalid_regex", "regex", "Padrão não aceito pelo banco"],
]

function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p id={`${id}-note`} className="text-xs text-destructive">{error}</p>
      ) : (
        hint && <p id={`${id}-note`} className="text-xs text-muted-foreground">{hint}</p>
      )}
    </div>
  )
}

function RegexTester({ regex }: { regex: string }) {
  const [sample, setSample] = useState("")
  const compiled = compileRegex(regex)
  const found = sample && compiled ? compiled.exec(sample.replace(/\s+/g, " "))?.[1]?.replace(/\s/g, "") : undefined
  const ok = !!found && /^\d{2}\/\d{6}$/.test(found)

  return (
    <div className="grid gap-2">
      <Label htmlFor="regex-sample">Testar o padrão</Label>
      <textarea
        id="regex-sample"
        rows={3}
        value={sample}
        onChange={(e) => setSample(e.target.value)}
        placeholder="Cole aqui um trecho da nota. Ex.: Pedido de compra: 12/004581"
        className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      />
      <p className="text-sm" aria-live="polite">
        {!sample ? (
          <span className="text-muted-foreground">O resultado aparece aqui.</span>
        ) : ok ? (
          <span className="text-green-700 dark:text-green-400">
            Pedido encontrado: <strong>{found}</strong>
          </span>
        ) : found ? (
          <span className="text-destructive">Encontrou “{found}”, que não está no formato XX/XXXXXX.</span>
        ) : (
          <span className="text-destructive">Nenhum pedido encontrado neste texto.</span>
        )}
      </p>
    </div>
  )
}

/** Depois de mudar o padrão: aplica o novo às notas pendentes já importadas. */
function ReprocessNotice({ onDone }: { onDone: () => void }) {
  const [done, setDone] = useState<number | null>(null)
  async function run() {
    setDone(0)
    const result = await reprocessInvoices({ allPending: true }, setDone)
    setDone(null)
    showReprocessResult(result)
    if (!result.failure) onDone()
  }
  return (
    <Alert>
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        O novo padrão vale para as próximas notas. Para aplicar às notas pendentes já importadas, reprocesse.
        <Button type="button" size="sm" variant="outline" disabled={done !== null} onClick={() => void run()}>
          {done !== null && <Loader2Icon className="animate-spin" />}
          {done === null ? "Reprocessar notas" : `Reprocessando (${done})`}
        </Button>
      </AlertDescription>
    </Alert>
  )
}

export default function SettingsPage() {
  const [values, setValues] = useState<FormValues>(EMPTY)
  const [savedRegex, setSavedRegex] = useState<string | null>(null)
  const [status, setStatus] = useState<"loading" | "error" | "missing" | "ready">("loading")
  const [errors, setErrors] = useState<FormErrors>({})
  const [saving, setSaving] = useState(false)
  const [suggestReprocess, setSuggestReprocess] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("company_settings")
      .select("company_cnpj, company_name, watched_folder_path, purchase_order_regex, agent_poll_interval_seconds")
      .maybeSingle()
    if (error) {
      setStatus("error")
      return
    }
    if (!data) {
      setStatus("missing")
      return
    }
    setValues({
      cnpj: formatCnpj(data.company_cnpj),
      name: data.company_name,
      folder: data.watched_folder_path,
      interval: String(data.agent_poll_interval_seconds),
      regex: data.purchase_order_regex,
    })
    setSavedRegex(data.purchase_order_regex)
    setStatus("ready")
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  function set(field: keyof FormValues, value: string) {
    setValues((v) => ({ ...v, [field]: value }))
    setErrors((e) => ({ ...e, [field]: undefined }))
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    const found = validate(values)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    setSaving(true)
    const { error } = await supabase.rpc("update_company_settings", {
      p_company_cnpj: cnpjDigits(values.cnpj),
      p_company_name: values.name.trim(),
      p_watched_folder_path: values.folder.trim(),
      p_purchase_order_regex: values.regex,
      p_agent_poll_interval_seconds: Number(values.interval),
    })
    setSaving(false)
    if (error) {
      const known = SERVER_ERRORS.find(([code]) => error.message.includes(code))
      if (known) setErrors({ [known[1]]: known[2] })
      else toast.error("Não foi possível salvar. Tente novamente")
      return
    }
    const regexChanged = savedRegex !== null && savedRegex !== values.regex
    setSavedRegex(values.regex)
    setStatus("ready")
    if (regexChanged) setSuggestReprocess(true)
    toast.success("Configurações salvas")
  }

  const fieldProps = (field: keyof FormValues) => ({
    id: field,
    value: values[field],
    disabled: saving,
    "aria-invalid": !!errors[field],
    "aria-describedby": `${field}-note`,
  })

  return (
    <div className="mx-auto grid max-w-2xl grid-cols-1 gap-5">
      <div>
        <h1 className="text-xl font-semibold">Configurações</h1>
        <p className="text-sm text-muted-foreground">Dados da empresa e regras de importação dos XMLs.</p>
      </div>

      {status === "loading" && (
        <div className="grid gap-4" aria-label="Carregando configurações">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-40 w-full" />
          ))}
        </div>
      )}

      {status === "error" && (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            Não foi possível carregar as configurações.
            <Button size="sm" variant="outline" onClick={() => void load()}>
              Tentar novamente
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {(status === "ready" || status === "missing") && (
        <form onSubmit={save} noValidate className="grid grid-cols-1 gap-5">
          {status === "missing" && (
            <Alert>
              <AlertDescription>
                A empresa ainda não foi cadastrada. Preencha os dados abaixo para liberar a importação das notas.
              </AlertDescription>
            </Alert>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Empresa</CardTitle>
              <CardDescription>Só entram no painel as notas emitidas para este CNPJ.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-[180px_1fr]">
              <Field id="cnpj" label="CNPJ" error={errors.cnpj}>
                <Input
                  {...fieldProps("cnpj")}
                  inputMode="numeric"
                  placeholder="00.000.000/0000-00"
                  onChange={(e) => set("cnpj", formatCnpj(e.target.value))}
                />
              </Field>
              <Field id="name" label="Razão social" error={errors.name}>
                <Input {...fieldProps("name")} onChange={(e) => set("name", e.target.value)} />
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Importação</CardTitle>
              <CardDescription>O agente instalado na rede da empresa usa estes dados.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-[1fr_180px]">
              <Field id="folder" label="Pasta dos XMLs" error={errors.folder} hint="Caminho visto pelo computador do agente.">
                <Input
                  {...fieldProps("folder")}
                  placeholder="\\servidor\xml_nfe"
                  spellCheck={false}
                  onChange={(e) => set("folder", e.target.value)}
                />
              </Field>
              <Field id="interval" label="Intervalo de leitura" error={errors.interval} hint="Em segundos, de 30 a 3600.">
                <Input
                  {...fieldProps("interval")}
                  type="number"
                  min={30}
                  max={3600}
                  onChange={(e) => set("interval", e.target.value)}
                />
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Pedido de compra</CardTitle>
              <CardDescription>Padrão usado para achar o número do pedido no texto da nota.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <Field
                id="regex"
                label="Padrão de busca (regex)"
                error={errors.regex}
                hint="O trecho entre parênteses é o número do pedido. Maiúsculas e minúsculas não fazem diferença."
              >
                <Input
                  {...fieldProps("regex")}
                  className="font-mono"
                  spellCheck={false}
                  onChange={(e) => set("regex", e.target.value)}
                />
              </Field>
              {values.regex !== DEFAULT_REGEX && (
                <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={() => set("regex", DEFAULT_REGEX)}>
                  Voltar ao padrão original
                </Button>
              )}
              <RegexTester regex={values.regex} />
            </CardContent>
          </Card>

          {suggestReprocess && <ReprocessNotice onDone={() => setSuggestReprocess(false)} />}

          <Button type="submit" className="justify-self-end" disabled={saving}>
            {saving && <Loader2Icon className="animate-spin" />}
            Salvar
          </Button>
        </form>
      )}
    </div>
  )
}
