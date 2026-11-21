using System.Text.Json;
using Microsoft.Win32;

namespace FolioManager;

internal sealed class ManagerSettings
{
    private static readonly string LocalAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    // Keep the installed EXE, settings, and logs together in one per-user folder.
    private static readonly string SettingsDirectory = Path.Combine(LocalAppData, "Programs", "Folio Manager");
    private static readonly string SettingsFile = Path.Combine(SettingsDirectory, "settings.json");
    private static readonly string LegacySettingsFile = Path.Combine(LocalAppData, "FolioManager", "settings.json");
    private static readonly object LogLock = new();
    public static string LogPath => Path.Combine(SettingsDirectory, "logs", "manager.log");

    public string ProjectRoot { get; set; } = "";
    public string ManagerToken { get; set; } = "";
    public bool StartWithWindows { get; set; } = true;
    public bool AutoStartFolio { get; set; } = true;

    public static ManagerSettings Load()
    {
        try
        {
            if (File.Exists(SettingsFile))
            {
                var loaded = JsonSerializer.Deserialize<ManagerSettings>(File.ReadAllText(SettingsFile));
                if (loaded is not null)
                    return loaded;
            }

            // Preserve settings and the per-installation token from earlier builds,
            // which stored configuration under %LOCALAPPDATA%\FolioManager.
            if (File.Exists(LegacySettingsFile))
            {
                var legacy = JsonSerializer.Deserialize<ManagerSettings>(File.ReadAllText(LegacySettingsFile));
                if (legacy is not null)
                {
                    legacy.Save();
                    Log("Migrated Folio Manager settings from the previous per-user settings folder.");
                    return legacy;
                }
            }
        }
        catch (Exception exception)
        {
            Log($"Could not read settings: {exception.Message}");
        }

        return new ManagerSettings();
    }

    public void Save()
    {
        Directory.CreateDirectory(SettingsDirectory);
        var temporary = SettingsFile + ".tmp";
        File.WriteAllText(temporary, JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true }));
        File.Move(temporary, SettingsFile, overwrite: true);
    }

    public static void Log(string message)
    {
        lock (LogLock)
        {
            try
            {
                var directory = Path.GetDirectoryName(LogPath)!;
                Directory.CreateDirectory(directory);
                if (File.Exists(LogPath) && new FileInfo(LogPath).Length > 2 * 1024 * 1024)
                {
                    var previous = LogPath + ".1";
                    if (File.Exists(previous))
                        File.Delete(previous);
                    File.Move(LogPath, previous);
                }

                File.AppendAllText(LogPath, $"[{DateTimeOffset.Now:yyyy-MM-dd HH:mm:ss zzz}] {message}{Environment.NewLine}");
            }
            catch
            {
                // Logging must never prevent the tray manager from operating.
            }
        }
    }
}

internal static class ProjectFolder
{
    public static bool IsValid(string? path)
    {
        if (string.IsNullOrWhiteSpace(path))
            return false;

        return Directory.Exists(path)
            && File.Exists(Path.Combine(path, "Start.bat"))
            && File.Exists(Path.Combine(path, "server.js"))
            && File.Exists(Path.Combine(path, "package.json"))
            && (Directory.Exists(Path.Combine(path, ".git")) || File.Exists(Path.Combine(path, ".git")));
    }

    public static string? PromptForProjectRoot(string? initialPath = null)
    {
        MessageBox.Show(
            "Choose the local GitHub checkout of Local Design Library.\n\n" +
            "Select the folder that contains Start.bat, server.js, package.json and .git.",
            "Set up Folio Manager",
            MessageBoxButtons.OK,
            MessageBoxIcon.Information);

        using var dialog = new FolderBrowserDialog
        {
            Description = "Select your Local Design Library project folder",
            UseDescriptionForTitle = true,
            ShowNewFolderButton = false,
        };

        if (!string.IsNullOrWhiteSpace(initialPath) && Directory.Exists(initialPath))
            dialog.SelectedPath = initialPath;

        while (dialog.ShowDialog() == DialogResult.OK)
        {
            if (IsValid(dialog.SelectedPath))
                return Path.GetFullPath(dialog.SelectedPath);

            MessageBox.Show(
                "That folder does not look like the Folio project checkout. Select the folder containing Start.bat, server.js, package.json and .git.",
                "Folder not recognized",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning);
        }

        return null;
    }
}

internal static class StartupRegistration
{
    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string ValueName = "FolioManager";

    public static void Apply(bool enabled, string executablePath)
    {
        using var key = Registry.CurrentUser.CreateSubKey(RunKey, writable: true)
            ?? throw new InvalidOperationException("Windows could not open the current-user startup settings.");

        if (enabled)
            key.SetValue(ValueName, $"\"{executablePath}\"", RegistryValueKind.String);
        else
            key.DeleteValue(ValueName, throwOnMissingValue: false);
    }
}
