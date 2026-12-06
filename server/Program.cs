using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

namespace BumdesApp
{
    class Program
    {
        private static string _baseDir;
        private static string _publicDir;
        private static string _dataFile;
        private static readonly object _fileLock = new object();

        static void Main(string[] args)
        {
            int port = 8085;
            bool openBrowser = false;

            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--port" && i + 1 < args.Length)
                {
                    int parsed;
                    if (int.TryParse(args[i + 1], out parsed)) port = parsed;
                    i++;
                }
                else if (args[i] == "--open")
                {
                    openBrowser = true;
                }
            }

            _baseDir = AppDomain.CurrentDomain.BaseDirectory;
            _publicDir = Path.Combine(_baseDir, "public");
            if (!Directory.Exists(_publicDir))
            {
                string parent = Directory.GetParent(_baseDir.TrimEnd('\\')).FullName;
                if (Directory.Exists(Path.Combine(parent, "public")))
                {
                    _baseDir = parent;
                    _publicDir = Path.Combine(_baseDir, "public");
                }
            }

            string dataDir = Path.Combine(_baseDir, "data");
            if (!Directory.Exists(dataDir)) Directory.CreateDirectory(dataDir);
            _dataFile = Path.Combine(dataDir, "bumdes-data.json");

            TcpListener listener = new TcpListener(IPAddress.Loopback, port);
            listener.Start();

            string url = "http://127.0.0.1:" + port + "/";
            Console.WriteLine("==============================================");
            Console.WriteLine("  Aplikasi Pembukuan BUMDES CAHAYA MANDIRI");
            Console.WriteLine("  Berjalan di: " + url);
            Console.WriteLine("  Data disimpan di: " + _dataFile);
            Console.WriteLine("  Tekan Ctrl+C atau tutup jendela untuk keluar.");
            Console.WriteLine("==============================================");

            if (openBrowser)
            {
                try { Process.Start(url); } catch { }
            }

            while (true)
            {
                try
                {
                    TcpClient client = listener.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(delegate { HandleClient(client); });
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine("Listener error: " + ex.Message);
                }
            }
        }

        private static void HandleClient(TcpClient client)
        {
            using (client)
            {
                client.ReceiveTimeout = 15000;
                client.SendTimeout = 15000;
                NetworkStream stream = client.GetStream();

                try
                {
                    string method;
                    string rawPath;
                    Dictionary<string, string> headers;
                    byte[] bodyBytes;
                    if (!ReadHttpRequest(stream, out method, out rawPath, out headers, out bodyBytes))
                    {
                        return;
                    }

                    string path = rawPath.Split('?')[0];
                    if (path == "/api/health" && method == "GET")
                    {
                        SendJson(stream, 200, "{\"ok\":true}");
                        return;
                    }

                    if (path == "/api/data")
                    {
                        if (method == "GET")
                        {
                            string json = null;
                            lock (_fileLock)
                            {
                                if (File.Exists(_dataFile))
                                {
                                    json = File.ReadAllText(_dataFile, Encoding.UTF8);
                                }
                            }
                            if (string.IsNullOrEmpty(json))
                            {
                                SendJson(stream, 200, "{\"empty\":true}");
                            }
                            else
                            {
                                SendJson(stream, 200, json);
                            }
                            return;
                        }
                        if (method == "POST")
                        {
                            string body = Encoding.UTF8.GetString(bodyBytes);
                            if (string.IsNullOrWhiteSpace(body) || (!body.TrimStart().StartsWith("{") && !body.TrimStart().StartsWith("[")))
                            {
                                SendJson(stream, 400, "{\"error\":\"Format JSON tidak valid\"}");
                                return;
                            }
                            lock (_fileLock)
                            {
                                string tmp = _dataFile + ".tmp";
                                File.WriteAllText(tmp, body, new UTF8Encoding(false));
                                if (File.Exists(_dataFile))
                                {
                                    File.Replace(tmp, _dataFile, _dataFile + ".bak", true);
                                }
                                else
                                {
                                    File.Move(tmp, _dataFile);
                                }
                            }
                            SendJson(stream, 200, "{\"ok\":true}");
                            return;
                        }
                    }

                    if (method != "GET" && method != "HEAD")
                    {
                        SendText(stream, 405, "Method Not Allowed");
                        return;
                    }

                    ServeStatic(stream, path, method == "HEAD");
                }
                catch
                {
                    // Ignore closed sockets
                }
            }
        }

