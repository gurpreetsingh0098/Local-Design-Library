using System.Diagnostics;
using System.Drawing;
using System.Security.Cryptography;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace FolioManager;

internal static class Program
{
    private const string MutexName = @"Local\FolioManagerTray";
    private static readonly string InstallDirectory = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "Programs",
        "Folio Manager");
    private static readonly string InstalledExecutable = Path.Combine(InstallDirectory, "FolioManager.exe");

    [STAThread]
    private static void Main()
    {
        ApplicationConfiguration.Initialize();

        try
        {
            // Refuse to replace the installed executable while another tray
            // manager instance is still running from that install location.
            using (var mutexProbe = new Mutex(initiallyOwned: true, MutexName, out bool noExistingManager))
            {
                if (!noExistingManager)
                {
                    MessageBox.Show(
                        "Folio Manager is already running. Right-click its existing tray icon, choose Exit, then run this updated EXE again.",
                        "Folio Manager is already running",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Information);
                    return;
                }

                mutexProbe.ReleaseMutex();
            }

            if (!EnsureInstalled())
                return;

            using var mutex = new Mutex(initiallyOwned: true, MutexName, out bool createdNew);
            if (!createdNew)
            {
                MessageBox.Show(
                    "Another Folio Manager instance started during installation. Close it and launch Folio Manager again.",
                    "Folio Manager is already running",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information);
                return;
            }

            var settings = ManagerSettings.Load();
            if (!ProjectFolder.IsValid(settings.ProjectRoot))
            {
                var selected = ProjectFolder.PromptForProjectRoot();
                if (string.IsNullOrWhiteSpace(selected))
                    return;

                settings.ProjectRoot = selected;
            }

            if (string.IsNullOrWhiteSpace(settings.ManagerToken))
                settings.ManagerToken = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));

            settings.Save();
            StartupRegistration.Apply(settings.StartWithWindows, InstalledExecutable);

            Application.Run(new TrayApplicationContext(settings));
        }
        catch (Exception exception)
        {
            ManagerSettings.Log($"Fatal manager error: {exception}");
            MessageBox.Show(
                $"Folio Manager could not start.\n\n{exception.Message}\n\nLog: {ManagerSettings.LogPath}",
                "Folio Manager",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
        }
    }

    private static bool EnsureInstalled()
    {
        var currentExecutable = Environment.ProcessPath;
        if (string.IsNullOrWhiteSpace(currentExecutable))
            throw new InvalidOperationException("Windows could not determine the Folio Manager executable path.");

        Directory.CreateDirectory(InstallDirectory);

        if (Path.GetFullPath(currentExecutable).Equals(
                Path.GetFullPath(InstalledExecutable),
                StringComparison.OrdinalIgnoreCase))
            return true;

        // Replace an existing older per-user install when a newer EXE is
        // launched from Downloads or another folder.
        if (!File.Exists(InstalledExecutable) || !FilesAreIdentical(currentExecutable, InstalledExecutable))
        {
            var stagedExecutable = InstalledExecutable + ".new";
            try
            {
                File.Copy(currentExecutable, stagedExecutable, overwrite: true);
                File.Move(stagedExecutable, InstalledExecutable, overwrite: true);

                if (!File.Exists(InstalledExecutable) || !FilesAreIdentical(currentExecutable, InstalledExecutable))
                    throw new IOException("The installed executable did not match the downloaded executable after replacement.");

                ManagerSettings.Log($"Installed or upgraded Folio Manager: {InstalledExecutable}");
            }
            catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
            {
                throw new InvalidOperationException(
                    "Windows could not replace the installed Folio Manager. Make sure the previous Folio Manager is fully exited from the system tray, then run this updated EXE again.",
                    exception);
            }
            finally
            {
                try
                {
                    if (File.Exists(stagedExecutable))
                        File.Delete(stagedExecutable);
                }
                catch { }
            }
        }
        else
        {
            ManagerSettings.Log($"The per-user Folio Manager installation is already current: {InstalledExecutable}");
        }

        Process.Start(new ProcessStartInfo
        {
            FileName = InstalledExecutable,
            UseShellExecute = true,
            WorkingDirectory = InstallDirectory,
        });

        return false;
    }

    private static bool FilesAreIdentical(string firstPath, string secondPath)
    {
        using var first = File.OpenRead(firstPath);
        using var second = File.OpenRead(secondPath);
        if (first.Length != second.Length)
            return false;

        var firstHash = SHA256.HashData(first);
        var secondHash = SHA256.HashData(second);
        return CryptographicOperations.FixedTimeEquals(firstHash, secondHash);
    }
}

