import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { spawn } from "node:child_process"
import { createServer } from "node:http"
import { createServer as createNetServer } from "node:net"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import {
    buildLocalFirstHelperManifest,
    buildLocalFirstScannerManifest,
    inspectLocalScannerState,
    launchLocalHelper,
    loadScannerManifests,
    LocalScannerError,
} from "../backend/localScanner.js"
import { setupLocalScanner } from "../scripts/setup-scanner.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

function sha256Hex(buffer) {
    return createHash("sha256").update(buffer).digest("hex")
}

function availablePort() {
    return new Promise((resolve, reject) => {
        const probe = createNetServer()
        probe.unref()
        probe.once("error", reject)
        probe.listen(0, "127.0.0.1", () => {
            const address = probe.address()
            const selectedPort = typeof address === "object" && address ? address.port : 0
            probe.close(error => {
                if (error) reject(error)
                else if (selectedPort < 12_000) resolve(availablePort())
                else resolve(selectedPort)
            })
        })
    })
}

async function startTempHttpServer(routes) {
    const port = await availablePort()
    const server = createServer((req, res) => {
        const pathname = new URL(req.url || "/", `http://127.0.0.1:${port}`).pathname
        const handler = routes[pathname]
        if (!handler) {
            res.statusCode = 404
            res.end("Not found")
            return
        }
        const payload = typeof handler === "function" ? handler(req, res) : handler
        if (payload !== undefined) {
            res.statusCode = 200
            res.end(payload)
        }
    })
    await new Promise((resolve, reject) => {
        server.once("error", reject)
        server.listen(port, "127.0.0.1", resolve)
    })
    return {
        port,
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise(resolve => server.close(() => resolve())),
    }
}

async function waitForServer(baseUrl) {
    for (let attempt = 0; attempt < 80; attempt += 1) {
        try {
            const response = await fetch(`${baseUrl}/api/health`)
            if (response.ok) return
        } catch {
            await new Promise(resolve => setTimeout(resolve, 100))
        }
    }
    throw new Error(`Server at ${baseUrl} did not start in time`)
}

const tempDirs = []
let liveServer = null
let httpFixture = null

