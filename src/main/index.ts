import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import type {
  ChatEvent,
  EffortLevel,
  ImageAttachment,
  PermissionMode,
  PermissionReply,
  StartChatArgs
} from '../shared/types'
import { checkUsage } from './stats'
import { addAccount, getAccount, listWithStatus, login, removeAccount, renameAccount } from './accounts'
import * as chats from './chats'
import { listHistory, loadHistory } from './history'

// Keep one settings folder (accounts, appearance, recent folders) for every way of running
// the app. The installed app is named "Claude Desk" and would otherwise get a new, empty one.
app.setPath('userData', join(app.getPath('appData'), 'claude-desk'))

/**
 * Height of the window buttons' strip: the header row (--titlebar-h in
 * styles.css, 44px) less its 1px bottom border, so the border runs under them.
 */
const TITLE_BAR_HEIGHT = 43

let win: BrowserWindow | null = null

function emit(e: ChatEvent): void {
  if (win && !win.isDestroyed()) win.webContents.send('chat:event', e)
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 820,
    minHeight: 560,
    // The default (Graphite) theme's colors; the page sends its own as soon as it loads.
    backgroundColor: '#383838',
    title: 'Claude Desk',
    // .ico on Windows: it carries every size, so the taskbar and Alt+Tab pick a sharp one.
    icon: join(__dirname, '../../resources', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    autoHideMenuBar: true,
    // No Windows title bar: the app's own header is the title bar, and the
    // native minimize / maximize / close buttons are drawn over its right end.
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#383838', symbolColor: '#ababab', height: TITLE_BAR_HEIGHT },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true
    }
  })

  // Open links from rendered markdown in the real browser, not in the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

ipcMain.handle('accounts:list', () => listWithStatus())
ipcMain.handle('accounts:add', (_e, name: string) => {
  addAccount(name)
  return listWithStatus()
})
ipcMain.handle('accounts:rename', (_e, id: string, name: string) => renameAccount(id, name))
ipcMain.handle('accounts:remove', (_e, id: string) => {
  removeAccount(id)
  return listWithStatus()
})
ipcMain.handle('accounts:login', (_e, id: string) => login(getAccount(id)))

ipcMain.handle('dialog:pickFolder', async () => {
  if (!win) return null
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
  return r.canceled ? null : r.filePaths[0]
})

ipcMain.handle('chat:start', (_e, args: StartChatArgs) => chats.startChat(args, emit))
ipcMain.handle('chat:send', (_e, chatId: string, text: string, images?: ImageAttachment[]) =>
  chats.send(chatId, text, images)
)
ipcMain.handle('chat:listModels', (_e, chatId: string) => chats.listModels(chatId))
ipcMain.handle('chat:setModel', (_e, chatId: string, model: string) => chats.setModel(chatId, model))
ipcMain.handle('chat:setEffort', (_e, chatId: string, effort: EffortLevel | null) => chats.setEffort(chatId, effort))
ipcMain.handle('accounts:checkUsage', (_e, accountId: string) => checkUsage(accountId))
ipcMain.on('window:titleBarColors', (_e, color: unknown, symbolColor: unknown) => {
  const hex = /^#[0-9a-f]{6}$/i
  if (!win || typeof color !== 'string' || typeof symbolColor !== 'string') return
  if (!hex.test(color) || !hex.test(symbolColor)) return
  win.setTitleBarOverlay({ color, symbolColor, height: TITLE_BAR_HEIGHT })
  win.setBackgroundColor(color)
})
ipcMain.handle('chat:interrupt', (_e, chatId: string) => chats.interrupt(chatId))
ipcMain.handle('chat:setPermissionMode', (_e, chatId: string, mode: PermissionMode) =>
  chats.setPermissionMode(chatId, mode)
)
ipcMain.handle('chat:permissionReply', (_e, reply: PermissionReply) => chats.replyPermission(reply))
ipcMain.handle('chat:close', (_e, chatId: string) => chats.closeChat(chatId))

ipcMain.handle('history:list', (_e, accountId: string) => listHistory(accountId))
ipcMain.handle('history:load', (_e, accountId: string, sessionId: string, cwd?: string) =>
  loadHistory(accountId, sessionId, cwd)
)

// Windows groups taskbar buttons by this id; the Start menu shortcut carries the same one,
// so the window shows as Claude Desk with its icon instead of as Electron.
const APP_ID = 'ClaudeDesk.App'
app.setAppUserModelId(APP_ID)

// Opened from the shortcut (not the dev server): one window only. Opening it again
// brings the existing window forward.
const isDev = !!process.env.ELECTRON_RENDERER_URL
// app.exit, not app.quit: quit would still let this copy open its window first.
if (!isDev && !app.requestSingleInstanceLock()) app.exit(0)
app.on('second-instance', () => {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus()
})

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => chats.closeAll())
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
