# Claude Desk

A personal desktop UI for Claude Code that lets you use more than one Claude account.

It runs the real Claude Code engine through the
[Claude Agent SDK](https://platform.claude.com/docs/en/agent-sdk/overview), using your installed `claude`
executable. Each account gets its own Claude Code config folder (`CLAUDE_CONFIG_DIR`), so each has its own
login, settings and session history.

## Run it

```powershell
npm install
npm run dev
```

If `npm run dev` says `Electron uninstall`, download the Electron binary once with
`node node_modules/electron/install.js`.

### Open it like a normal app

```powershell
npm run install-app
```

This builds the app and adds **Claude Desk** shortcuts to the Start menu and the desktop. They open the
built app (`out/`) directly: no terminal, no dev server. Opening it again brings the open window to the
front. To pin it to the taskbar, right-click **Claude Desk** in the Start menu and choose *Pin to taskbar*.

- After changing the code, run `npm run build`; the shortcut opens the new build next time.
- `npm run uninstall-app` removes the shortcuts. `npm run icon` redraws the icon (`scripts/make-icon.mjs`).
- The shortcut app and `npm run dev` keep separate appearance settings and recent folders (they load the
  page from different places), but share accounts and history.
- If you move the project folder, run `npm run install-app` again.

### Install it as a program

```powershell
npm run dist
```

This builds `dist\Claude-Desk-Setup-<version>.exe`, a normal Windows installer (per user, no admin
rights). The installed app runs without the project folder, Node or the dev tools, and gets its own
Start menu and desktop shortcuts and an entry in *Settings → Apps* to uninstall it.

- It still needs Claude Code installed (`claude.exe`), like the dev version: the SDK's bundled copy of
  Claude Code is left out of the installer to keep it small (117 MB instead of about 400 MB).
- It shares the settings folder `%APPDATA%\claude-desk` with the dev version, so accounts, account
  names and appearance carry over, and uninstalling keeps them.
- The installer is not code-signed, so Windows SmartScreen may warn the first time: choose
  *More info → Run anyway*.
- To update after code changes, run `npm run dist` again and run the new installer over the old one.
- If you used `npm run install-app` before, run `npm run uninstall-app` so you don't have two sets of
  shortcuts.

## Accounts

- **Main** is your normal `~/.claude` setup, the same one the `claude` command uses in a terminal.
- **+ Add account** creates a new config folder, `~/.claude-<name>`. Click **Log in** next to it: a console
  window opens and runs `claude auth login` for that account. Sign in with your other Claude account, then
  return to the app; the status refreshes when the window gets focus.
- To use an extra account in a terminal as well:

  ```powershell
  $env:CLAUDE_CONFIG_DIR = "$HOME\.claude-work"; claude
  ```

Removing an account from the app keeps its config folder on disk.

## History

The **History** list in the sidebar shows the selected account's saved conversations, newest first,
the same ones `claude --resume` shows in a terminal. Clicking one opens its messages; sending a message
continues it in the same session. The search box filters by title and folder.

Conversations are grouped by project folder, the most recently used folder first. Click a folder to
collapse or expand it (the app remembers which ones you collapsed), use the ⊟/⊞ button to collapse or
expand them all, and hover a folder and click **+** to start a new chat in it.

## Usage and context

The bar under the message box shows how full the chat's context window is (hover it for a breakdown)
and the account's plan limits: the 5-hour and weekly windows with their reset times. Both refresh after
every turn. Plan limits come from the same data as `/usage`, which the Agent SDK still marks as
experimental; if it stops working, the app falls back to the rate-limit messages sent with each request.

The gauge button on each signed-in account card opens the same limits for that account, even with no
chat open. The app remembers the last numbers it saw; **Refresh** reads fresh ones by sending one tiny
request to Haiku (no tools, not saved to history), because Claude Code only learns the limits from a
model request.

## Screenshots, model and effort

- Paste a screenshot into the message box (Ctrl+V), drop image files on it, or use the picture button.
  Images over 1568 px on the long side are scaled down first. Click a thumbnail to view it full size.
- The pickers under the message box choose the model and the effort level. Changes apply to the running
  chat right away, and new chats start with what you picked last.

## Appearance

The sliders button next to "Claude Desk" at the top of the sidebar opens the Appearance menu:

- **Theme:** Graphite (the default, a mid grey like the Unity editor) or Slate (darker, slightly cool).
  The window's minimize / maximize / close buttons follow the theme.
- **Text size:** Small, Default, Large or Larger (14 to 17 px). Every text size scales from it.

Themes are blocks of color variables at the top of `src/renderer/src/styles.css`; to add one, copy a
block and add it to `THEMES` in `src/renderer/src/settings.ts`. The text is Figtree, a free font.

## How it works

| Part | File |
| --- | --- |
| Account list, login status (`claude auth status --json`), login window | `src/main/accounts.ts` |
| One Agent SDK `query()` per chat, with streaming input, permission prompts, interrupt, mode changes | `src/main/chats.ts` |
| Context fill and plan usage limits | `src/main/stats.ts`, `src/renderer/src/components/StatusBar.tsx` |
| Finding `claude.exe` and building the per-account environment | `src/main/claudePath.ts` |
| IPC bridge between the window and the main process | `src/preload/index.ts`, `src/shared/types.ts` |
| Listing and reading saved sessions per account (`listSessions`, `getSessionMessages`) | `src/main/history.ts` |
| Turning SDK messages and saved transcripts into chat items | `src/renderer/src/chatState.ts` |
| UI | `src/renderer/src/App.tsx`, `src/renderer/src/components/*` |

Set `CLAUDE_DESK_CLAUDE_PATH` to use a specific `claude` executable.

## Ideas for next steps

- Show subagent progress inside the Task/Agent tool card (messages with `parent_tool_use_id`).
- A proper answer UI for `AskUserQuestion`, instead of the generic permission card.
- Slash commands, model picker (`query.setModel`) and usage limits (`rate_limit_event` messages).
- Package as an installer with `electron-builder`.
