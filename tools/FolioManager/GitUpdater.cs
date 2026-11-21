using System.Diagnostics;

namespace FolioManager;

internal sealed class GitUpdater
{
    private const string ExpectedRepository = "gurpreetsingh0098/Local-Design-Library";
    private readonly ManagerSettings _settings;
    private readonly FolioController _controller;

    public GitUpdater(ManagerSettings settings, FolioController controller)
    {
        _settings = settings;
        _controller = controller;
    }

    public async Task<OperationResult> UpdateAsync()
    {
        if (!ProjectFolder.IsValid(_settings.ProjectRoot))
            return OperationResult.Fail("The configured project folder is unavailable.");

        var root = _settings.ProjectRoot;
        var branch = await RunGitAsync(root, ["branch", "--show-current"]);
        if (!branch.Success)
            return OperationResult.Fail($"Git could not read the current branch: {branch.Output}");
        if (!string.Equals(branch.Output.Trim(), "main", StringComparison.Ordinal))
            return OperationResult.Fail($"Updates are only allowed from main. The current branch is '{branch.Output.Trim()}'. Switch to main with a clean working tree first.");

        var remote = await RunGitAsync(root, ["remote", "get-url", "origin"]);
        if (!remote.Success || !IsExpectedOrigin(remote.Output))
            return OperationResult.Fail("The origin remote does not match the configured private Folio GitHub repository. Update was refused.");

        var workingTree = await RunGitAsync(root, ["status", "--porcelain", "--untracked-files=normal"]);
        if (!workingTree.Success)
            return OperationResult.Fail($"Git could not inspect the working tree: {workingTree.Output}");
        if (!string.IsNullOrWhiteSpace(workingTree.Output))
            return OperationResult.Fail("There are local changes or untracked files. Commit, stash, or remove them before updating. No files were changed.");

        var oldCommit = await RunGitAsync(root, ["rev-parse", "HEAD"]);
        if (!oldCommit.Success)
            return OperationResult.Fail($"Git could not identify the current commit: {oldCommit.Output}");

        var fetch = await RunGitAsync(root, ["fetch", "--prune", "origin", "main"], TimeSpan.FromMinutes(3));
        if (!fetch.Success)
            return OperationResult.Fail($"Could not fetch origin/main. Check that Git for Windows and GitHub Desktop credentials are available. {fetch.Output}");

        var counts = await RunGitAsync(root, ["rev-list", "--left-right", "--count", "HEAD...origin/main"]);
        if (!counts.Success)
            return OperationResult.Fail($"Could not compare local and remote main: {counts.Output}");

        var countParts = counts.Output.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        if (countParts.Length != 2
            || !int.TryParse(countParts[0], out var ahead)
            || !int.TryParse(countParts[1], out var behind))
            return OperationResult.Fail($"Git returned an unexpected branch comparison: {counts.Output}");

        if (ahead > 0)
            return OperationResult.Fail("Local main contains commits that are not on GitHub. Update was refused to avoid discarding local commits.");
        if (behind == 0)
            return OperationResult.Ok("Folio is already up to date with origin/main.");

        var stop = await _controller.StopAsync();
        if (!stop.Success)
            return OperationResult.Fail($"Folio could not be stopped for its update: {stop.Message}");

        var updateSucceeded = false;
        string failure = string.Empty;
        try
        {
            // Fetch + fast-forward merge is equivalent to a pull, with the remote state inspected first.
            var pull = await RunGitAsync(root, ["pull", "--ff-only", "origin", "main"], TimeSpan.FromMinutes(3));
            if (!pull.Success)
                throw new UpdateException($"Could not fast-forward main: {pull.Output}");

            var changedFiles = await RunGitAsync(root, ["diff", "--name-only", oldCommit.Output.Trim(), "HEAD"]);
            if (!changedFiles.Success)
                throw new UpdateException($"Could not inspect updated files: {changedFiles.Output}");

            var dependencyFilesChanged = changedFiles.Output
                .Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries)
                .Any(path => path.Equals("package.json", StringComparison.OrdinalIgnoreCase)
                    || path.Equals("package-lock.json", StringComparison.OrdinalIgnoreCase));

            var dependenciesMissing = !Directory.Exists(Path.Combine(root, "node_modules"))
                || !File.Exists(Path.Combine(root, "node_modules", ".bin", "vite.cmd"));
            if (dependencyFilesChanged || dependenciesMissing)
            {
                var install = await RunNpmAsync(root, ["ci", "--include=dev"], TimeSpan.FromMinutes(8));
                if (!install.Success)
                    throw new UpdateException($"Dependency installation failed: {install.Output}");
            }

            var check = await RunNpmAsync(root, ["run", "check"], TimeSpan.FromMinutes(8));
            if (!check.Success)
                throw new UpdateException($"The application check/build failed: {check.Output}");

            var generatedFiles = await RunGitAsync(root, ["status", "--porcelain", "--", "static/ui"]);
            if (!generatedFiles.Success || !string.IsNullOrWhiteSpace(generatedFiles.Output))
                throw new UpdateException("The UI build changed generated files under static/ui. The generated UI is not synchronized in the repository.");

            updateSucceeded = true;
        }
        catch (Exception exception)
        {
            failure = exception.Message;
            ManagerSettings.Log($"GitHub update failed: {exception}");
            var rollback = await RunGitAsync(root, ["reset", "--hard", oldCommit.Output.Trim()], TimeSpan.FromMinutes(2));
            if (!rollback.Success)
            {
                ManagerSettings.Log($"CRITICAL: rollback failed: {rollback.Output}");
                return OperationResult.Fail($"Update failed and automatic rollback also failed. Do not run Folio until the checkout is inspected. {failure} Rollback: {rollback.Output}");
            }

            var restoreDependencies = await RunNpmAsync(root, ["ci", "--include=dev"], TimeSpan.FromMinutes(8));
            if (!restoreDependencies.Success)
                ManagerSettings.Log($"Dependency restoration after rollback failed: {restoreDependencies.Output}");
        }

