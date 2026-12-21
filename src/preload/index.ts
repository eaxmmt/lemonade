import { contextBridge, ipcRenderer } from 'electron'
import type { Api } from '../shared.ts'

const api: Api = {
  getState: () => ipcRenderer.invoke('getState'),
  chooseFolder: () => ipcRenderer.invoke('chooseFolder'),
  createGroup: (name, folder) => ipcRenderer.invoke('createGroup', name, folder),
  renameGroup: (id, name) => ipcRenderer.invoke('renameGroup', id, name),
  createThread: (groupId) => ipcRenderer.invoke('createThread', groupId),
  renameThread: (id, title) => ipcRenderer.invoke('renameThread', id, title),
  setSettled: (id, settled) => ipcRenderer.invoke('setSettled', id, settled),
}

contextBridge.exposeInMainWorld('lemonade', api)
