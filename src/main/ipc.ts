/**
 * ipc.ts — Electron IPC handler registration (main process)
 *
 * Each handler maps a channel name (e.g. 'catches:kill') to the corresponding
 * db.ts function. The preload script (src/preload/index.ts) exposes these
 * channels to the renderer via window.api, keeping the renderer isolated from
 * Node.js APIs.
 *
 * For collaborative runs, the renderer bypasses IPC entirely and calls
 * supabaseApi directly (see src/renderer/src/lib/useApi.ts).
 */

import { ipcMain, BrowserWindow, app, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { LiveGameService } from './live/liveGame'
import { Gen6LiveService } from './live/live6'
import { createPokePaste, type PokePaste } from './pokepaste'
import { addCandiesToSave, saveStatus } from './candies'
import { replaceMoves, scanMoves } from './romEdit'
import { saveRunBackup } from './runBackup'
import { randomize, randomizerDownload, randomizerKind, type RandomizeOptions } from './randomize'
import { launchGame, launchDefaults, pickLaunchFile, type LaunchConfig, type PickKind } from './launch'
import {
  dbGetAllRuns, dbGetRun, dbCreateRun, dbUpdateRun, dbResetRun, dbDeleteRun, dbCreateCollaborativeStub,
  dbGetPlayersByRun, dbCreatePlayer, dbUpdatePlayer, dbDeletePlayer,
  dbGetCatchesByRun, dbCreateCatch, dbUpdateCatch, dbDeleteCatch, dbKillCatch, dbFailEncounter,
  dbGetSoulLinksByRun, dbCreateSoulLink, dbUpdateSoulLink, dbDeleteSoulLink,
  dbGetPartyByRun, dbReplaceParty, dbGetPartyByPlayer, dbSetPartySlot, dbClearPartySlot, dbClearAllParty,
  dbAddSoulLinkToParty, dbRemoveSoulLinkFromParty,
  dbGetNotesByRun, dbCreateNote, dbUpdateNote, dbDeleteNote,
  dbExportRun, dbImportRun,
  dbGetBattlesByRun, dbCreateBattle, dbUpdateBattle, dbDeleteBattle,
  dbGetSavedPartiesByRun, dbCreateSavedParty, dbDeleteSavedParty
} from './db'

export function registerIpcHandlers(): void {
  // ── Runs ────────────────────────────────────────────────────────────────────
  ipcMain.handle('runs:getAll', () => dbGetAllRuns())
  ipcMain.handle('runs:get', (_e, id: string) => dbGetRun(id))
  ipcMain.handle('runs:create', (_e, data) => dbCreateRun(data))
  ipcMain.handle('runs:createStub', (_e, data) => dbCreateCollaborativeStub(data))
  ipcMain.handle('runs:update', (_e, id: string, data) => dbUpdateRun(id, data))
  ipcMain.handle('runs:delete', (_e, id: string) => dbDeleteRun(id))

  ipcMain.handle('runs:reset', (_e, id: string) => dbResetRun(id))
  ipcMain.handle('runs:saveBackup', (_e, data: any) => saveRunBackup(data))
  ipcMain.handle('runs:showBackup', (_e, file: string) => shell.showItemInFolder(file))

  // Export: returns the serialized run data to the renderer (renderer triggers the download)
  ipcMain.handle('runs:export', (_e, runId: string) => {
    try {
      return { success: true, data: dbExportRun(runId) }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // Import: receives the parsed JSON from the renderer, inserts into DB
  ipcMain.handle('runs:import', (_e, data: any) => {
    try {
      const run = dbImportRun(data)
      return { success: true, run }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // ── Players ─────────────────────────────────────────────────────────────────
  ipcMain.handle('players:getByRun', (_e, runId: string) => dbGetPlayersByRun(runId))
  ipcMain.handle('players:create', (_e, data) => dbCreatePlayer(data))
  ipcMain.handle('players:update', (_e, id: string, data) => dbUpdatePlayer(id, data))
  ipcMain.handle('players:delete', (_e, id: string) => dbDeletePlayer(id))

  // ── Catches ─────────────────────────────────────────────────────────────────
  ipcMain.handle('catches:getByRun', (_e, runId: string) => dbGetCatchesByRun(runId))
  ipcMain.handle('catches:create', (_e, data) => dbCreateCatch(data))
  ipcMain.handle('catches:update', (_e, id: string, data) => dbUpdateCatch(id, data))
  ipcMain.handle('catches:delete', (_e, id: string) => dbDeleteCatch(id))
  ipcMain.handle('catches:kill', (_e, catchId: string, diedRoute: string) => dbKillCatch(catchId, diedRoute))
  ipcMain.handle('catches:failEncounter', (_e, runId: string, playerId: string, routeId: string) =>
    dbFailEncounter(runId, playerId, routeId)
  )

  // ── Soul Links ──────────────────────────────────────────────────────────────
  ipcMain.handle('soulLinks:getByRun', (_e, runId: string) => dbGetSoulLinksByRun(runId))
  ipcMain.handle('soulLinks:create', (_e, data) => dbCreateSoulLink(data))
  ipcMain.handle('soulLinks:update', (_e, id: string, data: { catchIds?: string[]; nickname?: string | null }) => dbUpdateSoulLink(id, data))
  ipcMain.handle('soulLinks:delete', (_e, id: string) => dbDeleteSoulLink(id))

  // ── Party ───────────────────────────────────────────────────────────────────
  ipcMain.handle('party:getByRun', (_e, runId: string) => dbGetPartyByRun(runId))
  ipcMain.handle('party:replaceAll', (_e, runId: string, slots: { player_id: string; slot: number; catch_id: string }[]) => dbReplaceParty(runId, slots))
  ipcMain.handle('party:getByPlayer', (_e, runId: string, playerId: string) => dbGetPartyByPlayer(runId, playerId))
  ipcMain.handle('party:setSlot', (_e, runId: string, playerId: string, slot: number, catchId: string) => dbSetPartySlot(runId, playerId, slot, catchId))
  ipcMain.handle('party:clearSlot', (_e, runId: string, playerId: string, slot: number) => dbClearPartySlot(runId, playerId, slot))
  ipcMain.handle('party:clearAll', (_e, runId: string, playerId: string) => dbClearAllParty(runId, playerId))
  ipcMain.handle('party:addSoulLink', (_e, runId: string, catchId: string) => dbAddSoulLinkToParty(runId, catchId))
  ipcMain.handle('party:removeSoulLink', (_e, runId: string, catchId: string) => dbRemoveSoulLinkFromParty(runId, catchId))

  // ── Notes ───────────────────────────────────────────────────────────────────
  ipcMain.handle('notes:getByRun', (_e, runId: string) => dbGetNotesByRun(runId))
  ipcMain.handle('notes:create', (_e, data) => dbCreateNote(data))
  ipcMain.handle('notes:update', (_e, id: string, content: string) => dbUpdateNote(id, content))
  ipcMain.handle('notes:delete', (_e, id: string) => dbDeleteNote(id))

  // ── Battle Records ──────────────────────────────────────────────────────────
  ipcMain.handle('battles:getByRun', (_e, runId: string) => dbGetBattlesByRun(runId))
  ipcMain.handle('battles:create', (_e, data) => dbCreateBattle(data))
  ipcMain.handle('battles:update', (_e, id: string, data) => dbUpdateBattle(id, data))
  ipcMain.handle('battles:delete', (_e, id: string) => dbDeleteBattle(id))

  // ── Saved Parties ───────────────────────────────────────────────────────────
  ipcMain.handle('savedParties:getByRun', (_e, runId: string) => dbGetSavedPartiesByRun(runId))
  ipcMain.handle('savedParties:create', (_e, data) => dbCreateSavedParty(data))
  ipcMain.handle('savedParties:delete', (_e, id: string) => dbDeleteSavedParty(id))

  // ── Live game (RetroArch for DS games, Citra for 3DS games) ─────────────────
  // State changes are pushed to every window on 'live:state'. One reader runs at a time.
  // What the live reader learned about where the game keeps a battle's location
  const learnedFile = path.join(app.getPath('userData'), 'live-location.json')
  const sendState = (state: unknown) => {
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send('live:state', state)
  }
  const liveDs = new LiveGameService((state) => { if (live === liveDs) sendState(state) }, {
    load: () => { try { return JSON.parse(fs.readFileSync(learnedFile, 'utf8')) } catch { return null } },
    save: (value) => { try { fs.writeFileSync(learnedFile, JSON.stringify(value)) } catch { /* not worth failing over */ } },
  })
  const learned3dsFile = path.join(app.getPath('userData'), 'live-location-3ds.json')
  const live3ds = new Gen6LiveService((state) => { if (live === live3ds) sendState(state) }, {
    load: () => { try { return JSON.parse(fs.readFileSync(learned3dsFile, 'utf8')) } catch { return null } },
    save: (value) => { try { fs.writeFileSync(learned3dsFile, JSON.stringify(value)) } catch { /* not worth failing over */ } },
  })
  let live: LiveGameService | Gen6LiveService = liveDs
  ipcMain.handle('live:getState', () => live.getState())
  ipcMain.handle('live:start', (_e, host?: string, port?: number, system?: 'ds' | '3ds', gameFile?: string) => {
    const next = system === '3ds' ? live3ds : liveDs
    if (next !== live) { live.stop(); live = next }
    if (live === liveDs) liveDs.start(host, port, gameFile)
    else live.start(host, port)
  })
  ipcMain.handle('live:stop', () => live.stop())
  ipcMain.handle('live:forget', () => { liveDs.forget(); live3ds.forget() })
  ipcMain.handle('live:rescan', () => live.rescan())
  ipcMain.handle('live:select', (_e, address: number) => live.select(address))
  ipcMain.handle('live:debugDump', () => live.debugDump())
  ipcMain.handle('live:teachLocation', (_e, location: number) => (live instanceof Gen6LiveService ? live.teachLocation(location) : false))

  // ── Pokémon Showdown ──────────────────────────────────────────────────────
  ipcMain.handle('showdown:pokepaste', (_e, paste: PokePaste) => createPokePaste(paste))

  ipcMain.handle('game:launch', (_e, config: LaunchConfig) => launchGame(config))
  ipcMain.handle('game:defaults', (_e, system: 'ds' | '3ds') => launchDefaults(system))
  ipcMain.handle('game:saveStatus', (_e, config: LaunchConfig, gameId: string) => saveStatus(config, gameId))
  // One at a time: a second press while the first is closing the game would find it half done
  let adding: Promise<{ backup: string }> | null = null
  ipcMain.handle('game:addCandies', (_e, config: LaunchConfig, gameId: string) => {
    live.stop()
    return (adding ??= addCandiesToSave(config, gameId).finally(() => { adding = null }))
  })
  ipcMain.handle('game:scanMoves', (_e, config: LaunchConfig) => scanMoves(config))
  ipcMain.handle('game:replaceMoves', (_e, config: LaunchConfig) => replaceMoves(config))
  ipcMain.handle('game:randomizerDownload', () => randomizerDownload())
  ipcMain.handle('game:randomizerKind', (_e, jar: string) => randomizerKind(jar))
  ipcMain.handle('game:randomize', (_e, options: RandomizeOptions) => randomize(options))
  ipcMain.handle('game:pick', (e, kind: PickKind, current?: string) => pickLaunchFile(BrowserWindow.fromWebContents(e.sender), kind, current))
}