internal sealed class TrayApplicationContext : ApplicationContext
{
    private readonly ManagerSettings _settings;
    private readonly FolioController _controller;
    private readonly GitUpdater _updater;
    private readonly NotifyIcon _tray;
    private readonly Icon _trayIcon;
    private readonly ToolStripMenuItem _statusItem;
    private readonly ToolStripMenuItem _openItem;
    private readonly ToolStripMenuItem _startItem;
    private readonly ToolStripMenuItem _stopItem;
    private readonly ToolStripMenuItem _restartItem;
    private readonly ToolStripMenuItem _updateItem;
    private readonly ToolStripMenuItem _autoStartItem;
    private readonly ToolStripMenuItem _launchAtSignInItem;
    private readonly System.Windows.Forms.Timer _statusTimer;
    private bool _busy;
    private bool _exiting;

    public TrayApplicationContext(ManagerSettings settings)
    {
        _settings = settings;
        _controller = new FolioController(settings);
        _updater = new GitUpdater(settings, _controller);

        _statusItem = new ToolStripMenuItem("Checking Folio status…") { Enabled = false };
        _openItem = new ToolStripMenuItem("Open Folio");
        _startItem = new ToolStripMenuItem("Start Folio");
        _stopItem = new ToolStripMenuItem("Stop Folio");
        _restartItem = new ToolStripMenuItem("Restart Folio");
        _updateItem = new ToolStripMenuItem("Update from GitHub");
        _autoStartItem = new ToolStripMenuItem("Start Folio automatically") { CheckOnClick = true };
        _launchAtSignInItem = new ToolStripMenuItem("Launch Manager at Windows sign-in") { CheckOnClick = true };

        var menu = new ContextMenuStrip();
        menu.Items.Add(_statusItem);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(_openItem);
        menu.Items.Add(_startItem);
        menu.Items.Add(_stopItem);
        menu.Items.Add(_restartItem);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(_updateItem);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(new ToolStripMenuItem("View logs", null, (_, _) => OpenLogs()));
        menu.Items.Add(new ToolStripMenuItem("Change project folder…", null, (_, _) => ChangeProjectFolder()));
        menu.Items.Add(_autoStartItem);
        menu.Items.Add(_launchAtSignInItem);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(new ToolStripMenuItem("Exit (stop Folio)", null, async (_, _) => await ExitAsync()));

        _trayIcon = LoadFolioIcon();
        _tray = new NotifyIcon
        {
            Icon = _trayIcon,
            Text = "Folio Manager - Starting",
            Visible = true,
            ContextMenuStrip = menu,
        };
        _tray.DoubleClick += async (_, _) => await OpenFolioAsync();

        _openItem.Click += async (_, _) => await OpenFolioAsync();
        _startItem.Click += async (_, _) => await RunActionAsync(() => _controller.StartAsync(), "Folio started.");
        _stopItem.Click += async (_, _) => await StopFolioAsync();
        _restartItem.Click += async (_, _) => await RestartFolioAsync();
        _updateItem.Click += async (_, _) => await UpdateFolioAsync();

        _autoStartItem.Checked = _settings.AutoStartFolio;
        _autoStartItem.CheckedChanged += (_, _) =>
        {
            _settings.AutoStartFolio = _autoStartItem.Checked;
            _settings.Save();
        };

        _launchAtSignInItem.Checked = _settings.StartWithWindows;
        _launchAtSignInItem.CheckedChanged += LaunchAtSignInChanged;

        _controller.LogMessage += ManagerSettings.Log;
        _statusTimer = new System.Windows.Forms.Timer { Interval = 4000 };
        _statusTimer.Tick += async (_, _) => await RefreshStatusAsync();
        _statusTimer.Start();

        _ = RefreshStatusAsync();
        if (_settings.AutoStartFolio)
            _ = RunActionAsync(() => _controller.StartAsync(), "Folio started.", showNotification: false);
    }

