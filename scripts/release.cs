#!/usr/bin/env dotnet
#:property TargetFramework=net11.0
#:property Nullable=enable
#:property ImplicitUsings=enable
#:property PublishAot=false

using System.Buffers.Binary;
using System.Diagnostics;
using System.IO.Compression;
using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

return DesktopReleaseScript.Run(args);

static partial class DesktopReleaseScript
{
    private static readonly string[] RequiredSdkEntries =
    [
        "lib/net11.0/Basalt.Desktop.Sdk.dll",
        "lib/net11.0/Basalt.Desktop.Sdk.xml"
    ];

    internal static int Run(string[] args)
    {
        if (args.Length == 0 || args[0] is "--help" or "-h" or "help")
        {
            PrintUsage();
            return 0;
        }

        string command = args[0];
        if (!TryParseOptions(args.AsSpan(1), out Options opts, out string? error))
        {
            Console.Error.WriteLine($"[FAIL] {error}");
            return 1;
        }

        try
        {
            string repoRoot = ResolveRepoRoot();
            return command switch
            {
                "verify" => RunVerify(repoRoot, opts),
                "pack" => RunPack(repoRoot, opts),
                _ => FailUnknownCommand(command)
            };
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine($"[FAIL] {ex.Message}");
            return 1;
        }
    }

    private static int RunVerify(string repoRoot, Options opts)
    {
        string version = string.IsNullOrWhiteSpace(opts.Version) ? "0.1.2-verify" : NormalizeVersion(opts.Version);
        string cli = ResolveBasaltSdkExe(opts.BasaltSdkExe);
        RunHostTestsAndLint(repoRoot);

        string tempRoot = Path.Combine(Path.GetTempPath(), $"basalt-desktop-verify-{Guid.NewGuid():N}");
        Directory.CreateDirectory(tempRoot);
        try
        {
            string sdkOut = Path.Combine(tempRoot, "nuget");
            Directory.CreateDirectory(sdkOut);
            PackAndVerifyDesktopSdk(repoRoot, version, sdkOut);

            List<PackageEntry> packages = DiscoverPackages(repoRoot);
            foreach (PackageEntry pkg in packages)
            {
                string out1 = Path.Combine(tempRoot, pkg.Id + "-1");
                string out2 = Path.Combine(tempRoot, pkg.Id + "-2");
                RunChecked(cli, ["build", pkg.Dir, "--arch", "both", "--out", out1], repoRoot);
                RunChecked(cli, ["build", pkg.Dir, "--arch", "both", "--out", out2], repoRoot);
                VerifyDeterministicOutputs(pkg, out1, out2);
            }

            Console.WriteLine($"[DESKTOP] Verified Basalt.Desktop.Sdk and {packages.Count} dual-arch packages (/Brepro + W^X ok)");
            return 0;
        }
        finally
        {
            if (Directory.Exists(tempRoot))
            {
                Directory.Delete(tempRoot, recursive: true);
            }
        }
    }

