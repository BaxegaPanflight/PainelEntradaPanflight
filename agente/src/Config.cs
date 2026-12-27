using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;

namespace NfeLocalAgent
{
    /// <summary>Endereço do painel e chave do agente. A pasta e o intervalo vêm sempre do painel.</summary>
    internal sealed class Config
    {
        private const string FileName = "agente.ini";
        private const string KeyFileName = "chave.bin";

        public Uri Url;
        /// <summary>Proxy da empresa. Vazio usa o que estiver configurado no Windows.</summary>
        public string Proxy;
        public string Key;

        public static Config Load(string dataDir)
        {
            string path = Path.Combine(dataDir, FileName);
            string keyPath = Path.Combine(dataDir, KeyFileName);
            if (!File.Exists(path) || !File.Exists(keyPath))
                throw new ConfigException("Agente não configurado. Execute o instalar.ps1.");

            var values = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (string line in File.ReadAllLines(path, Encoding.UTF8))
            {
                int eq = line.IndexOf('=');
                if (eq > 0 && !line.TrimStart().StartsWith("#")) values[line.Substring(0, eq).Trim()] = line.Substring(eq + 1).Trim();
            }
            string url, proxy;
            values.TryGetValue("url", out url);
            values.TryGetValue("proxy", out proxy);
            return new Config { Url = ParseUrl(url), Proxy = proxy, Key = ReadKey(keyPath) };
        }

        public static void Save(string dataDir, string url, string key)
        {
            Uri parsed = ParseUrl(url);
            key = (key ?? "").Trim();
            if (key.Length < 20) throw new ConfigException("Chave do agente inválida.");
            Directory.CreateDirectory(dataDir);
            string path = Path.Combine(dataDir, FileName);
            // Mantém um proxy já informado ao trocar a chave ou o endereço.
            string proxy = "";
            if (File.Exists(path))
                foreach (string line in File.ReadAllLines(path, Encoding.UTF8))
                    if (line.TrimStart().StartsWith("proxy", StringComparison.OrdinalIgnoreCase) && line.IndexOf('=') > 0)
                        proxy = line.Substring(line.IndexOf('=') + 1).Trim();

            // Cifrada pelo Windows: só pode ser lida neste computador. A pasta é restrita pelo instalador.
            byte[] secret = ProtectedData.Protect(Encoding.UTF8.GetBytes(key), null, DataProtectionScope.LocalMachine);
            File.WriteAllBytes(Path.Combine(dataDir, KeyFileName), secret);
            File.WriteAllText(path,
                "# Endereço das funções do painel (tela Agentes)\r\nurl=" + parsed.AbsoluteUri +
                "\r\n# Opcional, ex.: http://proxy:8080\r\nproxy=" + proxy + "\r\n", new UTF8Encoding(false));
        }

        private static string ReadKey(string path)
        {
            try
            {
                return Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(path), null, DataProtectionScope.LocalMachine));
            }
            catch (CryptographicException)
            {
                throw new ConfigException("A chave guardada não pôde ser lida neste computador. Execute o instalar.ps1 com -TrocarChave.");
            }
        }

        private static Uri ParseUrl(string value)
        {
            Uri url;
            // Sem HTTPS a chave trafegaria aberta; só o próprio computador é exceção, para testes.
            if (!Uri.TryCreate((value ?? "").Trim().TrimEnd('/') + "/", UriKind.Absolute, out url)
                || !(url.Scheme == "https" || (url.Scheme == "http" && url.IsLoopback)))
                throw new ConfigException("Endereço do painel inválido. Copie o endereço https da tela Agentes.");
            return url;
        }
    }

    internal sealed class ConfigException : Exception
    {
        public ConfigException(string message) : base(message) { }
    }
}
