using System;
using System.Threading;

namespace NfeLocalAgent
{
    /// <summary>Ciclo do agente: sinal de vida, varredura e espera, até receber a ordem de parar.</summary>
    internal sealed class Agent
    {
        private const int DefaultIntervalSeconds = 60;
        /// <summary>Espera máxima de cada chamada a agent-wait-scan.</summary>
        private const int MaxWaitSeconds = 60;
        /// <summary>Uma carga grande pode levar horas; o painel considera offline depois de 15 minutos sem sinal.</summary>
        private static readonly TimeSpan KeepAlive = TimeSpan.FromMinutes(5);

        private readonly string dataDir;
        private readonly Log log;
        private readonly CancellationToken stop;

        public Agent(string dataDir, Log log, CancellationToken stop)
        {
            this.dataDir = dataDir;
            this.log = log;
            this.stop = stop;
        }

        /// <summary>Roda até a parada. Nenhuma falha derruba o serviço: registra e tenta no próximo ciclo.</summary>
        public void Run()
        {
            log.Write("Agente " + Program.Version + " iniciado.");
            PanelApi api = null;
            Scanner scanner = null;
            string folder = null;
            try
            {
                while (!stop.IsCancellationRequested)
                {
                    int interval = DefaultIntervalSeconds;
                    bool scanOk = false;
                    try
                    {
                        if (api == null)
                        {
                            api = new PanelApi(Config.Load(dataDir), stop);
                            scanner = new Scanner(api, log, dataDir, stop);
                        }
                        PanelSettings settings = api.Heartbeat();
                        interval = settings.IntervalSeconds;
                        log.Resolved("ciclo", "Funcionamento normal.");
                        if (folder != settings.Folder) log.Write("Conectado ao painel. Pasta: " + settings.Folder + ", a cada " + interval + " segundos.");
                        folder = settings.Folder;
                        scanOk = ScanWithKeepAlive(api, scanner, folder);
                    }
                    catch (OperationCanceledException)
                    {
                        if (stop.IsCancellationRequested) break;
                        throw;
                    }
                    catch (Exception e)
                    {
                        log.Problem("ciclo", Describe(e));
                    }
                    WaitNextScan(api, scanOk, interval);
                }
            }
            finally
            {
                if (api != null) api.Dispose();
                log.Write("Agente parado.");
            }
        }

        /// <summary>Espera o intervalo entre leituras, ou menos se alguém clicar em "Atualizar agora".</summary>
        private void WaitNextScan(PanelApi api, bool scanOk, int interval)
        {
            var clock = System.Diagnostics.Stopwatch.StartNew();
            bool? report = scanOk;
            while (!stop.IsCancellationRequested)
            {
                int remaining = interval - (int)clock.Elapsed.TotalSeconds;
                if (remaining <= 0) return;
                try
                {
                    if (api != null)
                    {
                        if (api.WaitForScanRequest(report, Math.Min(MaxWaitSeconds, remaining)))
                        {
                            log.Write("Leitura pedida pelo painel.");
                            return;
                        }
                        report = null;
                        continue;
                    }
                }
                catch (OperationCanceledException) { return; }
                catch (ApiException) { /* painel fora: a próxima leitura registra o problema */ }
                stop.WaitHandle.WaitOne(TimeSpan.FromSeconds(Math.Min(MaxWaitSeconds, remaining)));
            }
        }

        /// <summary>Uma varredura só, para teste. Devolve falso se algo impediu.</summary>
        public bool RunOnce()
        {
            try
            {
                using (var api = new PanelApi(Config.Load(dataDir), stop))
                {
                    string folder = api.Heartbeat().Folder;
                    log.Write("Conectado ao painel. Pasta: " + folder);
                    bool ok = new Scanner(api, log, dataDir, stop).Run(folder);
                    api.WaitForScanRequest(ok, 0);
                    return ok;
                }
            }
            catch (Exception e)
            {
                log.Write("ATENÇÃO: " + Describe(e));
                return false;
            }
        }

        private bool ScanWithKeepAlive(PanelApi api, Scanner scanner, string folder)
        {
            using (var finished = new ManualResetEvent(false))
            {
                var beat = new Thread(() =>
                {
                    while (!finished.WaitOne(KeepAlive))
                    {
                        try { api.Heartbeat(); }
                        catch (Exception) { /* a própria varredura registra a falha de conexão */ }
                    }
                }) { IsBackground = true };
                beat.Start();
                try
                {
                    return scanner.Run(folder);
                }
                finally
                {
                    finished.Set();
                    beat.Join();
                }
            }
        }

        private static string Describe(Exception e)
        {
            var aggregate = e as AggregateException;
            if (aggregate != null) e = aggregate.Flatten().InnerException ?? e;
            return e is ApiException || e is ConfigException ? e.Message : e.GetType().Name + ": " + e.Message;
        }
    }
}