    private static int RunPack(string repoRoot, Options opts)
    {
        string version = NormalizeVersion(opts.Version);
        string outDir = RequireOutsideRepo(opts.OutDir, "--out-dir", repoRoot);
        EnsureCleanWorktree(repoRoot, opts.AllowDirty);
        ValidateSigningSelection(opts);

        string cli = ResolveBasaltSdkExe(opts.BasaltSdkExe);
        List<PackageEntry> packages = DiscoverPackages(repoRoot);
        foreach (PackageEntry pkg in packages)
        {
            if (!string.Equals(pkg.Version, version, StringComparison.Ordinal))
            {
                throw new InvalidOperationException(
                    $"Package '{pkg.Id}' manifest version '{pkg.Version}' does not match --version '{version}'");
            }
        }

        if (!opts.SkipVerify)
        {
            RunHostTestsAndLint(repoRoot);
        }

        Directory.CreateDirectory(outDir);
        string tempStage = Path.Combine(Path.GetTempPath(), $"basalt-desktop-pack-{Guid.NewGuid():N}");
        Directory.CreateDirectory(tempStage);
        try
        {
            PackAndVerifyDesktopSdk(repoRoot, version, outDir);

            List<string> allFiles = [$"Basalt.Desktop.Sdk.{version}.nupkg"];
            foreach (PackageEntry pkg in packages)
            {
                string out1 = Path.Combine(tempStage, pkg.Id + "-1");
                RunChecked(cli, ["build", pkg.Dir, "--arch", "both", "--out", out1], repoRoot);
                if (!opts.SkipVerify)
                {
                    string out2 = Path.Combine(tempStage, pkg.Id + "-2");
                    RunChecked(cli, ["build", pkg.Dir, "--arch", "both", "--out", out2], repoRoot);
                    VerifyDeterministicOutputs(pkg, out1, out2);
                }

                string versionedName = $"{pkg.Id}-{version}.bpkg";
                string aliasName = $"{pkg.Id}.bpkg";
                string versionedPath = Path.Combine(outDir, versionedName);
                string aliasPath = Path.Combine(outDir, aliasName);

                List<string> packArgs = ["pack", pkg.Dir, "--stage", out1, "--out", versionedPath, "--alias", aliasPath];
                if (!string.IsNullOrWhiteSpace(opts.ReleaseKeysDir))
                {
                    packArgs.AddRange(["--release-keys-dir", Path.GetFullPath(opts.ReleaseKeysDir)]);
                }
                else if (opts.OfficialTestKey)
                {
                    packArgs.Add("--official-test-key");
                }
                else if (!string.IsNullOrWhiteSpace(opts.KeyFile))
                {
                    packArgs.AddRange(["--key", Path.GetFullPath(opts.KeyFile)]);
                }
                if (!string.IsNullOrWhiteSpace(opts.Timestamp))
                {
                    packArgs.AddRange(["--timestamp", opts.Timestamp]);
                }

                RunChecked(cli, packArgs, repoRoot);
                allFiles.Add(versionedName);
                allFiles.Add(aliasName);
            }

            WriteChecksums(outDir, allFiles, Path.Combine(outDir, "SHA256SUMS"));
            WriteChecksums(outDir, [$"Basalt.Desktop.Sdk.{version}.nupkg"], Path.Combine(outDir, "SDK-SHA256SUMS"));
            Console.WriteLine($"[DESKTOP] Staged Basalt Desktop v{version} ({packages.Count} packages + Basalt.Desktop.Sdk) in {outDir}");
            return 0;
        }
        finally
        {
            if (Directory.Exists(tempStage))
            {
                Directory.Delete(tempStage, recursive: true);
            }
        }
    }

    private static void RunHostTestsAndLint(string repoRoot)
    {
        string testsCsproj = Path.Combine("tests", "Basalt.Desktop.Sdk.Tests", "Basalt.Desktop.Sdk.Tests.csproj");
        RunChecked("dotnet", ["run", "--project", testsCsproj, "-c", "Release"], repoRoot);

        if (IsToolAvailable("gslint", ["--version"]))
        {
            string[] gsFiles = Directory.GetFiles(Path.Combine(repoRoot, "packages"), "*.gs", SearchOption.AllDirectories)
                .OrderBy(p => p, StringComparer.Ordinal)
                .ToArray();
            if (gsFiles.Length > 0)
            {
                List<string> args = ["--strict"];
                args.AddRange(gsFiles);
                RunChecked("gslint", args, repoRoot);
                Console.WriteLine($"[DESKTOP] gslint --strict passed ({gsFiles.Length} .gs files)");
            }
        }
    }

    private static void PackAndVerifyDesktopSdk(string repoRoot, string version, string outDir)
    {
        string sdkCsproj = Path.Combine("sdk", "Basalt.Desktop.Sdk", "Basalt.Desktop.Sdk.csproj");
        RunChecked("dotnet", ["pack", sdkCsproj, "-c", "Release", "-warnaserror", $"-p:Version={version}", "-o", outDir, "-nologo"], repoRoot);

        string nupkgPath = Path.Combine(outDir, $"Basalt.Desktop.Sdk.{version}.nupkg");
        if (!File.Exists(nupkgPath))
        {
            throw new InvalidOperationException($"Expected NuGet package missing: {nupkgPath}");
        }

        using ZipArchive zip = ZipFile.OpenRead(nupkgPath);
        HashSet<string> entries = zip.Entries
            .Select(e => e.FullName.Replace('\\', '/'))
            .ToHashSet(StringComparer.Ordinal);
        foreach (string req in RequiredSdkEntries)
        {
            if (!entries.Contains(req))
            {
                throw new InvalidOperationException($"{Path.GetFileName(nupkgPath)} missing required entry: {req}");
            }
        }
        ZipArchiveEntry? nuspecEntry = zip.GetEntry("Basalt.Desktop.Sdk.nuspec");
        if (nuspecEntry == null)
        {
            throw new InvalidOperationException($"{Path.GetFileName(nupkgPath)} missing Basalt.Desktop.Sdk.nuspec");
        }
        using StreamReader reader = new(nuspecEntry.Open());
        string nuspec = reader.ReadToEnd();
        if (!nuspec.Contains("id=\"Basalt.Sdk\"", StringComparison.Ordinal))
        {
            throw new InvalidOperationException("Basalt.Desktop.Sdk.nuspec missing Basalt.Sdk dependency");
        }
        Console.WriteLine($"[DESKTOP] Verified Basalt.Desktop.Sdk.{version}.nupkg ({entries.Count} entries)");
    }

