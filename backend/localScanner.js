import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { createReadStream, existsSync } from "node:fs"
import { mkdir, readFile, stat, writeFile } from "node:fs/promises"
import path from "node:path"

/**
 * Structured error thrown by local scanner validation and launch operations.
 */
export class LocalScannerError extends Error {
    /**
     * @param {number} status HTTP status code associated with this failure
     * @param {string} code Machine-readable failure code
     * @param {string} message Human-readable error message
     */
    constructor(status, code, message) {
        super(message)
        this.name = "LocalScannerError"
        this.status = status
        this.code = code
    }
}

function normalizeOrigin(baseOrigin) {
    const fallback = "http://localhost:8787"
    const raw = String(baseOrigin ?? "").trim()
    if (!raw) {
        return fallback
    }
    try {
        return new URL(raw).origin
    } catch {
        return raw.replace(/\/+$/, "") || fallback
    }
}

function dedupeUrls(urls) {
    const result = []
    const seen = new Set()
    for (const url of urls) {
        const text = String(url ?? "").trim()
        if (!text || seen.has(text)) {
            continue
        }
        seen.add(text)
        result.push(text)
    }
    return result
}

/**
 * Read and parse scanner-manifest.json and helper-manifest.json from config/.
 * @param {string} rootDir Repository root directory
 * @returns {Promise<{ scannerManifest: object, helperManifest: object }>}
 */
export async function loadScannerManifests(rootDir) {
    const scannerPath = path.join(rootDir, "config", "scanner-manifest.json")
    const helperPath = path.join(rootDir, "config", "helper-manifest.json")
    const [scannerRaw, helperRaw] = await Promise.all([
        readFile(scannerPath, "utf8"),
        readFile(helperPath, "utf8"),
    ])
    return {
        scannerManifest: JSON.parse(scannerRaw),
        helperManifest: JSON.parse(helperRaw),
    }
}

/**
 * Clone scanner manifest so each package places its local relative archive URL first.
 * Does not mutate the input object.
 * @param {object} scannerManifest
 * @returns {object}
 */
export function buildLocalFirstScannerManifest(scannerManifest) {
    const version = String(scannerManifest?.scannerVersion ?? "").trim()
    const packages = Array.isArray(scannerManifest?.packages) ? scannerManifest.packages : []
    return {
        ...scannerManifest,
        packages: packages.map(packageInfo => {
            const urls = Array.isArray(packageInfo?.packageUrls) ? packageInfo.packageUrls : []
            const existingRelative = urls.find(url => String(url).startsWith("./"))
            const firstRemoteZip = urls
                .map(url => {
                    try {
                        return path.posix.basename(new URL(String(url)).pathname)
                    } catch {
                        return ""
                    }
                })
                .find(Boolean)
            const localUrl = existingRelative ?? (version && firstRemoteZip ? `./${version}/${firstRemoteZip}` : "")
            return {
                ...packageInfo,
                packageUrls: dedupeUrls(localUrl ? [localUrl, ...urls] : urls),
            }
        }),
    }
}

/**
 * Clone helper manifest so the local server download URL is listed first.
 * Does not mutate the input object.
 * @param {object} helperManifest
 * @param {string} [baseOrigin]
 * @returns {object}
 */
export function buildLocalFirstHelperManifest(helperManifest, baseOrigin = "http://localhost:8787") {
    const version = String(helperManifest?.version ?? "").trim()
    const normalizedOrigin = normalizeOrigin(baseOrigin)
    const urls = Array.isArray(helperManifest?.packageUrls) ? helperManifest.packageUrls : []
    const localUrl = version
        ? `${normalizedOrigin}/downloads/zzz-scanner/helper/${version}/ZZZ-Scanner-Helper.exe`
        : ""
    return {
        ...helperManifest,
        packageUrls: dedupeUrls(localUrl ? [localUrl, ...urls] : urls),
    }
}

/**
 * Resolve staging paths under downloads/zzz-scanner for manifests, Helper, and packages.
 * @param {string} rootDir
 * @param {{ downloadsDir?: string, scannerManifest?: object, helperManifest?: object }} [options]
 */