    private void LaunchAtSignInChanged(object? sender, EventArgs e)
    {
        var requested = _launchAtSignInItem.Checked;
        try
        {
            StartupRegistration.Apply(requested, Environment.ProcessPath ?? string.Empty);
            _settings.StartWithWindows = requested;
            _settings.Save();
        }
        catch (Exception exception)
        {
            ManagerSettings.Log($"Could not update Windows startup setting: {exception.Message}");
            _launchAtSignInItem.CheckedChanged -= LaunchAtSignInChanged;
            _launchAtSignInItem.Checked = !requested;
            _launchAtSignInItem.CheckedChanged += LaunchAtSignInChanged;
            MessageBox.Show(exception.Message, "Folio Manager", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private async Task RunActionAsync(Func<Task<OperationResult>> action, string successMessage, bool showNotification = true)
    {
        if (_busy || _exiting)
            return;

        _busy = true;
        UpdateMenuForBusyState();
        try
        {
            var result = await action();
            if (!result.Success)
            {
                Notify(result.Message, ToolTipIcon.Warning);
                ManagerSettings.Log(result.Message);
            }
            else if (showNotification && !string.IsNullOrWhiteSpace(successMessage))
            {
                Notify(result.Message == "Already running." ? result.Message : successMessage, ToolTipIcon.Info);
            }
        }
        catch (Exception exception)
        {
            ManagerSettings.Log($"Manager action failed: {exception}");
            Notify(exception.Message, ToolTipIcon.Error);
        }
        finally
        {
            _busy = false;
            await RefreshStatusAsync();
        }
    }

    private async Task OpenFolioAsync()
    {
        if (_busy || _exiting)
            return;

        var status = await _controller.GetStatusAsync();
        if (!status.Running)
        {
            var start = await RunActionAsyncResult(() => _controller.StartAsync());
            if (!start.Success)
                return;
        }
        else if (!status.Managed)
        {
            Notify("Folio is running outside Folio Manager. Stop the other launcher before managing it here.", ToolTipIcon.Warning);
        }

        try
        {
            Process.Start(new ProcessStartInfo(_controller.BaseUrl) { UseShellExecute = true });
        }
        catch (Exception exception)
        {
            Notify($"Could not open the browser: {exception.Message}", ToolTipIcon.Error);
        }
    }

    private async Task StopFolioAsync()
    {
        var confirm = MessageBox.Show(
            "Stop the Folio website server? MariaDB will remain running so the local database stays available.",
            "Stop Folio",
            MessageBoxButtons.YesNo,
            MessageBoxIcon.Question);

        if (confirm != DialogResult.Yes)
            return;

        await RunActionAsync(() => _controller.StopAsync(), "Folio stopped.");
    }

    private async Task RestartFolioAsync()
    {
        if (_busy || _exiting)
            return;

        await RunActionAsync(async () =>
        {
            var stop = await _controller.StopAsync();
            if (!stop.Success)
                return stop;

            return await _controller.StartAsync();
        }, "Folio restarted.");
    }

    private async Task UpdateFolioAsync()
    {
        if (_busy || _exiting)
            return;

        var confirm = MessageBox.Show(
            "Folio Manager will update the local checkout from origin/main.\n\n" +
            "The website will be stopped during the update. Updates are refused when the " +
            "local Git branch is not main or when there are local source-code changes.\n\n" +
            "Continue?",
            "Update Folio from GitHub",
            MessageBoxButtons.YesNo,
            MessageBoxIcon.Question);

        if (confirm != DialogResult.Yes)
            return;

        _busy = true;
        UpdateMenuForBusyState();
        try
        {
            var result = await _updater.UpdateAsync();
            Notify(result.Message, result.Success ? ToolTipIcon.Info : ToolTipIcon.Warning);
        }
        catch (Exception exception)
        {
            ManagerSettings.Log($"Update failed: {exception}");
            Notify($"Update failed: {exception.Message}. See manager logs.", ToolTipIcon.Error);
        }
        finally
        {
            _busy = false;
            await RefreshStatusAsync();
        }
    }

    private async Task<OperationResult> RunActionAsyncResult(Func<Task<OperationResult>> action)
    {
        _busy = true;
        UpdateMenuForBusyState();
        try
        {
            var result = await action();
            if (!result.Success)
                Notify(result.Message, ToolTipIcon.Warning);
            return result;
        }
        finally
        {
            _busy = false;
            await RefreshStatusAsync();
        }
    }

    private async Task RefreshStatusAsync()
    {
        if (_busy || _exiting)
            return;

        try
        {
            var status = await _controller.GetStatusAsync();
            if (!status.Running)
            {
                _statusItem.Text = "Folio: Stopped";
                _tray.Text = "Folio Manager - Stopped";
            }
            else if (status.Managed)
            {
                _statusItem.Text = "Folio: Running";
                _tray.Text = "Folio Manager - Running";
            }
            else
            {
                _statusItem.Text = "Folio: Running (external launcher)";
                _tray.Text = "Folio Manager - External server";
            }

            _openItem.Enabled = !_busy;
            _startItem.Enabled = !_busy && !status.Running;
            _stopItem.Enabled = !_busy && status.Running && status.Managed;
            _restartItem.Enabled = !_busy && status.Running && status.Managed;
            _updateItem.Enabled = !_busy && (!status.Running || status.Managed);
        }
        catch (Exception exception)
        {
            _statusItem.Text = "Folio: Status unavailable";
            _tray.Text = "Folio Manager - Status unavailable";
            ManagerSettings.Log($"Status check failed: {exception.Message}");
        }
    }

    private void UpdateMenuForBusyState()
    {
        _statusItem.Text = _busy ? "Folio: Working…" : "Folio: Checking…";
        _openItem.Enabled = !_busy;
        _startItem.Enabled = !_busy;
        _stopItem.Enabled = !_busy;
        _restartItem.Enabled = !_busy;
        _updateItem.Enabled = !_busy;
    }

    private void ChangeProjectFolder()
    {
        var selected = ProjectFolder.PromptForProjectRoot(_settings.ProjectRoot);
        if (string.IsNullOrWhiteSpace(selected))
            return;

        if (selected.Equals(_settings.ProjectRoot, StringComparison.OrdinalIgnoreCase))
            return;

        _settings.ProjectRoot = selected;
        _settings.Save();
        Notify("Folio project folder updated. Restart Folio Manager to use the new folder.", ToolTipIcon.Info);
    }

    private void OpenLogs()
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(ManagerSettings.LogPath)!);
            if (!File.Exists(ManagerSettings.LogPath))
                File.WriteAllText(ManagerSettings.LogPath, "Folio Manager log\r\n");
            Process.Start(new ProcessStartInfo("notepad.exe", $"\"{ManagerSettings.LogPath}\"")
            {
                UseShellExecute = false,
            });
        }
        catch (Exception exception)
        {
            Notify($"Could not open logs: {exception.Message}", ToolTipIcon.Error);
        }
    }