    private static List<PackageEntry> DiscoverPackages(string repoRoot)
    {
        string packagesDir = Path.Combine(repoRoot, "packages");
        if (!Directory.Exists(packagesDir))
        {
            throw new InvalidOperationException($"Missing packages/ directory: {packagesDir}");
        }

        List<PackageEntry> results = [];
        foreach (string dir in Directory.GetDirectories(packagesDir).OrderBy(d => d, StringComparer.Ordinal))
        {
            string manifestPath = Path.Combine(dir, "basalt.pkg.json");
            if (!File.Exists(manifestPath))
            {
                continue;
            }
            using JsonDocument doc = JsonDocument.Parse(File.ReadAllText(manifestPath));
            JsonElement root = doc.RootElement;
            string id = root.GetProperty("id").GetString() ?? throw new InvalidOperationException($"Missing id in {manifestPath}");
            string ver = root.GetProperty("version").GetString() ?? throw new InvalidOperationException($"Missing version in {manifestPath}");
            string kind = root.GetProperty("kind").GetString() ?? "app";
            List<string> exes = [];
            if (string.Equals(kind, "bundle", StringComparison.Ordinal))
            {
                foreach (JsonElement comp in root.GetProperty("components").EnumerateArray())
                {
                    exes.Add(comp.GetProperty("output_exe").GetString()!);
                }
            }
            else
            {
                exes.Add(root.GetProperty("output_exe").GetString()!);
            }
            results.Add(new PackageEntry(id, ver, dir, exes));
        }

        if (results.Count == 0)
        {
            throw new InvalidOperationException("No packages with basalt.pkg.json found under packages/");
        }
        return results;
    }

    private static void VerifyDeterministicOutputs(PackageEntry pkg, string out1, string out2)
    {
        foreach (string exe in pkg.OutputExes)
        {
            VerifyDeterministicPe(Path.Combine(out1, "bin", "x64", exe), Path.Combine(out2, "bin", "x64", exe), 0x8664);
            VerifyDeterministicPe(Path.Combine(out1, "bin", "arm64", exe), Path.Combine(out2, "bin", "arm64", exe), 0xAA64);
        }
    }

    private static void VerifyDeterministicPe(string path1, string path2, ushort expectedMachine)
    {
        byte[] d1 = File.ReadAllBytes(path1);
        byte[] d2 = File.ReadAllBytes(path2);
        string h1 = Convert.ToHexStringLower(SHA256.HashData(d1));
        string h2 = Convert.ToHexStringLower(SHA256.HashData(d2));
        if (!string.Equals(h1, h2, StringComparison.Ordinal))
        {
            throw new InvalidOperationException($"Non-deterministic PE output: {path1} ({h1} != {h2})");
        }
        if (d1.Length < 0x40 || d1[0] != (byte)'M' || d1[1] != (byte)'Z')
        {
            throw new InvalidOperationException($"Invalid MZ header: {path1}");
        }

        int peOff = BinaryPrimitives.ReadInt32LittleEndian(d1.AsSpan(0x3C, 4));
        if (peOff <= 0 || peOff + 24 > d1.Length ||
            d1[peOff] != (byte)'P' || d1[peOff + 1] != (byte)'E' || d1[peOff + 2] != 0 || d1[peOff + 3] != 0)
        {
            throw new InvalidOperationException($"Invalid PE signature: {path1}");
        }

        ushort machine = BinaryPrimitives.ReadUInt16LittleEndian(d1.AsSpan(peOff + 4, 2));
        ushort numSections = BinaryPrimitives.ReadUInt16LittleEndian(d1.AsSpan(peOff + 6, 2));
        ushort optSize = BinaryPrimitives.ReadUInt16LittleEndian(d1.AsSpan(peOff + 20, 2));
        if (machine != expectedMachine)
        {
            throw new InvalidOperationException($"{path1}: unexpected PE machine 0x{machine:X4} (expected 0x{expectedMachine:X4})");
        }

        int secOff = peOff + 24 + optSize;
        for (int i = 0; i < numSections; i++)
        {
            uint chars = BinaryPrimitives.ReadUInt32LittleEndian(d1.AsSpan(secOff + i * 40 + 36, 4));
            if ((chars & 0x80000000U) != 0 && (chars & 0x20000000U) != 0)
            {
                throw new InvalidOperationException($"W^X violation in {path1} section {i}");
            }
        }
        Console.WriteLine($"[DESKTOP] PE ok: {Path.GetFileName(path1)} (machine=0x{machine:X4}, {d1.Length} B, W^X=ok, sha256={h1[..16]})");
    }

