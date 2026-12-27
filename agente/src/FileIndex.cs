using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;

namespace NfeLocalAgent
{
    internal sealed class FileEntry
    {
        public long Size;
        public long ModifiedTicks;
        /// <summary>SHA-256 do conteúdo; nulo enquanto o arquivo não foi lido.</summary>
        public string Hash;
        /// <summary>Quando o painel devolveu erro para o arquivo (UTC); 0 se não devolveu.</summary>
        public long FailedTicks;

        // Só em memória: ao reiniciar, o painel é consultado de novo.
        public bool Done;
        public int Failures;
        public DateTime NextTryUtc;
    }

    /// <summary>
    /// O que já se sabe de cada arquivo da pasta, para não ler tudo de novo pela rede a cada varredura.
    /// É só um atalho: apagar o arquivo faz o agente reler a pasta, sem duplicar notas.
    /// </summary>
    internal sealed class FileIndex
    {
        private readonly string path;
        public readonly Dictionary<string, FileEntry> Entries = new Dictionary<string, FileEntry>(StringComparer.OrdinalIgnoreCase);

        public FileIndex(string dataDir)
        {
            path = Path.Combine(dataDir, "arquivos.tsv");
            if (!File.Exists(path)) return;
            foreach (string line in File.ReadLines(path, Encoding.UTF8))
            {
                string[] p = line.Split(new[] { '\t' }, 5);
                long size, modified, failed;
                if (p.Length == 5 && p[3].Length == 64 && long.TryParse(p[0], out size) && long.TryParse(p[1], out modified) && long.TryParse(p[2], out failed))
                    Entries[p[4]] = new FileEntry { Size = size, ModifiedTicks = modified, FailedTicks = failed, Hash = p[3] };
            }
        }

        public void Save()
        {
            string temp = path + ".novo";
            using (var writer = new StreamWriter(temp, false, new UTF8Encoding(false)))
                foreach (KeyValuePair<string, FileEntry> e in Entries)
                    if (e.Value.Hash != null)
                        writer.WriteLine(string.Format(CultureInfo.InvariantCulture, "{0}\t{1}\t{2}\t{3}\t{4}",
                            e.Value.Size, e.Value.ModifiedTicks, e.Value.FailedTicks, e.Value.Hash, e.Key));
            if (File.Exists(path)) File.Replace(temp, path, null);
            else File.Move(temp, path);
        }
    }
}