    private async Task ExitAsync()
    {
        if (_exiting)
            return;

        var confirm = MessageBox.Show(
            "Exit Folio Manager and stop the Folio website server? MariaDB will remain running.",
            "Exit Folio Manager",
            MessageBoxButtons.YesNo,
            MessageBoxIcon.Question);

        if (confirm != DialogResult.Yes)
            return;

        _exiting = true;
        _statusTimer.Stop();
        try
        {
            var status = await _controller.GetStatusAsync();
            if (status.Running && status.Managed)
            {
                var stop = await _controller.StopAsync();
                if (!stop.Success)
                {
                    _exiting = false;
                    _statusTimer.Start();
                    Notify(stop.Message, ToolTipIcon.Warning);
                    return;
                }
            }
            else if (status.Running && !status.Managed)
            {
                _exiting = false;
                _statusTimer.Start();
                Notify("Folio is running outside Folio Manager. Stop it using its original launcher first.", ToolTipIcon.Warning);
                return;
            }
            else if (_controller.LauncherAlive)
            {
                var stop = await _controller.StopAsync();
                if (!stop.Success)
                {
                    _exiting = false;
                    _statusTimer.Start();
                    Notify(stop.Message, ToolTipIcon.Warning);
                    return;
                }
            }
        }
        finally
        {
            if (!_exiting)
                await RefreshStatusAsync();
        }

        ExitThread();
    }

    private void Notify(string message, ToolTipIcon icon)
    {
        var safe = message.Length > 220 ? message[..220] : message;
        _tray.ShowBalloonTip(3500, "Folio Manager", safe, icon);
    }

    protected override void ExitThreadCore()
    {
        _statusTimer.Stop();
        _tray.Visible = false;
        _tray.Dispose();
        _trayIcon.Dispose();
        _controller.Dispose();
        base.ExitThreadCore();
    }

    private static Icon LoadFolioIcon()
    {
        try
        {
            using var bitmap = new Bitmap(32, 32);
            using (var graphics = Graphics.FromImage(bitmap))
            using (var light = new SolidBrush(Color.FromArgb(106, 212, 248)))
            using (var medium = new SolidBrush(Color.FromArgb(7, 155, 224)))
            using (var dark = new SolidBrush(Color.FromArgb(6, 74, 136)))
            {
                graphics.SmoothingMode = SmoothingMode.AntiAlias;
                graphics.Clear(Color.Transparent);
                graphics.FillPolygon(dark, [new Point(16, 13), new Point(30, 21), new Point(16, 29), new Point(2, 21)]);
                graphics.FillPolygon(medium, [new Point(16, 7), new Point(30, 15), new Point(16, 23), new Point(2, 15)]);
                graphics.FillPolygon(light, [new Point(16, 1), new Point(30, 9), new Point(16, 17), new Point(2, 9)]);
            }

            var handle = bitmap.GetHicon();
            try
            {
                using var borrowedIcon = Icon.FromHandle(handle);
                return (Icon)borrowedIcon.Clone();
            }
            finally
            {
                DestroyIcon(handle);
            }
        }
        catch
        {
            return (Icon)SystemIcons.Application.Clone();
        }
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool DestroyIcon(IntPtr handle);

}
