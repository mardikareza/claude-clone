import { contextBridge, ipcRenderer } from 'electron'
import type { ChatEvent, DeskApi } from '../shared/types'

const api: DeskApi = {
  listAccounts: () => ipcRenderer.invoke('accounts:list'),
  addAccount: (name) => ipcRenderer.invoke('accounts:add', name),
  removeAccount: (id) => ipcRenderer.invoke('accounts:remove', id),
  renameAccount: (id, name) => ipcRenderer.invoke('accounts:rename', id, name),
  login: (id) => ipcRenderer.invoke('accounts:login', id),
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  startChat: (args) => ipcRenderer.invoke('chat:start', args),
  send: (chatId, text, images) => ipcRenderer.invoke('chat:send', chatId, text, images),
  interrupt: (chatId) => ipcRenderer.invoke('chat:interrupt', chatId),
  setPermissionMode: (chatId, mode) => ipcRenderer.invoke('chat:setPermissionMode', chatId, mode),
  listModels: (chatId) => ipcRenderer.invoke('chat:listModels', chatId),
  setModel: (chatId, model) => ipcRenderer.invoke('chat:setModel', chatId, model),
  setEffort: (chatId, effort) => ipcRenderer.invoke('chat:setEffort', chatId, effort),
  checkUsage: (accountId) => ipcRenderer.invoke('accounts:checkUsage', accountId),
  setTitleBarColors: (color, symbolColor) => ipcRenderer.send('window:titleBarColors', color, symbolColor),
  replyPermission: (reply) => ipcRenderer.invoke('chat:permissionReply', reply),
  closeChat: (chatId) => ipcRenderer.invoke('chat:close', chatId),
  listHistory: (accountId) => ipcRenderer.invoke('history:list', accountId),
  loadHistory: (accountId, sessionId, cwd) => ipcRenderer.invoke('history:load', accountId, sessionId, cwd),
  onChatEvent: (cb) => {
    const listener = (_e: unknown, ev: ChatEvent): void => cb(ev)
    ipcRenderer.on('chat:event', listener)
    return () => ipcRenderer.removeListener('chat:event', listener)
  }
}

contextBridge.exposeInMainWorld('desk', api)