export async function resolveLocalScannerPaths(rootDir, options = {}) {
    const downloadsDir = options.downloadsDir
        ? path.resolve(options.downloadsDir)
        : path.join(rootDir, "downloads")
    const manifests = options.scannerManifest && options.helperManifest
        ? { scannerManifest: options.scannerManifest, helperManifest: options.helperManifest }
        : await loadScannerManifests(rootDir)

    const { scannerManifest, helperManifest } = manifests
    const scannerVersion = String(scannerManifest.scannerVersion ?? "").trim()
    const helperVersion = String(helperManifest.version ?? "").trim()
    const scannerRoot = path.join(downloadsDir, "zzz-scanner")
    const helperDir = path.join(scannerRoot, "helper", helperVersion)
    const helperExePath = path.join(helperDir, "ZZZ-Scanner-Helper.exe")
    const helperDownloadUrl = `/downloads/zzz-scanner/helper/${helperVersion}/ZZZ-Scanner-Helper.exe`

    const packages = (Array.isArray(scannerManifest.packages) ? scannerManifest.packages : []).map(packageInfo => {
        const urls = Array.isArray(packageInfo.packageUrls) ? packageInfo.packageUrls : []
        const relativeUrl = urls.find(url => String(url).startsWith("./"))
        const zipName = relativeUrl
            ? path.posix.basename(String(relativeUrl))
            : urls
                .map(url => {
                    try {
                        return path.posix.basename(new URL(String(url)).pathname)
                    } catch {
                        return ""
                    }
                })
                .find(Boolean) ?? `${packageInfo.id}.zip`
        const zipPath = relativeUrl
            ? path.resolve(scannerRoot, relativeUrl)
            : path.join(scannerRoot, scannerVersion, zipName)
        return {
            id: String(packageInfo.id),
            mode: String(packageInfo.mode),
            zipName,
            zipPath,
            size: Number(packageInfo.size),
            sha256: String(packageInfo.sha256 ?? "").toLowerCase(),
            packageUrls: urls.map(String),
        }
    })

    return {
        rootDir,
        downloadsDir,
        scannerRoot,
        scannerVersion,
        helperVersion,
        scannerManifest,
        helperManifest,
        manifestPath: path.join(scannerRoot, "manifest.json"),
        helperManifestPath: path.join(scannerRoot, "helper-manifest.json"),
        helperDir,
        helperExePath,
        helperDownloadUrl,
        sourceProjectPath: path.join(rootDir, "scanner", "ZZZ-Scanner.Next.csproj"),
        packages,
    }
}

/**
 * Verify a file on disk matches the expected byte length and SHA-256 hex digest.
 * @param {string} filePath
 * @param {string} expectedSha256
 * @param {number} expectedSize
 * @returns {Promise<{ ok: boolean, exists: boolean, actualSize: number, actualSha256: string }>}
 */
export async function verifyFileIntegrity(filePath, expectedSha256, expectedSize) {
    if (!existsSync(filePath)) {
        return { ok: false, exists: false, actualSize: 0, actualSha256: "" }
    }
    const fileStat = await stat(filePath).catch(() => null)
    if (!fileStat || !fileStat.isFile()) {
        return { ok: false, exists: false, actualSize: 0, actualSha256: "" }
    }
    const actualSize = fileStat.size
    const actualSha256 = await new Promise((resolve, reject) => {
        const hash = createHash("sha256")
        createReadStream(filePath)
            .on("data", chunk => hash.update(chunk))
            .on("error", reject)
            .on("end", () => resolve(hash.digest("hex").toLowerCase()))
    })
    const expectedHex = String(expectedSha256 ?? "").toLowerCase()
    const ok = actualSize === Number(expectedSize) && actualSha256 === expectedHex
    return { ok, exists: true, actualSize, actualSha256 }
}

/**
 * Ensure local-first manifest.json and helper-manifest.json exist under downloads/zzz-scanner/.
 * Never modifies config/.
 * @param {string} rootDir
 * @param {{ downloadsDir?: string, baseOrigin?: string }} [options]
 */
