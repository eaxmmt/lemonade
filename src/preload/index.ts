import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Api, TurnEvent } from '../shared.ts'

const api: Api = {
  getState: () => ipcRenderer.invoke('getState'),
  listVault: (choose) => ipcRenderer.invoke('listVault', choose),
  takeScreenshot: (root) => ipcRenderer.invoke('takeScreenshot', root),
  readScreenshot: (root, file) => ipcRenderer.invoke('readScreenshot', root, file),
  readNote: (root, file) => ipcRenderer.invoke('readNote', root, file),
  getSkills: () => ipcRenderer.invoke('getSkills'),
  createSkill: (title, description) => ipcRenderer.invoke('createSkill', title, description),
  chooseFolder: () => ipcRenderer.invoke('chooseFolder'),
  isFolder: (folder) => ipcRenderer.invoke('isFolder', folder),
  getBranch: (folder) => ipcRenderer.invoke('getBranch', folder),
  openFile: (folder, file, line) => ipcRenderer.invoke('openFile', folder, file, line),
  createGroup: (name, folder, placeId) => ipcRenderer.invoke('createGroup', name, folder, placeId),
  renameGroup: (id, name) => ipcRenderer.invoke('renameGroup', id, name),
  setFolder: (groupId, folder) => ipcRenderer.invoke('setFolder', groupId, folder),
  setPinned: (groupId, pinned) => ipcRenderer.invoke('setPinned', groupId, pinned),
  createThread: (groupId) => ipcRenderer.invoke('createThread', groupId),
  handOff: (threadId) => ipcRenderer.invoke('handOff', threadId),
  setSettled: (id, settled) => ipcRenderer.invoke('setSettled', id, settled),
  setAccess: (id, access) => ipcRenderer.invoke('setAccess', id, access),
  moveThread: (id, beforeId) => ipcRenderer.invoke('moveThread', id, beforeId),
  getConversation: (threadId) => ipcRenderer.invoke('getConversation', threadId),
  getStep: (id) => ipcRenderer.invoke('getStep', id),
  getChanges: (threadId) => ipcRenderer.invoke('getChanges', threadId),
  sendMessage: (threadId, text, settings, images, attached) =>
    ipcRenderer.invoke('sendMessage', threadId, text, settings, images, attached),
  getImage: (id) => ipcRenderer.invoke('getImage', id),
  stopTurn: (threadId) => ipcRenderer.invoke('stopTurn', threadId),
  answerApproval: (threadId, approvalId, answer) =>
    ipcRenderer.invoke('answerApproval', threadId, approvalId, answer),
  getClaude: () => ipcRenderer.invoke('getClaude'),
  getAgents: () => ipcRenderer.invoke('getAgents'),
  updateAgents: () => ipcRenderer.invoke('updateAgents'),
  updateApp: () => ipcRenderer.invoke('updateApp'),
  getAgentDetails: (agent) => ipcRenderer.invoke('getAgentDetails', agent),
  redeemReset: () => ipcRenderer.invoke('redeemReset'),
  signInAgent: (agent) => ipcRenderer.invoke('signInAgent', agent),
  openAgentSignInPage: (agent) => ipcRenderer.invoke('openAgentSignInPage', agent),
  cancelAgentSignIn: (agent) => ipcRenderer.invoke('cancelAgentSignIn', agent),
  signOutAgent: (agent) => ipcRenderer.invoke('signOutAgent', agent),
  getUsage: (days) => ipcRenderer.invoke('getUsage', days),
  installAgent: (agent) => ipcRenderer.invoke('installAgent', agent),
  cancelInstall: () => ipcRenderer.invoke('cancelInstall'),
  signIn: (method, inTerminal) => ipcRenderer.invoke('signIn', method, inTerminal),
  openSignInPage: () => ipcRenderer.invoke('openSignInPage'),
  sendSignInCode: (code) => ipcRenderer.invoke('sendSignInCode', code),
  cancelSignIn: () => ipcRenderer.invoke('cancelSignIn'),
  signOut: () => ipcRenderer.invoke('signOut'),
  openUsage: () => ipcRenderer.invoke('openUsage'),
  getTheme: () => ipcRenderer.invoke('getTheme'),
  setTheme: (theme) => ipcRenderer.invoke('setTheme', theme),
  setPalette: (palette) => ipcRenderer.invoke('setPalette', palette),
  getBlender: () => ipcRenderer.invoke('getBlender'),
  setUpBlender: () => ipcRenderer.invoke('setUpBlender'),
  onTurn: (listener) => {
    const receive = (_event: IpcRendererEvent, event: TurnEvent) => listener(event)
    ipcRenderer.on('turn', receive)
    return () => ipcRenderer.off('turn', receive)
  },
  onApps: (listener) => {
    const receive = () => listener()
    ipcRenderer.on('apps', receive)
    return () => ipcRenderer.off('apps', receive)
  },
  onOpenThread: (listener) => {
    const receive = (_event: IpcRendererEvent, threadId: string) => listener(threadId)
    ipcRenderer.on('openThread', receive)
    return () => ipcRenderer.off('openThread', receive)
  },
}

contextBridge.exposeInMainWorld('lemonade', api)
