using System;
using System.Collections;
using System.Collections.Generic;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace NfeLocalAgent
{
    /// <summary>O painel respondeu com erro (Status) ou não respondeu (Status 0).</summary>
    internal sealed class ApiException : Exception
    {
        public readonly int Status;
        public readonly string Code;

        public ApiException(int status, string code, string message) : base(message)
        {
            Status = status;
            Code = code;
        }

        /// <summary>Falha passageira: vale tentar de novo. 503 settings_missing depende de cadastro no painel.</summary>
        public bool IsTransient
        {
            get { return Status == 0 || Status == 408 || Status == 429 || (Status >= 500 && Code != "settings_missing"); }
        }
    }

    internal sealed class PanelSettings
    {
        public string Folder;
        public int IntervalSeconds;
    }

    internal sealed class IngestResult
    {
        public string Status;
        public string Reason;
    }

    /// <summary>Chamadas às Edge Functions agent-* (docs/FUNCTIONS.md). Só usa HTTPS de saída.</summary>
    internal sealed class PanelApi : IDisposable
    {
        private const int Attempts = 4;

        private readonly HttpClient http;
        private readonly CancellationToken stop;

        public PanelApi(Config config, CancellationToken stop)
        {
            this.stop = stop;
            // Sem seguir redirecionamentos, para a chave nunca ir a outro endereço.
            var handler = new HttpClientHandler { AllowAutoRedirect = false };
            IWebProxy proxy = string.IsNullOrEmpty(config.Proxy) ? WebRequest.GetSystemWebProxy() : new WebProxy(config.Proxy, true);
            proxy.Credentials = CredentialCache.DefaultCredentials;
            handler.Proxy = proxy;
            http = new HttpClient(handler) { BaseAddress = config.Url, Timeout = TimeSpan.FromSeconds(90) };
            http.DefaultRequestHeaders.Add("x-agent-key", config.Key);
        }

        public PanelSettings Heartbeat()
        {
            var r = Call("agent-heartbeat", new Dictionary<string, object> {
                { "hostname", Environment.MachineName }, { "agent_version", Program.Version } });
            return new PanelSettings {
                Folder = Convert.ToString(r["watched_folder_path"]),
                IntervalSeconds = Math.Min(3600, Math.Max(30, Convert.ToInt32(r["agent_poll_interval_seconds"]))) };
        }

        /// <summary>
        /// Avisa o resultado da leitura (nulo se já avisou) e espera um pedido de "Atualizar agora".
        /// Sem repetição: se falhar, quem chama só espera o intervalo normal.
        /// </summary>
        public bool WaitForScanRequest(bool? scanOk, int seconds)
        {
            var body = new Dictionary<string, object> { { "wait_seconds", seconds } };
            if (scanOk.HasValue) body["scan_ok"] = scanOk.Value;
            return (bool)CallOnce("agent-wait-scan", body)["scan_requested"];
        }

        public HashSet<string> KnownHashes(ICollection<string> hashes)
        {
            var known = new HashSet<string>();
            var r = Call("agent-get-known-hashes", new Dictionary<string, object> { { "hashes", hashes } });
            foreach (object hash in (IEnumerable)r["known"]) known.Add((string)hash);
            return known;
        }

        public string StartBatch(int filesFound)
        {
            return (string)Call("agent-start-batch", new Dictionary<string, object> { { "files_found", filesFound } })["batch_id"];
        }

        public void FinishBatch(string batchId, int filesFound)
        {
            Call("agent-finish-batch", new Dictionary<string, object> { { "batch_id", batchId }, { "files_found", filesFound } });
        }

        public IngestResult Ingest(string batchId, string fileName, string hash, byte[] content)
        {
            var r = Call("agent-ingest-xml", new Dictionary<string, object> {
                { "batch_id", batchId }, { "file_name", fileName }, { "file_hash", hash }, { "content_base64", Convert.ToBase64String(content) } });
            return new IngestResult { Status = (string)r["status"], Reason = r.ContainsKey("reason") ? (string)r["reason"] : null };
        }

        /// <summary>Repete falhas passageiras com espera crescente (1, 2 e 4 segundos).</summary>
        private Dictionary<string, object> Call(string function, Dictionary<string, object> body)
        {
            for (int attempt = 1; ; attempt++)
            {
                try
                {
                    return CallOnce(function, body);
                }
                catch (ApiException e)
                {
                    if (!e.IsTransient || attempt == Attempts) throw;
                }
                if (stop.WaitHandle.WaitOne(TimeSpan.FromSeconds(1 << (attempt - 1)))) throw new OperationCanceledException(stop);
            }
        }

        private Dictionary<string, object> CallOnce(string function, Dictionary<string, object> body)
        {
            int status;
            string text;
            try
            {
                using (var content = new StringContent(NewSerializer().Serialize(body), Encoding.UTF8, "application/json"))
                using (HttpResponseMessage response = http.PostAsync(function, content, stop).GetAwaiter().GetResult())
                {
                    status = (int)response.StatusCode;
                    text = response.Content.ReadAsStringAsync().GetAwaiter().GetResult();
                }
            }
            catch (HttpRequestException e)
            {
                throw new ApiException(0, "network", "Sem conexão com o painel: " + e.GetBaseException().Message);
            }
            catch (TaskCanceledException)
            {
                stop.ThrowIfCancellationRequested();
                throw new ApiException(0, "timeout", "O painel demorou demais para responder.");
            }

            Dictionary<string, object> json = null;
            try { json = NewSerializer().DeserializeObject(text) as Dictionary<string, object>; }
            catch (ArgumentException) { }
            catch (InvalidOperationException) { }
            if (status == 200 && json != null) return json;

            object code;
            string name = json != null && json.TryGetValue("error", out code) ? Convert.ToString(code) : "";
            // Resposta 200 que não é do painel costuma ser página de bloqueio do proxy ou do firewall.
            if (status == 200) throw new ApiException(0, "unexpected_response", "Resposta inesperada. Um proxy ou firewall pode estar bloqueando o painel.");
            throw new ApiException(status, name, Describe(status, name));
        }

        private static string Describe(int status, string code)
        {
            if (status == 401) return "Chave recusada pelo painel. Confira na tela Agentes se o agente está ativo.";
            if (code == "settings_missing") return "Faltam os dados da empresa na tela Configurações do painel.";
            if (status == 407) return "O proxy da empresa exige autenticação.";
            return "O painel respondeu com erro " + status + (code.Length > 0 ? " (" + code + ")" : "") + ".";
        }

        private static JavaScriptSerializer NewSerializer()
        {
            return new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        }

        public void Dispose()
        {
            http.Dispose();
        }
    }
}