export async function ensureLocalScannerManifests(rootDir, options = {}) {
    const paths = await resolveLocalScannerPaths(rootDir, options)
    await mkdir(paths.scannerRoot, { recursive: true })
    const localScannerManifest = buildLocalFirstScannerManifest(paths.scannerManifest)
    const localHelperManifest = buildLocalFirstHelperManifest(paths.helperManifest, options.baseOrigin)
    await Promise.all([
        writeFile(paths.manifestPath, `${JSON.stringify(localScannerManifest, null, 2)}\n`, "utf8"),
        writeFile(paths.helperManifestPath, `${JSON.stringify(localHelperManifest, null, 2)}\n`, "utf8"),
    ])
    return {
        manifestPath: paths.manifestPath,
        helperManifestPath: paths.helperManifestPath,
        scannerManifest: localScannerManifest,
        helperManifest: localHelperManifest,
    }
}

/**
 * Inspect vendored source, staged Helper binary, local manifests, and staged scanner archives.
 * @param {string} rootDir
 * @param {{ downloadsDir?: string, platform?: string }} [options]
 */
export async function inspectLocalScannerState(rootDir, options = {}) {
    const platform = options.platform ?? process.platform
    const paths = await resolveLocalScannerPaths(rootDir, options)
    const helperCheck = await verifyFileIntegrity(
        paths.helperExePath,
        paths.helperManifest.sha256,
        paths.helperManifest.size,
    )
    const packageStates = await Promise.all(
        paths.packages.map(async pkg => {
            const check = await verifyFileIntegrity(pkg.zipPath, pkg.sha256, pkg.size)
            return {
                id: pkg.id,
                mode: pkg.mode,
                zipName: pkg.zipName,
                installed: check.ok,
                expectedSize: pkg.size,
            }
        }),
    )

    const sourcePresent = existsSync(paths.sourceProjectPath)
    const helperInstalled = helperCheck.ok
    const manifestReady = existsSync(paths.manifestPath)
    const helperManifestReady = existsSync(paths.helperManifestPath)

    return {
        ok: true,
        platform,
        sourcePresent,
        scannerVersion: paths.scannerVersion,
        helperVersion: paths.helperVersion,
        helperInstalled,
        helperDownloadUrl: helperInstalled ? paths.helperDownloadUrl : null,
        manifestReady,
        helperManifestReady,
        canAutoLaunch: platform === "win32" && helperInstalled,
        packages: packageStates,
    }
}

/**
 * Validate platform & staged Helper binary, refresh local manifests, and launch ZZZ-Scanner-Helper.exe.
 * @param {{ rootDir: string, downloadsDir?: string, baseOrigin?: string, platform?: string, spawnImpl?: typeof spawn, allowUnverified?: boolean }} options
 */
export async function launchLocalHelper(options = {}) {
    const {
        rootDir,
        downloadsDir,
        baseOrigin = "http://localhost:8787",
        platform = process.platform,
        spawnImpl = spawn,
        allowUnverified = false,
    } = options

    if (platform !== "win32") {
        throw new LocalScannerError(
            400,
            "UNSUPPORTED_PLATFORM",
            "内置扫描助手仅支持在 Windows 平台上自动启动。",
        )
    }

    const paths = await resolveLocalScannerPaths(rootDir, { downloadsDir })
    const integrity = await verifyFileIntegrity(
        paths.helperExePath,
        paths.helperManifest.sha256,
        paths.helperManifest.size,
    )

    if (!integrity.exists) {
        throw new LocalScannerError(
            404,
            "HELPER_NOT_STAGED",
            "本机尚未安装内置扫描助手，请先在项目目录运行 npm run scanner:setup。",
        )
    }

    if (!integrity.ok && !allowUnverified) {
        throw new LocalScannerError(
            409,
            "HELPER_CHECKSUM_MISMATCH",
            "本机扫描助手文件校验失败，请运行 npm run scanner:setup --force 重新下载。",
        )
    }

    const normalizedOrigin = normalizeOrigin(baseOrigin)
    await ensureLocalScannerManifests(rootDir, {
        downloadsDir: paths.downloadsDir,
        baseOrigin: normalizedOrigin,
    })

    const child = spawnImpl(paths.helperExePath, [], {
        cwd: paths.helperDir,
        detached: true,
        windowsHide: false,
        stdio: "ignore",
        env: {
            ...process.env,
            ZZZ_SCANNER_DOWNLOAD_BASE: normalizedOrigin,
        },
    })
    child?.unref?.()

    return {
        ok: true,
        launched: true,
        pid: child?.pid ?? null,
        helperVersion: paths.helperVersion,
        downloadBase: normalizedOrigin,
    }
}
