using System;
using System.Collections.Generic;
using System.IO;
using System.Text;

namespace NfeLocalAgent
{
    /// <summary>Um arquivo por dia em "logs", guardado por 30 dias. Nunca recebe a chave do agente.</summary>
    internal sealed class Log
    {
        private const int KeepDays = 30;
        private static readonly TimeSpan RepeatAfter = TimeSpan.FromHours(1);

        private readonly string dir;
        private readonly bool echo;
        private readonly object gate = new object();
        private readonly Dictionary<string, KeyValuePair<string, DateTime>> problems = new Dictionary<string, KeyValuePair<string, DateTime>>();
        private DateTime cleanedOn;

        public Log(string dataDir, bool echo)
        {
            dir = Path.Combine(dataDir, "logs");
            this.echo = echo;
        }

        public void Write(string message)
        {
            lock (gate)
            {
                string line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + message;
                if (echo) Console.WriteLine(line);
                try
                {
                    Directory.CreateDirectory(dir);
                    File.AppendAllText(Path.Combine(dir, "agente-" + DateTime.Now.ToString("yyyy-MM-dd") + ".log"), line + "\r\n", Encoding.UTF8);
                    Clean();
                }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }

        /// <summary>Registra um problema uma vez; se continuar igual, repete só de hora em hora.</summary>
        public void Problem(string kind, string message)
        {
            lock (gate)
            {
                KeyValuePair<string, DateTime> last;
                if (problems.TryGetValue(kind, out last) && last.Key == message && DateTime.UtcNow - last.Value < RepeatAfter) return;
                problems[kind] = new KeyValuePair<string, DateTime>(message, DateTime.UtcNow);
                Write("ATENÇÃO: " + message);
            }
        }

        /// <summary>Avisa que o problema passou, se ele tinha sido registrado.</summary>
        public void Resolved(string kind, string message)
        {
            lock (gate)
            {
                if (problems.Remove(kind)) Write(message);
            }
        }

        private void Clean()
        {
            if (cleanedOn == DateTime.Today) return;
            cleanedOn = DateTime.Today;
            foreach (string file in Directory.GetFiles(dir, "agente-*.log"))
                if (File.GetLastWriteTime(file) < DateTime.Now.AddDays(-KeepDays)) File.Delete(file);
        }
    }
}