        private static bool ReadHttpRequest(NetworkStream stream, out string method, out string path, out Dictionary<string, string> headers, out byte[] body)
        {
            method = "";
            path = "/";
            headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            body = new byte[0];

            MemoryStream headerBuf = new MemoryStream();
            byte[] b = new byte[1];
            int matchCount = 0;
            while (headerBuf.Length < 65536)
            {
                int read = stream.Read(b, 0, 1);
                if (read <= 0) return false;
                headerBuf.WriteByte(b[0]);
                if ((matchCount == 0 && b[0] == '\r') ||
                    (matchCount == 1 && b[0] == '\n') ||
                    (matchCount == 2 && b[0] == '\r') ||
                    (matchCount == 3 && b[0] == '\n'))
                {
                    matchCount++;
                    if (matchCount == 4) break;
                }
                else
                {
                    matchCount = (b[0] == '\r') ? 1 : 0;
                }
            }

            string headerText = Encoding.ASCII.GetString(headerBuf.ToArray());
            string[] lines = headerText.Split(new string[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries);
            if (lines.Length == 0) return false;

            string[] reqLine = lines[0].Split(' ');
            if (reqLine.Length < 2) return false;
            method = reqLine[0].ToUpperInvariant();
            path = Uri.UnescapeDataString(reqLine[1]);

            for (int i = 1; i < lines.Length; i++)
            {
                int idx = lines[i].IndexOf(':');
                if (idx > 0)
                {
                    string k = lines[i].Substring(0, idx).Trim();
                    string v = lines[i].Substring(idx + 1).Trim();
                    headers[k] = v;
                }
            }

            string clStr;
            int contentLength = 0;
            if (headers.TryGetValue("Content-Length", out clStr))
            {
                int.TryParse(clStr, out contentLength);
            }

            if (contentLength > 0 && contentLength < 25 * 1024 * 1024)
            {
                body = new byte[contentLength];
                int totalRead = 0;
                while (totalRead < contentLength)
                {
                    int n = stream.Read(body, totalRead, contentLength - totalRead);
                    if (n <= 0) break;
                    totalRead += n;
                }
            }
            return true;
        }

        private static void ServeStatic(NetworkStream stream, string path, bool headOnly)
        {
            if (path == "/" || string.IsNullOrEmpty(path)) path = "/index.html";
            string rel = path.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
            string full = Path.GetFullPath(Path.Combine(_publicDir, rel));
            string pubFull = Path.GetFullPath(_publicDir);

            if (!full.StartsWith(pubFull, StringComparison.OrdinalIgnoreCase) || !File.Exists(full))
            {
                SendText(stream, 404, "File tidak ditemukan");
                return;
            }

            string ext = Path.GetExtension(full).ToLowerInvariant();
            string contentType = "application/octet-stream";
            if (ext == ".html") contentType = "text/html; charset=utf-8";
            else if (ext == ".css") contentType = "text/css; charset=utf-8";
            else if (ext == ".js") contentType = "application/javascript; charset=utf-8";
            else if (ext == ".json") contentType = "application/json; charset=utf-8";
            else if (ext == ".svg") contentType = "image/svg+xml";
            else if (ext == ".png") contentType = "image/png";
            else if (ext == ".jpg" || ext == ".jpeg") contentType = "image/jpeg";

            byte[] data = File.ReadAllBytes(full);
            SendBytes(stream, 200, contentType, headOnly ? new byte[0] : data, data.Length);
        }

        private static void SendJson(NetworkStream stream, int status, string json)
        {
            byte[] data = Encoding.UTF8.GetBytes(json);
            SendBytes(stream, status, "application/json; charset=utf-8", data, data.Length);
        }

        private static void SendText(NetworkStream stream, int status, string text)
        {
            byte[] data = Encoding.UTF8.GetBytes(text);
            SendBytes(stream, status, "text/plain; charset=utf-8", data, data.Length);
        }

        private static void SendBytes(NetworkStream stream, int status, string contentType, byte[] body, int contentLength)
        {
            string statusText = status == 200 ? "OK" : (status == 400 ? "Bad Request" : (status == 404 ? "Not Found" : "Error"));
            StringBuilder sb = new StringBuilder();
            sb.Append("HTTP/1.1 ").Append(status).Append(' ').Append(statusText).Append("\r\n");
            sb.Append("Content-Type: ").Append(contentType).Append("\r\n");
            sb.Append("Content-Length: ").Append(contentLength).Append("\r\n");
            sb.Append("Cache-Control: no-store\r\n");
            sb.Append("Connection: close\r\n\r\n");
            byte[] head = Encoding.ASCII.GetBytes(sb.ToString());
            stream.Write(head, 0, head.Length);
            if (body.Length > 0)
            {
                stream.Write(body, 0, body.Length);
            }
            stream.Flush();
        }
    }
}
