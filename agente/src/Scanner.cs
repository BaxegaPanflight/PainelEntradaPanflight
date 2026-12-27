using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;

namespace NfeLocalAgent
{
    /// <summary>Procura XMLs novos na pasta e envia ao painel. Nunca altera, move ou apaga arquivos da pasta.</summary>
    internal sealed class Scanner
    {
        private const int MaxBytes = 5 * 1024 * 1024;
        private const int ChunkSize = 500;
        private const int ParallelUploads = 5;
        private const int MaxFailuresPerChunk = 5;
        /// <summary>Arquivo alterado há menos que isso pode ainda estar sendo gravado.</summary>
        private static readonly TimeSpan SettleTime = TimeSpan.FromSeconds(10);
        /// <summary>Um arquivo que o painel não conseguiu ler só volta a ser enviado depois disso, ou se mudar.</summary>
        private static readonly TimeSpan RetryRefused = TimeSpan.FromHours(24);
        /// <summary>De tempos em tempos confere tudo com o painel, caso algo tenha sido removido lá.</summary>
        private static readonly TimeSpan RecheckEvery = TimeSpan.FromHours(6);

        private sealed class Item
        {
            public string Path;
            public FileEntry Entry;
        }

        private readonly PanelApi api;
        private readonly Log log;
        private readonly CancellationToken stop;
        private readonly FileIndex index;
        private DateTime recheckAt = DateTime.UtcNow + RecheckEvery;

        public Scanner(PanelApi api, Log log, string dataDir, CancellationToken stop)
        {
            this.api = api;
            this.log = log;
            this.stop = stop;
            index = new FileIndex(dataDir);
        }

        public void Run(string folder)
        {
            if (DateTime.UtcNow >= recheckAt)
            {
                foreach (FileEntry entry in index.Entries.Values) entry.Done = false;
                recheckAt = DateTime.UtcNow + RecheckEvery;
            }

            List<Item> pending = FindPending(folder);
            if (pending == null) return;
            for (int i = 0; i < pending.Count; i += ChunkSize)
            {
                stop.ThrowIfCancellationRequested();
                try
                {
                    ProcessChunk(pending.GetRange(i, Math.Min(ChunkSize, pending.Count - i)));
                }
                finally
                {
                    index.Save();
                }
            }
        }

        /// <summary>Arquivos XML ainda não resolvidos, do mais antigo para o mais novo. Nulo se a pasta não abriu.</summary>
        private List<Item> FindPending(string folder)
        {
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var pending = new List<Item>();
            bool complete = true;
            DateTime now = DateTime.UtcNow;
            var folders = new Stack<DirectoryInfo>();
            folders.Push(new DirectoryInfo(folder));
            bool isRoot = true;
            while (folders.Count > 0)
            {
                stop.ThrowIfCancellationRequested();
                DirectoryInfo current = folders.Pop();
                try
                {
                    foreach (FileSystemInfo info in current.EnumerateFileSystemInfos())
                    {
                        var sub = info as DirectoryInfo;
                        if (sub != null)
                        {
                            // Atalhos de pasta (junções) poderiam formar um ciclo.
                            if ((sub.Attributes & FileAttributes.ReparsePoint) == 0) folders.Push(sub);
                            continue;
                        }
                        if (!info.Extension.Equals(".xml", StringComparison.OrdinalIgnoreCase)) continue;
                        var file = (FileInfo)info;
                        seen.Add(file.FullName);
                        FileEntry entry;
                        if (!index.Entries.TryGetValue(file.FullName, out entry) || entry.Size != file.Length || entry.ModifiedTicks != file.LastWriteTimeUtc.Ticks)
                        {
                            entry = new FileEntry { Size = file.Length, ModifiedTicks = file.LastWriteTimeUtc.Ticks };
                            index.Entries[file.FullName] = entry;
                        }
                        if (entry.Done || now < entry.NextTryUtc) continue;
                        if (entry.FailedTicks > 0 && now.Ticks - entry.FailedTicks < RetryRefused.Ticks) continue;
                        if ((now - file.LastWriteTimeUtc).Duration() < SettleTime) continue;
                        pending.Add(new Item { Path = file.FullName, Entry = entry });
                    }
                }
                catch (Exception e)
                {
                    if (!(e is IOException || e is UnauthorizedAccessException || e is System.Security.SecurityException)) throw;
                    complete = false;
                    log.Problem("pasta " + current.FullName, "Não foi possível ler a pasta " + current.FullName + ": " + e.Message.Trim());
                    if (isRoot) return null;
                    continue;
                }
                finally
                {
                    isRoot = false;
                }
                log.Resolved("pasta " + current.FullName, "A pasta " + current.FullName + " voltou a abrir.");
            }

            // Esquece os arquivos que saíram da pasta, mas não quando parte dela não pôde ser lida.
            if (complete)
                foreach (string path in index.Entries.Keys.Where(p => !seen.Contains(p)).ToList()) index.Entries.Remove(path);
            pending.Sort((a, b) => a.Entry.ModifiedTicks.CompareTo(b.Entry.ModifiedTicks));
            return pending;
        }

