/**
 * updater.ts — keeps the tracker up to date from its GitHub releases.
 *
 * Checks the latest release a few seconds after start and every few hours.
 * When it's newer, the installer for this computer is downloaded in the
 * background (by the tracker itself, so the system doesn't mark it as from
 * the internet: no quarantine on a Mac, no SmartScreen warning on Windows),
 * then "Restart to update" installs it:
 *
 *  - Windows: the NSIS installer runs silently (`/S --updated --force-run`)
 *    once the tracker has quit, and starts the new version.
 *  - Mac: a small script waits for the tracker to quit, copies the app out of
 *    the downloaded DMG over the one in place (keeping the old one until the
 *    copy is done), clears any quarantine and opens it. The builds aren't
 *    signed, so macOS's own updater can't be used; this needs the app to be
 *    somewhere it can write (Applications, not the DMG or Downloads straight
 *    from the browser).
 *
 * Anything else (Linux, a Mac app it can't replace, a failed download) gets
 * the release page to download from by hand.
 */
import { spawn as nodeSpawn } from 'child_process'
import { createWriteStream, promises as fs } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'

export const RELEASES_API = 'https://api.github.com/repos/nate-ackerman/soullink-tracker/releases/latest'
export const RELEASES_PAGE = 'https://github.com/nate-ackerman/soullink-tracker/releases/latest'
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000
const FIRST_CHECK_MS = 5000

export type UpdateStatus = 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'error'

export interface UpdateState {
  status: UpdateStatus
  /** This version */
  current: string
  /** The newer version, once one is found */
  version: string | null
  /** 0–1 while downloading */
  progress: number | null
  /** Where to download it by hand */
  releaseUrl: string
  /** Why it can't update itself (then the release page is offered), or what went wrong */
  message: string | null
  /** Whether it can download and install by itself */
  canInstall: boolean
  checkedAt: number | null
}

interface ReleaseAsset { name: string; browser_download_url: string; size: number; state?: string }
interface Release { tag_name: string; html_url: string; draft?: boolean; prerelease?: boolean; assets: ReleaseAsset[] }

export interface UpdaterDeps {
  version: string
  platform: NodeJS.Platform
  arch: string
  /** The running app's path (app.getAppPath()): inside the .app on a Mac */
  appPath: string
  /** Whether this is an installed build (not `npm run dev`) */
  packaged: boolean
  pid: number
  fetch: (url: string, init?: { headers?: Record<string, string> }) => Promise<Response>
  spawn?: typeof nodeSpawn
  quit: () => void
  downloadDir?: string
  onState: (state: UpdateState) => void
}

/** a > b for versions like 1.2.3 (a leading v is ignored) */
export function newerVersion(a: string, b: string): boolean {
  const parse = (v: string) => v.replace(/^v/, '').split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0)
  const [x, y] = [parse(a), parse(b)]
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}

/** This computer's installer in a release: the Windows setup .exe, or the Mac DMG for this CPU */
export function pickAsset(assets: ReleaseAsset[], platform: NodeJS.Platform, arch: string): ReleaseAsset | null {
  const ready = assets.filter((a) => !a.state || a.state === 'uploaded')
  if (platform === 'win32') return ready.find((a) => /setup.*\.exe$/i.test(a.name)) ?? ready.find((a) => /\.exe$/i.test(a.name)) ?? null
  if (platform === 'darwin') {
    const want = arch === 'arm64' ? 'arm64' : 'x64'
    return ready.find((a) => a.name.toLowerCase().endsWith('.dmg') && a.name.includes(want)) ?? null
  }
  return null
}

/** The .app bundle the running app is in, from its app path (…/X.app/Contents/Resources/app.asar) */
export function macBundle(appPath: string): string | null {
  const m = /^(.*?\.app)(\/|$)/.exec(appPath)
  return m ? m[1] : null
}

/** The script that swaps the Mac app for the one in the DMG once the tracker has quit */
export const MAC_INSTALL_SCRIPT = `#!/bin/bash
# Waits for the tracker to quit, puts the new app in place of the old one, and opens it.
pid="$1"; dmg="$2"; app="$3"
for _ in $(seq 1 120); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
mnt="$(mktemp -d)"
hdiutil attach -nobrowse -noautoopen -readonly -mountpoint "$mnt" "$dmg" >/dev/null || { open "$app"; exit 1; }
src="$(ls -d "$mnt"/*.app 2>/dev/null | head -n 1)"
if [ -n "$src" ]; then
  rm -rf "$app.old"
  if mv "$app" "$app.old"; then
    if ditto "$src" "$app"; then rm -rf "$app.old"; else rm -rf "$app"; mv "$app.old" "$app"; fi
  fi
fi
hdiutil detach "$mnt" -quiet || hdiutil detach "$mnt" -force -quiet
rmdir "$mnt" 2>/dev/null
xattr -cr "$app" 2>/dev/null
rm -f "$dmg"
open "$app"
`

export class UpdateService {
  private state: UpdateState
  private timer: ReturnType<typeof setInterval> | null = null
  private file: string | null = null
  private asset: ReleaseAsset | null = null
  private busy = false

  constructor(private deps: UpdaterDeps) {
    this.state = {
      status: 'idle', current: deps.version, version: null, progress: null, releaseUrl: RELEASES_PAGE,
      message: null, canInstall: false, checkedAt: null,
    }
  }

  getState(): UpdateState { return this.state }

  private update(patch: Partial<UpdateState>): void {
    this.state = { ...this.state, ...patch }
    this.deps.onState(this.state)
  }

