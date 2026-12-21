import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Api, TurnEvent } from '../shared.ts'

const api: Api = {
  getState: () => ipcRenderer.invoke('getState'),
  chooseFolder: () => ipcRenderer.invoke('chooseFolder'),
  getBranch: (folder) => ipcRenderer.invoke('getBranch', folder),
  createGroup: (name, folder) => ipcRenderer.invoke('createGroup', name, folder),
  renameGroup: (id, name) => ipcRenderer.invoke('renameGroup', id, name),
  createThread: (groupId) => ipcRenderer.invoke('createThread', groupId),
  renameThread: (id, title) => ipcRenderer.invoke('renameThread', id, title),
  setSettled: (id, settled) => ipcRenderer.invoke('setSettled', id, settled),
  getConversation: (threadId) => ipcRenderer.invoke('getConversation', threadId),
  sendMessage: (threadId, text, settings) => ipcRenderer.invoke('sendMessage', threadId, text, settings),
  stopTurn: (threadId) => ipcRenderer.invoke('stopTurn', threadId),
  answerApproval: (threadId, approvalId, answer) =>
    ipcRenderer.invoke('answerApproval', threadId, approvalId, answer),
  onTurn: (listener) => {
    const receive = (_event: IpcRendererEvent, event: TurnEvent) => listener(event)
    ipcRenderer.on('turn', receive)
    return () => ipcRenderer.off('turn', receive)
  },
}

contextBridge.exposeInMainWorld('lemonade', api)