        private void ProcessChunk(List<Item> chunk)
        {
            foreach (Item item in chunk)
            {
                stop.ThrowIfCancellationRequested();
                if (item.Entry.Hash == null) ReadFile(item);
            }

            // Cópias do mesmo arquivo são enviadas uma vez só.
            Dictionary<string, List<Item>> byHash = chunk.Where(i => i.Entry.Hash != null)
                .GroupBy(i => i.Entry.Hash).ToDictionary(g => g.Key, g => g.ToList());
            if (byHash.Count == 0) return;
            foreach (string hash in api.KnownHashes(byHash.Keys.ToList()))
            {
                List<Item> known;
                if (!byHash.TryGetValue(hash, out known)) continue;
                foreach (Item item in known) MarkDone(item.Entry);
                byHash.Remove(hash);
            }
            if (byHash.Count == 0) return;

            string batchId = api.StartBatch(byHash.Count);
            var totals = new ConcurrentDictionary<string, int>();
            int failures = 0;
            Exception fatal = null;
            // Uma falha que atinge todos os arquivos (chave recusada, painel fora) interrompe o lote.
            using (var abort = CancellationTokenSource.CreateLinkedTokenSource(stop))
            {
                var options = new ParallelOptions { MaxDegreeOfParallelism = ParallelUploads, CancellationToken = abort.Token };
                try
                {
                    Parallel.ForEach(Partitioner.Create(byHash.Values, EnumerablePartitionerOptions.NoBuffering), options, copies =>
                    {
                        try
                        {
                            string status = Upload(batchId, copies);
                            totals.AddOrUpdate(status, 1, (k, n) => n + 1);
                        }
                        catch (ApiException e)
                        {
                            totals.AddOrUpdate("não enviado", 1, (k, n) => n + 1);
                            if (e.IsTransient && Interlocked.Increment(ref failures) < MaxFailuresPerChunk) return;
                            Interlocked.CompareExchange(ref fatal, e, null);
                            abort.Cancel();
                        }
                    });
                }
                catch (OperationCanceledException)
                {
                    stop.ThrowIfCancellationRequested();
                }
                catch (AggregateException)
                {
                    stop.ThrowIfCancellationRequested();
                    throw;
                }
            }

            log.Write("Lote de " + byHash.Count + " arquivo(s): " + string.Join(", ", totals.OrderBy(t => t.Key).Select(t => t.Value + " " + Label(t.Key))) + ".");
            try
            {
                api.FinishBatch(batchId, byHash.Count);
            }
            catch (ApiException)
            {
                // O painel fecha sozinho um lote que ficou aberto.
                if (fatal == null) throw;
            }
            if (fatal != null) throw fatal;
        }