  /** Checks soon after start and every few hours (installed builds only) */
  startSchedule(): void {
    if (!this.deps.packaged || this.timer) return
    setTimeout(() => { void this.check(true) }, FIRST_CHECK_MS)
    this.timer = setInterval(() => { void this.check(true) }, CHECK_EVERY_MS)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  /** Why this copy can't replace itself, if it can't */
  private cantInstall(): string | null {
    const { platform, appPath, packaged } = this.deps
    if (!packaged) return 'This is a development build: download the new version by hand.'
    if (platform === 'win32') return null
    if (platform === 'darwin') {
      const bundle = macBundle(appPath)
      if (!bundle) return 'Couldn\'t tell where the app is installed.'
      if (bundle.includes('/AppTranslocation/') || bundle.startsWith('/Volumes/')) {
        return 'Move Soul Link Tracker to your Applications folder first: macOS runs it from a read-only place where it is now.'
      }
      return null
    }
    return 'Updating by itself isn\'t available on this system.'
  }

  /**
   * Looks for a newer release. With `download`, fetches it in the background
   * when it can install it. Resolves to the state after.
   */
  async check(download = false): Promise<UpdateState> {
    if (this.busy) return this.state
    if (this.state.status === 'downloading' || this.state.status === 'ready') return this.state
    this.busy = true
    this.update({ status: 'checking', message: null })
    try {
      const res = await this.deps.fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'SoulLinkTracker-Updater' } })
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
      const release = (await res.json()) as Release
      const version = release.tag_name.replace(/^v/, '')
      if (release.draft || release.prerelease || !newerVersion(version, this.deps.version)) {
        this.update({ status: 'current', version: null, checkedAt: Date.now() })
        return this.state
      }
      const asset = pickAsset(release.assets, this.deps.platform, this.deps.arch)
      const blocked = this.cantInstall()
      // A release still being built may not have this computer's installer yet: look again later
      if (!asset && !blocked && (this.deps.platform === 'win32' || this.deps.platform === 'darwin')) {
        this.update({ status: 'current', version: null, checkedAt: Date.now() })
        return this.state
      }
      let canInstall = !!asset && !blocked
      if (canInstall && this.deps.platform === 'darwin') canInstall = await this.macWritable()
      this.asset = asset
      this.update({
        status: 'available', version, releaseUrl: release.html_url || RELEASES_PAGE, checkedAt: Date.now(), canInstall,
        message: canInstall ? null : blocked ?? 'The tracker can\'t write where it\'s installed, so it can\'t replace itself: download the new version by hand.',
      })
    } catch (err) {
      this.update({ status: 'error', message: `Couldn't check for updates: ${(err as Error).message}`, checkedAt: Date.now() })
      return this.state
    } finally {
      this.busy = false
    }
    if (download && this.state.canInstall) await this.download()
    return this.state
  }

  private async macWritable(): Promise<boolean> {
    const bundle = macBundle(this.deps.appPath)
    if (!bundle) return false
    try {
      await fs.access(dirname(bundle), 2 /* W_OK */)
      await fs.access(bundle, 2)
      return true
    } catch {
      return false
    }
  }

  /** Downloads the installer found by check() */
  async download(): Promise<UpdateState> {
    const asset = this.asset
    if (!asset || !this.state.canInstall || this.state.status === 'downloading' || this.state.status === 'ready') return this.state
    this.update({ status: 'downloading', progress: 0, message: null })
    const dir = this.deps.downloadDir ?? join(tmpdir(), 'soul-link-tracker-update')
    const file = join(dir, asset.name.replace(/[^\w.-]/g, '_'))
    try {
      await fs.mkdir(dir, { recursive: true })
      const res = await this.deps.fetch(asset.browser_download_url, { headers: { 'User-Agent': 'SoulLinkTracker-Updater' } })
      if (!res.ok || !res.body) throw new Error(`the download answered ${res.status}`)
      const total = Number(res.headers.get('content-length')) || asset.size || 0
      const out = createWriteStream(file)
      const reader = res.body.getReader()
      let got = 0
      let lastShown = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        got += value.length
        if (!out.write(value)) await new Promise<void>((r) => out.once('drain', () => r()))
        const progress = total ? Math.min(1, got / total) : null
        if (progress !== null && progress - lastShown >= 0.02) { lastShown = progress; this.update({ progress }) }
      }
      await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())))
      if (asset.size && got !== asset.size) throw new Error(`got ${got} of ${asset.size} bytes`)
      this.file = file
      this.update({ status: 'ready', progress: 1 })
    } catch (err) {
      await fs.rm(file, { force: true }).catch(() => {})
      this.update({ status: 'available', progress: null, canInstall: false, message: `The download didn't finish (${(err as Error).message}): download it by hand instead.` })
    }
    return this.state
  }

  /** Quits and installs the downloaded update; the new version starts by itself */
  async install(): Promise<void> {
    if (this.state.status !== 'ready' || !this.file) return
    const spawn = this.deps.spawn ?? nodeSpawn
    if (this.deps.platform === 'win32') {
      spawn(this.file, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore' }).unref()
    } else if (this.deps.platform === 'darwin') {
      const bundle = macBundle(this.deps.appPath)!
      const script = join(dirname(this.file), 'install-update.sh')
      await fs.writeFile(script, MAC_INSTALL_SCRIPT, { mode: 0o755 })
      spawn('/bin/bash', [script, String(this.deps.pid), this.file, bundle], { detached: true, stdio: 'ignore' }).unref()
    } else {
      return
    }
    this.deps.quit()
  }
}
