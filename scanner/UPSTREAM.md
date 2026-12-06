# ZZZ-Scanner.Next Upstream Source

This directory contains a vendored snapshot of the open-source Windows drive disc scanner used alongside `zzz_calculator`.

- **Upstream Repository**: https://github.com/ZztIsolation/ZZZ-Scanner.Next
- **Pinned Tag**: `scanner-1.0.53`
- **Pinned Commit**: `ff1fa5e69ad1b5b34217386d42afee559c24ac04`
- **License**: MIT (preserved in [`LICENSE`](./LICENSE))

> Note: Vendored as plain files (not a git submodule) so release packaging scripts such as `scripts/package-server-release.js` can copy all tracked files safely.

## Directory Map

| Path | Role |
| --- | --- |
| `ZZZ-Scanner.Next.csproj` | Main WinForms + DXGI + ONNX Runtime (PP-OCRv5) scanner project (`.NET 8`, `win-x64`) |
| `Launcher/ZZZ-Scanner.Helper.csproj` | `ZZZ-Scanner-Helper.exe` local bridge (`127.0.0.1:22355`, protocol `zzz-scanner://`) |
| `Data/drive_discs.json` | Drive disc OCR correction dictionary (already includes ZZZ 3.4 sets: 星之碑, 赤翼夜曲) |
| `scripts/publish-slim.ps1` | Windows release & verification script producing `win-x64-fdd` / `win-x64-self-contained` zips and Helper `.exe` |

## Updating Drive Disc Sets in Future Patches

1. Add the new set metadata to `data/drive_disc_sets.json` in the calculator root.
2. Add the exact in-game set name(s) to `scanner/Data/drive_discs.json`.
3. On Windows (with `.NET 8 SDK` installed), rebuild via `dotnet publish` or `pwsh ./scanner/scripts/publish-slim.ps1`.
4. To use prebuilt official binaries locally without building C#, run `npm run scanner:setup` (downloads verified artifacts into ignored `downloads/zzz-scanner/`).