        /// <summary>Envia um conteúdo e marca todas as cópias dele com o resultado.</summary>
        private string Upload(string batchId, List<Item> copies)
        {
            Item item = copies[0];
            string expected = item.Entry.Hash;
            byte[] content = ReadFile(item);
            // Mudou entre a leitura e o envio: fica para a próxima varredura.
            if (content == null || item.Entry.Hash != expected) return "adiado";

            IngestResult result;
            try
            {
                result = api.Ingest(batchId, Path.GetFileName(item.Path), expected, content);
            }
            catch (ApiException e)
            {
                if (e.Status == 400 || e.Status == 413)
                {
                    log.Write("Recusado pelo painel: " + item.Path + ". " + e.Message);
                    foreach (Item copy in copies) MarkRefused(copy.Entry);
                    return "error";
                }
                if (e.IsTransient) foreach (Item copy in copies) PostponeAfterFailure(copy.Entry);
                throw;
            }

            if (result.Status == "error")
            {
                log.Write("Com erro: " + item.Path + ". " + result.Reason);
                foreach (Item copy in copies) MarkRefused(copy.Entry);
            }
            else
            {
                if (result.Status == "rejected") log.Write("Rejeitado: " + item.Path + ". " + result.Reason);
                foreach (Item copy in copies) MarkDone(copy.Entry);
            }
            return result.Status;
        }

        /// <summary>Lê o arquivo e atualiza o hash. Devolve nulo, sem hash, se ele não puder ser usado agora.</summary>
        private byte[] ReadFile(Item item)
        {
            FileEntry entry = item.Entry;
            entry.Hash = null;
            if (entry.Size > MaxBytes)
            {
                log.Problem("arquivo " + item.Path, "Ignorado, maior que 5 MB: " + item.Path);
                return null;
            }
            try
            {
                byte[] content;
                // Se outro programa estiver gravando, a abertura falha e o arquivo fica para depois.
                using (var stream = new FileStream(item.Path, FileMode.Open, FileAccess.Read, FileShare.Read))
                {
                    // O arquivo pode ter crescido desde a listagem.
                    if (stream.Length != entry.Size) return null;
                    content = new byte[stream.Length];
                    int read = 0, n;
                    while (read < content.Length && (n = stream.Read(content, read, content.Length - read)) > 0) read += n;
                    if (read != content.Length) return null;
                }
                using (SHA256 sha = SHA256.Create())
                    entry.Hash = BitConverter.ToString(sha.ComputeHash(content)).Replace("-", "").ToLowerInvariant();
                log.Resolved("arquivo " + item.Path, "Arquivo liberado: " + item.Path);
                return content;
            }
            catch (FileNotFoundException) { return null; }
            catch (DirectoryNotFoundException) { return null; }
            catch (IOException e)
            {
                log.Problem("arquivo " + item.Path, "Arquivo em uso ou ilegível, tento de novo depois: " + item.Path + ". " + e.Message.Trim());
                return null;
            }
            catch (UnauthorizedAccessException)
            {
                log.Problem("arquivo " + item.Path, "Sem permissão para ler: " + item.Path);
                return null;
            }
        }

        private static void MarkDone(FileEntry entry)
        {
            entry.Done = true;
            entry.FailedTicks = 0;
            entry.Failures = 0;
        }

        private static void MarkRefused(FileEntry entry)
        {
            entry.FailedTicks = DateTime.UtcNow.Ticks;
        }

        /// <summary>Espera cada vez mais (até 1 hora) para reenviar um arquivo que não passou.</summary>
        private static void PostponeAfterFailure(FileEntry entry)
        {
            entry.Failures = Math.Min(entry.Failures + 1, 6);
            entry.NextTryUtc = DateTime.UtcNow.AddMinutes(Math.Min(60, 1 << entry.Failures));
        }

        private static string Label(string status)
        {
            switch (status)
            {
                case "imported": return "importado(s)";
                case "duplicate": return "duplicado(s)";
                case "rejected": return "rejeitado(s)";
                case "error": return "com erro";
                default: return status + "(s)";
            }
        }
    }
}
