using System;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.ServiceProcess;
using System.Text;
using System.Threading;

[assembly: AssemblyTitle("Agente do Painel de Entrada de NF")]
[assembly: AssemblyVersion(NfeLocalAgent.Program.Version)]
// Faz o .NET usar os padrões atuais (TLS do Windows, caminhos longos).
[assembly: TargetFramework(".NETFramework,Version=v4.8")]

namespace NfeLocalAgent
{
    internal static class Program
    {
        public const string Version = "1.0.0";
        public const string ServiceName = "NfeLocalAgent";

        private const string Usage =
            "nfe-local-agent " + Version + "\r\n" +
            "  --uma-vez             faz uma varredura e sai\r\n" +
            "  --console             fica rodando nesta janela (Ctrl+C para)\r\n" +
            "  --configurar <url>    guarda o endereço e a chave, lida da entrada padrão\r\n" +
            "  --dados <pasta>       usa outra pasta de dados (padrão: ProgramData\\NfeLocalAgent)\r\n" +
            "Sem opções, só roda como serviço do Windows (instalar.ps1).";

        private static int Main(string[] args)
        {
            string mode = null, url = null;
            string dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), ServiceName);
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--dados" && i + 1 < args.Length) dataDir = Path.GetFullPath(args[++i]);
                else if (args[i] == "--configurar" && i + 1 < args.Length) { mode = args[i]; url = args[++i]; }
                else if (args[i] == "--uma-vez" || args[i] == "--console") mode = args[i];
                else { Console.WriteLine(Usage); return 2; }
            }

            ServicePointManager.DefaultConnectionLimit = 10;
            if (mode == null)
            {
                if (Environment.UserInteractive) { Console.WriteLine(Usage); return 2; }
                ServiceBase.Run(new WindowsService(dataDir));
                return 0;
            }

            Console.OutputEncoding = Encoding.UTF8;
            if (mode == "--configurar")
            {
                try
                {
                    Config.Save(dataDir, url, Console.In.ReadLine());
                    Console.WriteLine("Configuração salva.");
                    return 0;
                }
                catch (ConfigException e) { Console.Error.WriteLine(e.Message); return 1; }
            }

            using (var stop = new CancellationTokenSource())
            using (Mutex single = OnlyInstance(dataDir))
            {
                if (single == null) { Console.Error.WriteLine("O agente já está em execução neste computador."); return 1; }
                Console.CancelKeyPress += (s, e) => { e.Cancel = true; stop.Cancel(); };
                var agent = new Agent(dataDir, new Log(dataDir, true), stop.Token);
                if (mode == "--uma-vez") return agent.RunOnce() ? 0 : 1;
                agent.Run();
                return 0;
            }
        }

        /// <summary>Trava por pasta de dados, para serviço e janela não enviarem ao mesmo tempo. Nulo se já houver outro.</summary>
        public static Mutex OnlyInstance(string dataDir)
        {
            string id;
            using (SHA256 sha = SHA256.Create())
                id = BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(dataDir.TrimEnd('\\').ToLowerInvariant())), 0, 8).Replace("-", "");
            try
            {
                bool created;
                var mutex = new Mutex(false, @"Global\NfeLocalAgent-" + id, out created);
                if (created) return mutex;
                mutex.Dispose();
                return null;
            }
            catch (UnauthorizedAccessException) { return null; }
        }
    }

    internal sealed class WindowsService : ServiceBase
    {
        private readonly string dataDir;
        private readonly CancellationTokenSource stop = new CancellationTokenSource();
        private Mutex single;
        private Thread worker;

        public WindowsService(string dataDir)
        {
            this.dataDir = dataDir;
            ServiceName = Program.ServiceName;
            CanShutdown = true;
        }

        protected override void OnStart(string[] args)
        {
            single = Program.OnlyInstance(dataDir);
            if (single == null) throw new InvalidOperationException("O agente já está em execução neste computador.");
            var log = new Log(dataDir, false);
            // Uma falha inesperada fora do ciclo encerra o processo, e o Windows reinicia o serviço.
            worker = new Thread(() => new Agent(dataDir, log, stop.Token).Run());
            worker.Start();
        }

        protected override void OnStop()
        {
            stop.Cancel();
            RequestAdditionalTime(30000);
            if (worker != null) worker.Join(25000);
            if (single != null) single.Dispose();
        }

        protected override void OnShutdown()
        {
            OnStop();
        }
    }
}
