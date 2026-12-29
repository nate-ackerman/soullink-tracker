import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

const api = {
  runs: {
    getAll: () => ipcRenderer.invoke('runs:getAll'),
    get: (id: string) => ipcRenderer.invoke('runs:get', id),
    create: (data: any) => ipcRenderer.invoke('runs:create', data),
    createStub: (data: any) => ipcRenderer.invoke('runs:createStub', data),
    update: (id: string, data: any) => ipcRenderer.invoke('runs:update', id, data),
    delete: (id: string) => ipcRenderer.invoke('runs:delete', id),
    reset: (id: string) => ipcRenderer.invoke('runs:reset', id),
    saveBackup: (data: any) => ipcRenderer.invoke('runs:saveBackup', data),
    showBackup: (file: string) => ipcRenderer.invoke('runs:showBackup', file),
    exportRun: (id: string) => ipcRenderer.invoke('runs:export', id),
    importRun: (data: any) => ipcRenderer.invoke('runs:import', data)
  },
  players: {
    getByRun: (runId: string) => ipcRenderer.invoke('players:getByRun', runId),
    create: (data: any) => ipcRenderer.invoke('players:create', data),
    update: (id: string, data: any) => ipcRenderer.invoke('players:update', id, data),
    delete: (id: string) => ipcRenderer.invoke('players:delete', id)
  },
  catches: {
    getByRun: (runId: string) => ipcRenderer.invoke('catches:getByRun', runId),
    create: (data: any) => ipcRenderer.invoke('catches:create', data),
    update: (id: string, data: any) => ipcRenderer.invoke('catches:update', id, data),
    delete: (id: string) => ipcRenderer.invoke('catches:delete', id),
    kill: (catchId: string, diedRoute: string) => ipcRenderer.invoke('catches:kill', catchId, diedRoute),
    failEncounter: (runId: string, playerId: string, routeId: string) =>
      ipcRenderer.invoke('catches:failEncounter', runId, playerId, routeId)
  },
  soulLinks: {
    getByRun: (runId: string) => ipcRenderer.invoke('soulLinks:getByRun', runId),
    create: (data: any) => ipcRenderer.invoke('soulLinks:create', data),
    update: (id: string, data: { catchIds?: string[]; nickname?: string | null }) => ipcRenderer.invoke('soulLinks:update', id, data),
    delete: (id: string) => ipcRenderer.invoke('soulLinks:delete', id)
  },
  party: {
    getByRun: (runId: string) => ipcRenderer.invoke('party:getByRun', runId),
    replaceAll: (runId: string, slots: { player_id: string; slot: number; catch_id: string }[]) =>
      ipcRenderer.invoke('party:replaceAll', runId, slots),
    getByPlayer: (runId: string, playerId: string) => ipcRenderer.invoke('party:getByPlayer', runId, playerId),
    setSlot: (runId: string, playerId: string, slot: number, catchId: string) =>
      ipcRenderer.invoke('party:setSlot', runId, playerId, slot, catchId),
    clearSlot: (runId: string, playerId: string, slot: number) =>
      ipcRenderer.invoke('party:clearSlot', runId, playerId, slot),
    clearAll: (runId: string, playerId: string) => ipcRenderer.invoke('party:clearAll', runId, playerId),
    addSoulLink: (runId: string, catchId: string) => ipcRenderer.invoke('party:addSoulLink', runId, catchId),
    removeSoulLink: (runId: string, catchId: string) => ipcRenderer.invoke('party:removeSoulLink', runId, catchId)
  },
  notes: {
    getByRun: (runId: string) => ipcRenderer.invoke('notes:getByRun', runId),
    create: (data: any) => ipcRenderer.invoke('notes:create', data),
    update: (id: string, content: string) => ipcRenderer.invoke('notes:update', id, content),
    delete: (id: string) => ipcRenderer.invoke('notes:delete', id)
  },
  battles: {
    getByRun: (runId: string) => ipcRenderer.invoke('battles:getByRun', runId),
    create: (data: any) => ipcRenderer.invoke('battles:create', data),
    update: (id: string, data: any) => ipcRenderer.invoke('battles:update', id, data),
    delete: (id: string) => ipcRenderer.invoke('battles:delete', id)
  },
  savedParties: {
    getByRun: (runId: string) => ipcRenderer.invoke('savedParties:getByRun', runId),
    create: (data: any) => ipcRenderer.invoke('savedParties:create', data),
    delete: (id: string) => ipcRenderer.invoke('savedParties:delete', id)
  },
  live: {
    getState: () => ipcRenderer.invoke('live:getState'),
    start: (host?: string, port?: number, system?: 'ds' | '3ds', gameFile?: string) => ipcRenderer.invoke('live:start', host, port, system, gameFile),
    stop: () => ipcRenderer.invoke('live:stop'),
    forget: () => ipcRenderer.invoke('live:forget'),
    rescan: () => ipcRenderer.invoke('live:rescan'),
    select: (address: number) => ipcRenderer.invoke('live:select', address),
    debugDump: () => ipcRenderer.invoke('live:debugDump'),
    teachLocation: (location: number) => ipcRenderer.invoke('live:teachLocation', location),
    /** Subscribes to state pushes; returns an unsubscribe function */
    onState: (fn: (state: unknown) => void) => {
      const listener = (_e: unknown, state: unknown) => fn(state)
      ipcRenderer.on('live:state', listener)
      return () => { ipcRenderer.removeListener('live:state', listener) }
    }
  },
  showdown: {
    pokepaste: (paste: { title: string; paste: string; notes: string }) => ipcRenderer.invoke('showdown:pokepaste', paste)
  },
  update: {
    getState: () => ipcRenderer.invoke('update:getState'),
    check: () => ipcRenderer.invoke('update:check'),
    install: () => ipcRenderer.invoke('update:install'),
    openPage: () => ipcRenderer.invoke('update:openPage'),
    onState: (fn: (state: unknown) => void) => {
      const listener = (_e: unknown, state: unknown) => fn(state)
      ipcRenderer.on('update:state', listener)
      return () => { ipcRenderer.removeListener('update:state', listener) }
    }
  },
  game: {
    launch: (config: { emulator: string; core?: string; game: string }) => ipcRenderer.invoke('game:launch', config),
    defaults: (system: 'ds' | '3ds') => ipcRenderer.invoke('game:defaults', system),
    pick: (kind: 'emulator' | 'core' | 'game' | 'save' | 'randomizer' | 'settings' | 'clean' | 'folder', current?: string) => ipcRenderer.invoke('game:pick', kind, current),
    saveStatus: (config: { emulator: string; core?: string; game: string; save?: string }, gameId: string) => ipcRenderer.invoke('game:saveStatus', config, gameId),
    addCandies: (config: { emulator: string; core?: string; game: string; save?: string }, gameId: string) => ipcRenderer.invoke('game:addCandies', config, gameId),
    scanMoves: (config: { emulator: string; core?: string; game: string }) => ipcRenderer.invoke('game:scanMoves', config),
    replaceMoves: (config: { emulator: string; core?: string; game: string }) => ipcRenderer.invoke('game:replaceMoves', config),
    randomizerDownload: () => ipcRenderer.invoke('game:randomizerDownload'),
    randomizerKind: (jar: string) => ipcRenderer.invoke('game:randomizerKind', jar),
    randomize: (options: { jar: string; settings: string; source: string; name?: string; folder?: string; runName: string; gameId: string; replaceMoves: boolean; newSave?: boolean; seed?: string; log: boolean; launch?: { emulator: string; core?: string; game: string } }) => ipcRenderer.invoke('game:randomize', options)
  }
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in d.ts)
  window.electron = electronAPI
  // @ts-ignore (define in d.ts)
  window.api = api
}