    private static void WriteChecksums(string dir, IEnumerable<string> fileNames, string outSumsPath)
    {
        StringBuilder sb = new();
        foreach (string name in fileNames.Distinct(StringComparer.Ordinal).OrderBy(n => n, StringComparer.Ordinal))
        {
            using FileStream fs = File.OpenRead(Path.Combine(dir, name));
            string hex = Convert.ToHexStringLower(SHA256.HashData(fs));
            sb.Append(hex).Append("  ").Append(name).Append('\n');
        }
        File.WriteAllText(outSumsPath, sb.ToString(), new UTF8Encoding(false));
    }

    private static void ValidateSigningSelection(Options opts)
    {
        int count = (!string.IsNullOrWhiteSpace(opts.ReleaseKeysDir) ? 1 : 0) +
                    (opts.OfficialTestKey ? 1 : 0) +
                    (!string.IsNullOrWhiteSpace(opts.KeyFile) ? 1 : 0);
        if (count > 1)
        {
            throw new InvalidOperationException("Specify at most one of --release-keys-dir, --official-test-key, or --key");
        }
    }

    private static string ResolveBasaltSdkExe(string? explicitPath)
    {
        if (!string.IsNullOrWhiteSpace(explicitPath))
        {
            return Path.GetFullPath(explicitPath);
        }
        if (IsToolAvailable("basalt-sdk", ["--version"]))
        {
            return "basalt-sdk";
        }
        throw new InvalidOperationException("basalt-sdk tool not found on PATH. Install with: dotnet tool install -g Basalt.Sdk.Cli");
    }

    private static string NormalizeVersion(string? raw)
    {
        string value = RequireOption(raw, "--version").Trim();
        if (value.StartsWith('v') || value.StartsWith('V'))
        {
            value = value[1..];
        }
        if (!SemverRegex().IsMatch(value))
        {
            throw new InvalidOperationException($"Invalid semver version: {raw}");
        }
        return value;
    }