try {
    // 1. Vendored scanner source checks
    for (const relPath of [
        "scanner/ZZZ-Scanner.Next.csproj",
        "scanner/Launcher/ZZZ-Scanner.Helper.csproj",
        "scanner/Data/drive_discs.json",
        "scanner/LICENSE",
        "scanner/UPSTREAM.md",
    ]) {
        assert.ok(existsSync(path.join(rootDir, relPath)), `expected vendored scanner file: ${relPath}`)
    }
    const driveDiscCatalog = JSON.parse(await readFile(path.join(rootDir, "scanner", "Data", "drive_discs.json"), "utf8"))
    const setNames = new Set((driveDiscCatalog.sets ?? []).map(entry => entry.name))
    assert.ok(setNames.has("星之碑"), "vendored scanner Data/drive_discs.json must include 星之碑")
    assert.ok(setNames.has("赤翼夜曲"), "vendored scanner Data/drive_discs.json must include 赤翼夜曲")

    // 2. Manifest cloning immutability and local-first URL ordering
    const { scannerManifest, helperManifest } = await loadScannerManifests(rootDir)
    const originalFirstHelperUrl = helperManifest.packageUrls[0]
    const originalFirstPkgUrl = scannerManifest.packages[0].packageUrls[0]

    const localScannerManifest = buildLocalFirstScannerManifest(scannerManifest)
    const localHelperManifest = buildLocalFirstHelperManifest(helperManifest, "http://127.0.0.1:9999/ignored-path")

    assert.equal(scannerManifest.packages[0].packageUrls[0], originalFirstPkgUrl, "must not mutate source scannerManifest")
    assert.equal(helperManifest.packageUrls[0], originalFirstHelperUrl, "must not mutate source helperManifest")
    assert.equal(localScannerManifest.packages[0].packageUrls[0], "./1.0.53/ZZZ-Scanner.Next-win-x64-fdd.zip")
    assert.equal(localScannerManifest.packages[1].packageUrls[0], "./1.0.53/ZZZ-Scanner.Next-win-x64-self-contained.zip")
    assert.equal(
        localHelperManifest.packageUrls[0],
        "http://127.0.0.1:9999/downloads/zzz-scanner/helper/1.3.1/ZZZ-Scanner-Helper.exe",
    )
    assert.ok(localHelperManifest.packageUrls.includes(originalFirstHelperUrl))

    // 3. inspectLocalScannerState + launchLocalHelper error and spawn branches
    const emptyDownloadsDir = await mkdtemp(path.join(os.tmpdir(), "zzz-local-scanner-empty-"))
    tempDirs.push(emptyDownloadsDir)

    const emptyState = await inspectLocalScannerState(rootDir, { downloadsDir: emptyDownloadsDir, platform: "darwin" })
    assert.equal(emptyState.sourcePresent, true)
    assert.equal(emptyState.helperInstalled, false)
    assert.equal(emptyState.helperDownloadUrl, null)
    assert.equal(emptyState.canAutoLaunch, false)

    await assert.rejects(
        () => launchLocalHelper({ rootDir, downloadsDir: emptyDownloadsDir, platform: "darwin" }),
        error => error instanceof LocalScannerError && error.status === 400 && error.code === "UNSUPPORTED_PLATFORM",
    )
    await assert.rejects(
        () => launchLocalHelper({ rootDir, downloadsDir: emptyDownloadsDir, platform: "win32" }),
        error => error instanceof LocalScannerError && error.status === 404 && error.code === "HELPER_NOT_STAGED",
    )

    // Write tampered Helper binary to emptyDownloadsDir to test 409 checksum guard
    const helperDir = path.join(emptyDownloadsDir, "zzz-scanner", "helper", helperManifest.version)
    await mkdir(helperDir, { recursive: true })
    await writeFile(path.join(helperDir, "ZZZ-Scanner-Helper.exe"), Buffer.from("tampered"))
    await assert.rejects(
        () => launchLocalHelper({ rootDir, downloadsDir: emptyDownloadsDir, platform: "win32" }),
        error => error instanceof LocalScannerError && error.status === 409 && error.code === "HELPER_CHECKSUM_MISMATCH",
    )

    // Test fixture repo for setupLocalScanner + verified win32 launch
    const fixtureRoot = await mkdtemp(path.join(os.tmpdir(), "zzz-local-scanner-fixture-"))
    tempDirs.push(fixtureRoot)
    const helperBytes = Buffer.from("fake-helper-exe-binary")
    const fddBytes = Buffer.from("fake-fdd-archive")
    const scBytes = Buffer.from("fake-self-contained-archive")

    const fixtureScannerManifest = {
        schemaVersion: 3,
        launcherMinVersion: "1.3.1",
        scannerVersion: "1.0.53",
        support: { os: "windows", architectures: ["x64"], minWindowsBuild: 17763 },
        packages: [
            {
                id: "win-x64-fdd",
                mode: "framework-dependent",
                packageUrls: [],
                sha256: sha256Hex(fddBytes),
                size: fddBytes.length,
                expandedSize: fddBytes.length,
                entry: "ZZZ-Scanner.Next.exe",
                framework: { name: "Microsoft.WindowsDesktop.App", major: 8, minVersion: "8.0.0" },
                files: [{ path: "ZZZ-Scanner.Next.exe", size: fddBytes.length, sha256: sha256Hex(fddBytes) }],
            },
            {
                id: "win-x64-self-contained",
                mode: "self-contained",
                packageUrls: [],
                sha256: sha256Hex(scBytes),
                size: scBytes.length,
                expandedSize: scBytes.length,
                entry: "ZZZ-Scanner.Next.exe",
                files: [{ path: "ZZZ-Scanner.Next.exe", size: scBytes.length, sha256: sha256Hex(scBytes) }],
            },
        ],
    }
    const fixtureHelperManifest = {
        schemaVersion: 1,
        version: "1.3.1",
        packageUrls: [],
        sha256: sha256Hex(helperBytes),
        size: helperBytes.length,
    }

    let serveCorruptFdd = false
    httpFixture = await startTempHttpServer({
        "/helper.exe": helperBytes,
        "/fdd.zip": () => (serveCorruptFdd ? Buffer.from("corrupted") : fddBytes),
        "/sc.zip": scBytes,
    })

    fixtureScannerManifest.packages[0].packageUrls = [
        "https://download.zzzcaculator.top/downloads/zzz-scanner/1.0.53/ZZZ-Scanner.Next-win-x64-fdd.zip",
        `${httpFixture.baseUrl}/fdd.zip`,
        "./1.0.53/ZZZ-Scanner.Next-win-x64-fdd.zip",
    ]
    fixtureScannerManifest.packages[1].packageUrls = [
        "https://download.zzzcaculator.top/downloads/zzz-scanner/1.0.53/ZZZ-Scanner.Next-win-x64-self-contained.zip",
        `${httpFixture.baseUrl}/sc.zip`,
        "./1.0.53/ZZZ-Scanner.Next-win-x64-self-contained.zip",
    ]
    fixtureHelperManifest.packageUrls = [`${httpFixture.baseUrl}/helper.exe`]

    await mkdir(path.join(fixtureRoot, "config"), { recursive: true })
    await writeFile(path.join(fixtureRoot, "config", "scanner-manifest.json"), JSON.stringify(fixtureScannerManifest, null, 2))
    await writeFile(path.join(fixtureRoot, "config", "helper-manifest.json"), JSON.stringify(fixtureHelperManifest, null, 2))

    // Corrupt download fails and leaves no .tmp file
    serveCorruptFdd = true
    await assert.rejects(
        () => setupLocalScanner({
            rootDir: fixtureRoot,
            mode: "fdd",
            overrideSourceMap: {
                helper: [`${httpFixture.baseUrl}/helper.exe`],
                "win-x64-fdd": [`${httpFixture.baseUrl}/fdd.zip`],
            },
        }),
        /sha256 mismatch|size mismatch/,
    )
    assert.equal(existsSync(path.join(fixtureRoot, "downloads", "zzz-scanner", "1.0.53", "ZZZ-Scanner.Next-win-x64-fdd.zip.tmp")), false)

    // Clean retry resumes from partial state: skips already-verified Helper and downloads missing packages
    serveCorruptFdd = false
    const staged = await setupLocalScanner({
        rootDir: fixtureRoot,
        mode: "all",
        origin: "http://127.0.0.1:8787",
        overrideSourceMap: {
            helper: [`${httpFixture.baseUrl}/helper.exe`],
            "win-x64-fdd": [`${httpFixture.baseUrl}/fdd.zip`],
            "win-x64-self-contained": [`${httpFixture.baseUrl}/sc.zip`],
        },
    })
    assert.equal(staged.ok, true)
    assert.deepEqual(staged.results.map(item => item.status), ["skipped", "downloaded", "downloaded"])

    const rerun = await setupLocalScanner({
        rootDir: fixtureRoot,
        mode: "all",
        overrideSourceMap: {
            helper: [`${httpFixture.baseUrl}/helper.exe`],
            "win-x64-fdd": [`${httpFixture.baseUrl}/fdd.zip`],
            "win-x64-self-contained": [`${httpFixture.baseUrl}/sc.zip`],
        },
    })
    assert.deepEqual(rerun.results.map(item => item.status), ["skipped", "skipped", "skipped"])

    const checkResult = await setupLocalScanner({ rootDir: fixtureRoot, mode: "all", checkOnly: true })
    assert.equal(checkResult.ok, true)
    assert.equal(checkResult.state.helperInstalled, true)

    // Verified win32 mock launch sets ZZZ_SCANNER_DOWNLOAD_BASE and writes manifests
    const spawnCalls = []
    const launchResult = await launchLocalHelper({
        rootDir: fixtureRoot,
        baseOrigin: "http://127.0.0.1:8787",
        platform: "win32",
        spawnImpl(command, args, spawnOptions) {
            spawnCalls.push({ command, args, spawnOptions })
            return { pid: 4321, unref() {} }
        },
    })
    assert.equal(launchResult.launched, true)
    assert.equal(launchResult.pid, 4321)
    assert.equal(spawnCalls.length, 1)
    assert.equal(spawnCalls[0].spawnOptions.env.ZZZ_SCANNER_DOWNLOAD_BASE, "http://127.0.0.1:8787")
    assert.equal(spawnCalls[0].spawnOptions.detached, true)

    // 4. Live backend/server.js checks (development vs production)
    const devPort = await availablePort()
    const devBase = `http://127.0.0.1:${devPort}`
    liveServer = spawn(process.execPath, ["backend/server.js"], {
        cwd: rootDir,
        env: { ...process.env, NODE_ENV: "development", PORT: String(devPort) },
        stdio: ["ignore", "pipe", "pipe"],
    })
    await waitForServer(devBase)

    const statusRes = await fetch(`${devBase}/api/local-scanner/status`)
    assert.equal(statusRes.status, 200)
    const statusJson = await statusRes.json()
    assert.equal(statusJson.ok, true)
    assert.equal(statusJson.sourcePresent, true)
    assert.equal(statusJson.scannerVersion, "1.0.53")

    const manifestRes = await fetch(`${devBase}/downloads/zzz-scanner/manifest.json`)
    assert.equal(manifestRes.status, 200)
    const manifestJson = await manifestRes.json()
    assert.equal(manifestJson.packages[0].packageUrls[0], "./1.0.53/ZZZ-Scanner.Next-win-x64-fdd.zip")

    const helperManifestRes = await fetch(`${devBase}/downloads/zzz-scanner/helper-manifest.json`)
    assert.equal(helperManifestRes.status, 200)
    const helperManifestJson = await helperManifestRes.json()
    assert.equal(helperManifestJson.packageUrls[0], `${devBase}/downloads/zzz-scanner/helper/1.3.1/ZZZ-Scanner-Helper.exe`)

    const crossOriginLaunch = await fetch(`${devBase}/api/local-scanner/launch`, {
        method: "POST",
        headers: {
            Origin: "https://evil.example",
            "Content-Type": "application/json",
        },
        body: "{}",
    })
    assert.equal(crossOriginLaunch.status, 403)

    liveServer.kill("SIGTERM")
    liveServer = null

    const prodPort = await availablePort()
    const prodBase = `http://127.0.0.1:${prodPort}`
    liveServer = spawn(process.execPath, ["backend/server.js"], {
        cwd: rootDir,
        env: { ...process.env, NODE_ENV: "production", PORT: String(prodPort) },
        stdio: ["ignore", "pipe", "pipe"],
    })
    await waitForServer(prodBase)

    const prodStatus = await fetch(`${prodBase}/api/local-scanner/status`)
    assert.equal(prodStatus.status, 403)
    const prodLaunch = await fetch(`${prodBase}/api/local-scanner/launch`, {
        method: "POST",
        headers: { Origin: prodBase, "Content-Type": "application/json" },
        body: "{}",
    })
    assert.equal(prodLaunch.status, 403)

    console.log("local scanner checks: ok")
} finally {
    if (liveServer) liveServer.kill("SIGTERM")
    if (httpFixture) await httpFixture.close()
    for (const dir of tempDirs) {
        await rm(dir, { recursive: true, force: true })
    }
}