        var start = await _controller.StartAsync();
        if (!start.Success)
        {
            if (updateSucceeded)
            {
                ManagerSettings.Log("New version could not start; rolling back to the previous commit.");
                var rollback = await RunGitAsync(root, ["reset", "--hard", oldCommit.Output.Trim()], TimeSpan.FromMinutes(2));
                if (rollback.Success)
                {
                    var restoreDependencies = await RunNpmAsync(root, ["ci", "--include=dev"], TimeSpan.FromMinutes(8));
                    if (!restoreDependencies.Success)
                        ManagerSettings.Log($"Dependency restoration failed: {restoreDependencies.Output}");
                    var restoredStart = await _controller.StartAsync();
                    if (restoredStart.Success)
                        return OperationResult.Fail($"The update was rolled back because the new version could not start. The previous version is running. {start.Message}");
                    return OperationResult.Fail($"The update was rolled back, but the previous version also failed to start. {restoredStart.Message}");
                }
                return OperationResult.Fail($"The new version failed to start and automatic rollback failed. Do not run Folio until the checkout is inspected. {start.Message} {rollback.Output}");
            }

            return OperationResult.Fail($"The update failed and Folio could not restart from the previous version. {failure} {start.Message}");
        }

        return updateSucceeded
            ? OperationResult.Ok("Folio updated from GitHub, checked, and restarted.")
            : OperationResult.Fail($"Update was rolled back. The previous version has been restored. {failure}");
    }

    private static bool IsExpectedOrigin(string value)
    {
        var remote = value.Trim().TrimEnd('/');
        var accepted = new[]
        {
            "https://github.com/gurpreetsingh0098/Local-Design-Library",
            "https://github.com/gurpreetsingh0098/Local-Design-Library.git",
            "http://github.com/gurpreetsingh0098/Local-Design-Library",
            "http://github.com/gurpreetsingh0098/Local-Design-Library.git",
            "git@github.com:gurpreetsingh0098/Local-Design-Library",
            "git@github.com:gurpreetsingh0098/Local-Design-Library.git",
            "ssh://git@github.com/gurpreetsingh0098/Local-Design-Library",
            "ssh://git@github.com/gurpreetsingh0098/Local-Design-Library.git",
        };
        return accepted.Contains(remote, StringComparer.OrdinalIgnoreCase);
    }

    private static async Task<CommandResult> RunGitAsync(string workingDirectory, string[] arguments, TimeSpan? timeout = null)
    {
        var info = new ProcessStartInfo
        {
            FileName = ResolveGitExecutable(),
            WorkingDirectory = workingDirectory,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        foreach (var argument in arguments)
            info.ArgumentList.Add(argument);

        info.Environment["GIT_TERMINAL_PROMPT"] = "0";
        info.Environment["GCM_INTERACTIVE"] = "never";
        return await RunProcessAsync(info, timeout ?? TimeSpan.FromMinutes(2));
    }

    private static async Task<CommandResult> RunNpmAsync(string workingDirectory, string[] arguments, TimeSpan timeout)
    {
        var npm = ResolveNpmExecutable();
        var info = new ProcessStartInfo
        {
            FileName = Environment.GetEnvironmentVariable("ComSpec") ?? "cmd.exe",
            WorkingDirectory = workingDirectory,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };

        info.Arguments = "/d /s /c \"\"" + npm + "\" " + string.Join(" ", arguments) + "\"";
        return await RunProcessAsync(info, timeout);
    }

    private static async Task<CommandResult> RunProcessAsync(ProcessStartInfo info, TimeSpan timeout)
    {
        using var process = new Process { StartInfo = info };
        try
        {
            if (!process.Start())
                return new CommandResult(false, "Windows could not start the command.");

            var stdout = process.StandardOutput.ReadToEndAsync();
            var stderr = process.StandardError.ReadToEndAsync();
            using var cancellation = new CancellationTokenSource(timeout);

            try
            {
                await process.WaitForExitAsync(cancellation.Token);
            }
            catch (OperationCanceledException)
            {
                try { process.Kill(entireProcessTree: true); } catch {}
                return new CommandResult(false, $"Command timed out after {timeout.TotalMinutes:0.#} minutes.");
            }

            var output = (await stdout) + Environment.NewLine + (await stderr);
            output = output.Trim();
            ManagerSettings.Log($"{Path.GetFileName(info.FileName)} {string.Join(' ', info.ArgumentList)} => exit {process.ExitCode}: {Tail(output, 12000)}");
            return new CommandResult(process.ExitCode == 0, output);
        }
        catch (Exception exception)
        {
            ManagerSettings.Log($"Could not run {info.FileName}: {exception}");
            return new CommandResult(false, exception.Message);
        }
    }

    private static string ResolveGitExecutable()
    {
        var candidates = new List<string>();
        var pathValue = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
        foreach (var directory in pathValue.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
            candidates.Add(Path.Combine(directory.Trim('"'), "git.exe"));

        var programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        var programFilesX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
        if (!string.IsNullOrWhiteSpace(programFiles))
        {
            candidates.Add(Path.Combine(programFiles, "Git", "cmd", "git.exe"));
            candidates.Add(Path.Combine(programFiles, "Git", "bin", "git.exe"));
        }
        if (!string.IsNullOrWhiteSpace(programFilesX86))
            candidates.Add(Path.Combine(programFilesX86, "Git", "cmd", "git.exe"));

        var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        var desktopApps = Path.Combine(localAppData, "GitHubDesktop");
        if (Directory.Exists(desktopApps))
        {
            foreach (var appDirectory in Directory.GetDirectories(desktopApps, "app-*").OrderByDescending(path => path, StringComparer.OrdinalIgnoreCase))
            {
                candidates.Add(Path.Combine(appDirectory, "resources", "app", "git", "cmd", "git.exe"));
                candidates.Add(Path.Combine(appDirectory, "resources", "app", "git", "mingw64", "bin", "git.exe"));
            }
        }

        return candidates.FirstOrDefault(File.Exists) ?? "git.exe";
    }

    private static string ResolveNpmExecutable()
    {
        var pathValue = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
        foreach (var directory in pathValue.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
        {
            var candidate = Path.Combine(directory.Trim('"'), "npm.cmd");
            if (File.Exists(candidate))
                return candidate;
        }

        var nodeDirectory = Path.GetDirectoryName(Environment.ProcessPath) ?? string.Empty;
        var bundled = Path.Combine(nodeDirectory, "npm.cmd");
        return File.Exists(bundled) ? bundled : "npm.cmd";
    }

    private static string Tail(string value, int maxLength) =>
        value.Length <= maxLength ? value : value[^maxLength..];

    private sealed record CommandResult(bool Success, string Output);
    private sealed class UpdateException(string message) : Exception(message) { }
}
