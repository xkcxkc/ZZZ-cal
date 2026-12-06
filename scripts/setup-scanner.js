import { createHash } from "node:crypto"
import { createWriteStream } from "node:fs"
import { mkdir, rename, rm } from "node:fs/promises"
import path from "node:path"
import { Readable, Transform } from "node:stream"
import { pipeline } from "node:stream/promises"
import { fileURLToPath } from "node:url"

import {
    ensureLocalScannerManifests,
    inspectLocalScannerState,
    resolveLocalScannerPaths,
    verifyFileIntegrity,
} from "../backend/localScanner.js"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const defaultRootDir = path.resolve(__dirname, "..")

function orderDownloadUrls(urls) {
    const absolute = (Array.isArray(urls) ? urls : [])
        .map(url => String(url ?? "").trim())
        .filter(url => /^https?:\/\//i.test(url))
    const github = absolute.filter(url => /^https:\/\/github\.com\//i.test(url))
    const others = absolute.filter(url => !/^https:\/\/github\.com\//i.test(url))
    return [...github, ...others]
}

async function downloadAndVerify({ label, urls, destination, expectedSize, expectedSha256, fetchImpl = fetch, force = false }) {
    if (!force) {
        const existing = await verifyFileIntegrity(destination, expectedSha256, expectedSize)
        if (existing.ok) {
            return { label, status: "skipped", path: destination, size: expectedSize }
        }
    }

    const candidates = orderDownloadUrls(urls)
    if (candidates.length === 0) {
        throw new Error(`${label}: no HTTP/HTTPS download URLs found.`)
    }

    await mkdir(path.dirname(destination), { recursive: true })
    const tmpPath = `${destination}.tmp`
    const errors = []

    for (const url of candidates) {
        await rm(tmpPath, { force: true })
        try {
            const response = await fetchImpl(url, { redirect: "follow" })
            if (!response.ok || !response.body) {
                throw new Error(`HTTP ${response.status} ${response.statusText || ""}`.trim())
            }

            const hash = createHash("sha256")
            let byteCount = 0
            const nodeStream = typeof response.body.getReader === "function"
                ? Readable.fromWeb(response.body)
                : response.body
            const digestMeter = new Transform({
                transform(chunk, _encoding, callback) {
                    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
                    byteCount += buf.length
                    hash.update(buf)
                    callback(null, buf)
                },
            })

            await pipeline(nodeStream, digestMeter, createWriteStream(tmpPath))
            const actualSha256 = hash.digest("hex").toLowerCase()
            const expectedHex = String(expectedSha256 ?? "").toLowerCase()
            if (byteCount !== Number(expectedSize)) {
                throw new Error(`size mismatch: expected ${expectedSize}, got ${byteCount}`)
            }
            if (actualSha256 !== expectedHex) {
                throw new Error(`sha256 mismatch: expected ${expectedHex}, got ${actualSha256}`)
            }

            await rename(tmpPath, destination)
            return { label, status: "downloaded", path: destination, size: byteCount, url }
        } catch (error) {
            await rm(tmpPath, { force: true }).catch(() => {})
            errors.push(`${url} -> ${error instanceof Error ? error.message : String(error)}`)
        }
    }

    throw new Error(`Failed to stage ${label}:\n${errors.map(line => `  - ${line}`).join("\n")}`)
}

function selectPackages(packages, mode) {
    if (mode === "all") {
        return packages
    }
    if (mode === "fdd") {
        return packages.filter(pkg => pkg.mode === "framework-dependent")
    }
    if (mode === "self-contained") {
        return packages.filter(pkg => pkg.mode === "self-contained")
    }
    throw new Error(`Unsupported --mode "${mode}". Expected fdd, self-contained, or all.`)
}

/**
 * Download or check local scanner Helper and Windows packages against manifest SHA-256 checksums.
 * @param {{
 *   rootDir?: string,
 *   downloadsDir?: string,
 *   mode?: "fdd" | "self-contained" | "all",
 *   origin?: string,
 *   checkOnly?: boolean,
 *   skipHelper?: boolean,
 *   force?: boolean,
 *   fetchImpl?: typeof fetch,
 *   overrideSourceMap?: Record<string, string[]>,
 * }} [options]
 */
export async function setupLocalScanner(options = {}) {
    const {
        rootDir = defaultRootDir,
        downloadsDir,
        mode = "all",
        origin = "http://localhost:8787",
        checkOnly = false,
        skipHelper = false,
        force = false,
        fetchImpl = fetch,
        overrideSourceMap = null,
    } = options

    const paths = await resolveLocalScannerPaths(rootDir, { downloadsDir })
    const selectedPackages = selectPackages(paths.packages, mode)
    if (selectedPackages.length === 0) {
        throw new Error(`No scanner packages matched mode "${mode}".`)
    }

    if (checkOnly) {
        const state = await inspectLocalScannerState(rootDir, { downloadsDir: paths.downloadsDir })
        const selectedIds = new Set(selectedPackages.map(pkg => pkg.id))
        const matchingPackages = state.packages.filter(pkg => selectedIds.has(pkg.id))
        const hasPackage = matchingPackages.some(pkg => pkg.installed)
        const helperOk = skipHelper || state.helperInstalled
        return {
            ok: helperOk && hasPackage,
            checkOnly: true,
            state,
            selectedPackages: matchingPackages,
        }
    }

    const results = []
    if (!skipHelper) {
        const helperUrls = overrideSourceMap?.helper ?? paths.helperManifest.packageUrls
        results.push(await downloadAndVerify({
            label: `Helper ${paths.helperVersion}`,
            urls: helperUrls,
            destination: paths.helperExePath,
            expectedSize: paths.helperManifest.size,
            expectedSha256: paths.helperManifest.sha256,
            fetchImpl,
            force,
        }))
    }

    for (const pkg of selectedPackages) {
        const pkgUrls = overrideSourceMap?.[pkg.id] ?? pkg.packageUrls
        results.push(await downloadAndVerify({
            label: `Scanner ${paths.scannerVersion} (${pkg.id})`,
            urls: pkgUrls,
            destination: pkg.zipPath,
            expectedSize: pkg.size,
            expectedSha256: pkg.sha256,
            fetchImpl,
            force,
        }))
    }

    const manifests = await ensureLocalScannerManifests(rootDir, {
        downloadsDir: paths.downloadsDir,
        baseOrigin: origin,
    })

    const state = await inspectLocalScannerState(rootDir, { downloadsDir: paths.downloadsDir })
    return {
        ok: true,
        checkOnly: false,
        results,
        manifests,
        state,
    }
}

function parseCliArgs(argv) {
    const parsed = {
        mode: "all",
        origin: "http://localhost:8787",
        checkOnly: false,
        skipHelper: false,
        force: false,
    }
    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index]
        if (arg === "--check") {
            parsed.checkOnly = true
        } else if (arg === "--skip-helper") {
            parsed.skipHelper = true
        } else if (arg === "--force") {
            parsed.force = true
        } else if (arg === "--mode") {
            parsed.mode = String(argv[index + 1] ?? "").trim()
            index += 1
        } else if (arg.startsWith("--mode=")) {
            parsed.mode = arg.slice("--mode=".length).trim()
        } else if (arg === "--origin") {
            parsed.origin = String(argv[index + 1] ?? "").trim()
            index += 1
        } else if (arg.startsWith("--origin=")) {
            parsed.origin = arg.slice("--origin=".length).trim()
        } else if (arg === "--help" || arg === "-h") {
            parsed.help = true
        } else {
            throw new Error(`Unknown argument: ${arg}`)
        }
    }
    return parsed
}

function formatStateSummary(state) {
    const lines = [
        `Scanner Source (scanner/): ${state.sourcePresent ? "present" : "missing"}`,
        `Helper ${state.helperVersion}: ${state.helperInstalled ? "installed (SHA-256 OK)" : "missing"}`,
        `Local Manifests: scanner=${state.manifestReady ? "ready" : "missing"}, helper=${state.helperManifestReady ? "ready" : "missing"}`,
        ...state.packages.map(pkg => `Package ${pkg.id} (${pkg.zipName}): ${pkg.installed ? "installed (SHA-256 OK)" : "missing"}`),
        `Auto-launch on this host (${state.platform}): ${state.canAutoLaunch ? "supported" : "disabled"}`,
    ]
    return lines.join("\n")
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const cli = parseCliArgs(process.argv.slice(2))
    if (cli.help) {
        console.log("Usage: node scripts/setup-scanner.js [--check] [--mode fdd|self-contained|all] [--origin http://localhost:8787] [--skip-helper] [--force]")
        process.exit(0)
    }
    const outcome = await setupLocalScanner(cli)
    if (!outcome.checkOnly) {
        for (const item of outcome.results) {
            console.log(`[${item.status}] ${item.label} -> ${item.path}`)
        }
    }
    console.log(formatStateSummary(outcome.state))
    if (!outcome.ok) {
        process.exitCode = 1
    }
}