    private static string RequireOption(string? value, string flag)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            throw new InvalidOperationException($"Missing required option: {flag}");
        }
        return value;
    }

    private static string RequireOutsideRepo(string? path, string flag, string repoRoot)
    {
        string fullPath = Path.GetFullPath(RequireOption(path, flag))
            .TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        string fullRepo = Path.GetFullPath(repoRoot)
            .TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        StringComparison cmp = OperatingSystem.IsWindows()
            ? StringComparison.OrdinalIgnoreCase
            : StringComparison.Ordinal;

        string repoPrefix = fullRepo + Path.DirectorySeparatorChar;
        if (string.Equals(fullPath, fullRepo, cmp) || fullPath.StartsWith(repoPrefix, cmp))
        {
            throw new InvalidOperationException($"{flag} must be strictly outside the repository root: {fullPath}");
        }
        return fullPath;
    }

    private static void EnsureCleanWorktree(string repoRoot, bool allowDirty)
    {
        if (allowDirty)
        {
            return;
        }
        ProcessStartInfo psi = new("git")
        {
            WorkingDirectory = repoRoot,
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };
        psi.ArgumentList.Add("status");
        psi.ArgumentList.Add("--porcelain");
        using Process proc = Process.Start(psi) ?? throw new InvalidOperationException("Failed to start git.");
        string stdout = proc.StandardOutput.ReadToEnd();
        proc.WaitForExit();
        if (proc.ExitCode != 0 || !string.IsNullOrWhiteSpace(stdout))
        {
            throw new InvalidOperationException("Git working tree is dirty. Commit or stash changes, or pass --allow-dirty.");
        }
    }

    private static string ResolveRepoRoot([CallerFilePath] string scriptPath = "")
    {
        if (!string.IsNullOrEmpty(scriptPath))
        {
            string? scriptDir = Path.GetDirectoryName(Path.GetFullPath(scriptPath));
            string? parent = scriptDir != null ? Path.GetDirectoryName(scriptDir) : null;
            if (parent != null && IsRepoRoot(parent))
            {
                return parent;
            }
        }

        string? dir = Environment.CurrentDirectory;
        while (dir != null)
        {
            if (IsRepoRoot(dir))
            {
                return dir;
            }
            dir = Path.GetDirectoryName(dir);
        }
        throw new InvalidOperationException("Unable to locate basalt-desktop repository root.");
    }

    private static bool IsRepoRoot(string dir) =>
        File.Exists(Path.Combine(dir, "sdk", "Basalt.Desktop.Sdk", "Basalt.Desktop.Sdk.csproj"));

    private static void RunChecked(string fileName, IReadOnlyList<string> args, string workingDir)
    {
        ProcessStartInfo psi = new(fileName)
        {
            WorkingDirectory = workingDir,
            UseShellExecute = false
        };
        foreach (string arg in args)
        {
            psi.ArgumentList.Add(arg);
        }

        using Process proc = Process.Start(psi)
            ?? throw new InvalidOperationException($"Failed to start process: {fileName}");
        proc.WaitForExit();
        if (proc.ExitCode != 0)
        {
            throw new InvalidOperationException($"Command failed with exit code {proc.ExitCode}: {fileName} {string.Join(' ', args)}");
        }
    }

    private static bool IsToolAvailable(string fileName, IReadOnlyList<string> args)
    {
        try
        {
            ProcessStartInfo psi = new(fileName)
            {
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            foreach (string arg in args)
            {
                psi.ArgumentList.Add(arg);
            }
            using Process? proc = Process.Start(psi);
            if (proc == null)
            {
                return false;
            }
            proc.WaitForExit();
            return proc.ExitCode == 0;
        }
        catch
        {
            return false;
        }
    }

    private static int FailUnknownCommand(string command)
    {
        Console.Error.WriteLine($"[FAIL] Unknown command: {command}");
        PrintUsage();
        return 1;
    }

    private static void PrintUsage()
    {
        Console.WriteLine("""
            Usage: dotnet run scripts/release.cs -- <command> [options]

            Commands:
              verify  [--version <ver>] [--basalt-sdk <path>]
              pack    --version <ver> --out-dir <dir> [--release-keys-dir <dir> | --official-test-key | --key <file>] [--timestamp <sec>] [--skip-verify] [--allow-dirty] [--basalt-sdk <path>]
            """);
    }

    private static bool TryParseOptions(ReadOnlySpan<string> args, out Options opts, out string? error)
    {
        string? version = null;
        string? outDir = null;
        string? releaseKeysDir = null;
        string? keyFile = null;
        string? timestamp = null;
        string? basaltSdkExe = null;
        bool officialTestKey = false;
        bool skipVerify = false;
        bool allowDirty = false;

        for (int i = 0; i < args.Length; i++)
        {
            string arg = args[i];
            switch (arg)
            {
                case "--version" when i + 1 < args.Length:
                    version = args[++i];
                    break;
                case "--out-dir" when i + 1 < args.Length:
                    outDir = args[++i];
                    break;
                case "--release-keys-dir" when i + 1 < args.Length:
                    releaseKeysDir = args[++i];
                    break;
                case "--key" when i + 1 < args.Length:
                    keyFile = args[++i];
                    break;
                case "--timestamp" when i + 1 < args.Length:
                    timestamp = args[++i];
                    break;
                case "--basalt-sdk" when i + 1 < args.Length:
                    basaltSdkExe = args[++i];
                    break;
                case "--official-test-key":
                    officialTestKey = true;
                    break;
                case "--skip-verify":
                    skipVerify = true;
                    break;
                case "--allow-dirty":
                    allowDirty = true;
                    break;
                default:
                    opts = default;
                    error = $"Unknown or incomplete option: {arg}";
                    return false;
            }
        }

        opts = new Options(version, outDir, releaseKeysDir, keyFile, timestamp, basaltSdkExe, officialTestKey, skipVerify, allowDirty);
        error = null;
        return true;
    }

    [GeneratedRegex(@"^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$", RegexOptions.CultureInvariant)]
    private static partial Regex SemverRegex();

    private readonly record struct PackageEntry(string Id, string Version, string Dir, List<string> OutputExes);

    private readonly record struct Options(
        string? Version,
        string? OutDir,
        string? ReleaseKeysDir,
        string? KeyFile,
        string? Timestamp,
        string? BasaltSdkExe,
        bool OfficialTestKey,
        bool SkipVerify,
        bool AllowDirty);
}
