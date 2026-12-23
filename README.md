# Basalt Desktop

Official desktop stack and desktop SDK for [Basalt OS](https://github.com/obselate/Basalt).

## Layout

| Path | Output | Purpose |
| --- | --- | --- |
| `sdk/Basalt.Desktop.Sdk/` | `Basalt.Desktop.Sdk` (NuGet) | Shared GPU capsule, compositor IPC, windowing, shell control, and 2D canvas library |
| `packages/basalt.gpu-driver/` | `basalt.gpu-driver.bpkg` (`GPU.VK`) | Isolated Ring-3 display and GPU service (VirtIO-GPU 2D + VT-d, UEFI GOP fallback, software rasterizer) |
| `packages/basalt.compositor/` | `basalt.compositor.bpkg` (`UI.COMP`) | Isolated Ring-3 2D window compositor, input router, inline chrome, and workspace manager |
| `tests/Basalt.Desktop.Sdk.Tests/` | Host verification runner | Deterministic host tests for protocol codecs, canvas blending, and font rendering |
| `scripts/release.cs` | Single-file release runner | Host tests, `gslint --strict`, dual-arch `/Brepro` and `W^X` verification, `.bpkg` and `.nupkg` staging |

## Prerequisites

- .NET 11 SDK (pinned in `global.json`)
- `lld-link` on `PATH`
- `Basalt.Sdk.Cli` tool:

```sh
dotnet tool install -g Basalt.Sdk.Cli
```

## Verify and Stage

Run host tests, strict lint (when `gslint` is installed), dual-arch (`x64` + `arm64`) `/Brepro` determinism checks, `W^X` checks, and NuGet layout verification:

```sh
dotnet run scripts/release.cs -- verify
```

Stage dual-arch `.bpkg` packages (versioned plus unversioned aliases), `Basalt.Desktop.Sdk.<ver>.nupkg`, and `SHA256SUMS` outside the repository:

```sh
dotnet run scripts/release.cs -- pack --version 0.1.1 --out-dir ../basalt-desktop-release/v0.1.1 --official-test-key
```

For production Tier-1 signing, replace `--official-test-key` with `--release-keys-dir <external-keys-dir>`.

## Publishing `Basalt.Desktop.Sdk`

[publish-nuget.yml](.github/workflows/publish-nuget.yml) publishes `Basalt.Desktop.Sdk.<ver>.nupkg` from a GitHub Release to NuGet.org via NuGet Trusted Publishing (`NuGet/login@v1` with repository variable `NUGET_USER`) after verifying `SDK-SHA256SUMS` or `SHA256SUMS`.
