using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Text.Json;

namespace FolioManager;

internal sealed record OperationResult(bool Success, string Message)
{
    public static OperationResult Ok(string message) => new(true, message);
    public static OperationResult Fail(string message) => new(false, message);
}

internal sealed record FolioStatus(bool Running, bool Managed, int ProcessId = 0, long UptimeSeconds = 0);

internal sealed class FolioController : IDisposable
{
    private const int StartupTimeoutSeconds = 240;
    private const int GracefulStopTimeoutSeconds = 15;
    private readonly ManagerSettings _settings;
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(3) };
    private Process? _launcher;
    private int? _activePort;
    private bool _disposed;

    public event Action<string>? LogMessage;

    public FolioController(ManagerSettings settings) => _settings = settings;

    public bool LauncherAlive => _launcher is { HasExited: false };
    public int Port => _activePort ?? ReadPort();
    public string BaseUrl => $"http://127.0.0.1:{Port}/";

    public async Task<FolioStatus> GetStatusAsync()
    {
        ThrowIfDisposed();
        try
        {
            using var request = CreateManagerRequest(HttpMethod.Get, "_folio-manager/status");
            using var response = await _http.SendAsync(request);
            if (response.IsSuccessStatusCode)
            {
                using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
                var root = document.RootElement;
                var running = root.TryGetProperty("running", out var runningElement) && runningElement.GetBoolean();
                var pid = root.TryGetProperty("pid", out var pidElement) ? pidElement.GetInt32() : 0;
                var uptime = root.TryGetProperty("uptimeSeconds", out var uptimeElement) ? uptimeElement.GetInt64() : 0;
                return new FolioStatus(running, running, pid, uptime);
            }
        }
        catch (Exception exception) when (exception is HttpRequestException or TaskCanceledException or JsonException or InvalidOperationException)
        {
            // Fall back to a local TCP check to distinguish stopped from externally launched.
        }

        var open = await IsPortOpenAsync(Port, TimeSpan.FromSeconds(1));
        return new FolioStatus(open, false);
    }

    public async Task<OperationResult> StartAsync()
    {
        ThrowIfDisposed();
        if (!ProjectFolder.IsValid(_settings.ProjectRoot))
            return OperationResult.Fail("The configured Folio project folder is unavailable. Use Change project folder to select the Git checkout.");

        var status = await GetStatusAsync();
        if (status.Running)
            return status.Managed
                ? OperationResult.Ok("Already running.")
                : OperationResult.Fail($"Port {Port} is already in use by another launcher or application. Stop that process before using Folio Manager.");

        if (_launcher is { HasExited: false })
            return OperationResult.Fail("Folio's launcher is already starting. Check the tray status and logs.");

        _activePort = ReadPort();
        _launcher?.Dispose();
        _launcher = null;

        _activePort = ReadPort();
        var startScript = Path.Combine(_settings.ProjectRoot, "Start.bat");
        var startInfo = new ProcessStartInfo
        {
            FileName = Environment.GetEnvironmentVariable("ComSpec") ?? "cmd.exe",
            Arguments = $"/d /c \"\"{startScript}\"\"",
            WorkingDirectory = _settings.ProjectRoot,
            UseShellExecute = false,
            CreateNoWindow = true,
            WindowStyle = ProcessWindowStyle.Hidden,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        startInfo.Environment["FOLIO_MANAGER"] = "1";
        startInfo.Environment["FOLIO_MANAGER_TOKEN"] = _settings.ManagerToken;
        startInfo.Environment["FOLIO_SUPERVISED"] = "1";
        startInfo.Environment["OPEN_BROWSER"] = "false";

        try
        {
            _launcher = new Process { StartInfo = startInfo, EnableRaisingEvents = true };
            _launcher.OutputDataReceived += (_, args) =>
            {
                if (!string.IsNullOrWhiteSpace(args.Data))
                    WriteFolioLog(args.Data);
            };
            _launcher.ErrorDataReceived += (_, args) =>
            {
                if (!string.IsNullOrWhiteSpace(args.Data))
                    WriteFolioLog($"ERROR: {args.Data}");
            };
            _launcher.Exited += (_, _) => LogMessage?.Invoke($"Folio launcher exited with code {_launcher?.ExitCode}.");

            if (!_launcher.Start())
                return OperationResult.Fail("Windows could not start the Folio launcher.");

            _launcher.BeginOutputReadLine();
            _launcher.BeginErrorReadLine();
            LogMessage?.Invoke($"Started Folio launcher (PID {_launcher.Id}) in {_settings.ProjectRoot}.");

            var deadline = DateTimeOffset.UtcNow.AddSeconds(StartupTimeoutSeconds);
            while (DateTimeOffset.UtcNow < deadline)
            {
                if (_launcher.HasExited)
                    return OperationResult.Fail($"Folio's launcher stopped before the website became ready (exit code {_launcher.ExitCode}). Open logs for details.");

                var current = await GetStatusAsync();
                if (current.Running && current.Managed)
                    return OperationResult.Ok("Folio is running.");

                await Task.Delay(1000);
            }

            await StopLauncherTreeAsync();
            return OperationResult.Fail($"Folio did not become ready within {StartupTimeoutSeconds} seconds. Check the manager logs.");
        }
        catch (Exception exception)
        {
            LogMessage?.Invoke($"Could not start Folio: {exception}");
            return OperationResult.Fail($"Could not start Folio: {exception.Message}");
        }
    }

    public async Task<OperationResult> StopAsync()
    {
        ThrowIfDisposed();
        var status = await GetStatusAsync();
        if (!status.Running)
        {
            if (_launcher is { HasExited: false })
                await StopLauncherTreeAsync();
            return OperationResult.Ok("Folio is already stopped.");
        }

        if (!status.Managed)
            return OperationResult.Fail("Folio is running outside Folio Manager. Stop it using the launcher that started it.");

        try
        {
            using var request = CreateManagerRequest(HttpMethod.Post, "_folio-manager/stop");
            using var response = await _http.SendAsync(request);
            if (!response.IsSuccessStatusCode && response.StatusCode != HttpStatusCode.Accepted)
                LogMessage?.Invoke($"Graceful stop returned HTTP {(int)response.StatusCode}.");
        }
        catch (Exception exception) when (exception is HttpRequestException or TaskCanceledException)
        {
            LogMessage?.Invoke($"Graceful stop request failed: {exception.Message}");
        }

        var deadline = DateTimeOffset.UtcNow.AddSeconds(GracefulStopTimeoutSeconds);
        while (DateTimeOffset.UtcNow < deadline)
        {
            var current = await GetStatusAsync();
            if (!current.Running)
            {
                await WaitForLauncherExitAsync(TimeSpan.FromSeconds(3));
                return OperationResult.Ok("Folio stopped. MariaDB remains running.");
            }
            await Task.Delay(500);
        }

        LogMessage?.Invoke("Graceful stop timed out; terminating the managed launcher process tree.");
        var killed = await StopLauncherTreeAsync();
        var finalStatus = await GetStatusAsync();
        return killed && !finalStatus.Running
            ? OperationResult.Ok("Folio was stopped. MariaDB remains running.")
            : OperationResult.Fail("Folio could not be stopped safely. Check the manager logs and Windows Task Manager.");
    }

    private HttpRequestMessage CreateManagerRequest(HttpMethod method, string path)
    {
        var request = new HttpRequestMessage(method, new Uri(new Uri(BaseUrl), path));
        request.Headers.Add("X-Folio-Manager-Token", _settings.ManagerToken);
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        return request;
    }

    private async Task<bool> StopLauncherTreeAsync()
    {
        var launcher = _launcher;
        if (launcher is null || launcher.HasExited)
            return true;

        try
        {
            using var killer = Process.Start(new ProcessStartInfo
            {
                FileName = "taskkill.exe",
                Arguments = $"/PID {launcher.Id} /T /F",
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden,
            });
            if (killer is not null)
                await killer.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(8));

            await WaitForLauncherExitAsync(TimeSpan.FromSeconds(3));
            return launcher.HasExited;
        }
        catch (Exception exception)
        {
            LogMessage?.Invoke($"taskkill fallback failed: {exception.Message}");
            try
            {
                if (!launcher.HasExited)
                    launcher.Kill(entireProcessTree: true);
                await WaitForLauncherExitAsync(TimeSpan.FromSeconds(5));
                return launcher.HasExited;
            }
            catch (Exception fallbackException)
            {
                LogMessage?.Invoke($"Process-tree fallback failed: {fallbackException.Message}");
                return false;
            }
        }
    }

    private async Task WaitForLauncherExitAsync(TimeSpan timeout)
    {
        if (_launcher is null || _launcher.HasExited)
            return;
        try { await _launcher.WaitForExitAsync().WaitAsync(timeout); }
        catch (TimeoutException) { }
    }

    private static async Task<bool> IsPortOpenAsync(int port, TimeSpan timeout)
    {
        using var client = new TcpClient();
        using var cancellation = new CancellationTokenSource(timeout);
        try
        {
            await client.ConnectAsync("127.0.0.1", port, cancellation.Token);
            return true;
        }
        catch (Exception exception) when (exception is SocketException or OperationCanceledException)
        {
            return false;
        }
    }

    private int ReadPort()
    {
        var envPath = Path.Combine(_settings.ProjectRoot, ".env");
        if (File.Exists(envPath))
        {
            foreach (var line in File.ReadLines(envPath))
            {
                var trimmed = line.Trim();
                if (trimmed.StartsWith("PORT=", StringComparison.OrdinalIgnoreCase)
                    && int.TryParse(trimmed[5..].Trim().Trim('"', '\''), out var port)
                    && port is > 0 and <= 65535)
                    return port;
            }
        }
        return 5057;
    }

    private void WriteFolioLog(string message) => LogMessage?.Invoke($"[Folio] {message}");

    private void ThrowIfDisposed() => ObjectDisposedException.ThrowIf(_disposed, this);

    public void Dispose()
    {
        if (_disposed)
            return;
        _disposed = true;
        _http.Dispose();
        _launcher?.Dispose();
    }
}
