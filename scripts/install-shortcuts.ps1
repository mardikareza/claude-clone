# Creates "Claude Desk" shortcuts in the Start menu and on the desktop that open the
# built app (out/) with this project's Electron. No terminal, no dev server.
# Run with:  npm run install-app      (builds first)
# Remove:    npm run uninstall-app
param([switch]$Remove)
$ErrorActionPreference = 'Stop'

$project = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$electron = Join-Path $project 'node_modules\electron\dist\electron.exe'
$sourceIcon = Join-Path $project 'resources\icon.ico'
$appId = 'ClaudeDesk.App'   # must match APP_ID in src/main/index.ts
$links = @(
  (Join-Path ([Environment]::GetFolderPath('Programs')) 'Claude Desk.lnk'),
  (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Claude Desk.lnk')
)

if ($Remove) {
  foreach ($l in $links) { if (Test-Path $l) { Remove-Item $l; "Removed $l" } }
  Get-ChildItem (Join-Path $project 'resources') -Filter 'icon-*.ico' | Remove-Item
  return
}

if (-not (Test-Path $electron)) { throw "Electron is missing: run npm install first." }
if (-not (Test-Path (Join-Path $project 'out\main\index.js'))) { throw "The app is not built: run npm run build first." }

# Windows caches shortcut icons by file path, so a redrawn icon.ico at the same path keeps
# showing the old picture (also on the taskbar, which borrows the shortcut's icon). The
# shortcuts point at a copy named after the icon's contents instead: a new icon, a new path.
$hash = (Get-FileHash $sourceIcon -Algorithm SHA256).Hash.Substring(0, 8).ToLower()
$icon = Join-Path $project "resources\icon-$hash.ico"
Get-ChildItem (Join-Path $project 'resources') -Filter 'icon-*.ico' | Where-Object { $_.FullName -ne $icon } | Remove-Item
if (-not (Test-Path $icon)) { Copy-Item $sourceIcon $icon }

# A shortcut made through IShellLink, so it can also carry the app id (the
# taskbar uses it to group the window with this shortcut). WScript.Shell cannot set it.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;

[ComImport, Guid("00021401-0000-0000-C000-000000000046")] class CShellLink {}

[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
interface IShellLinkW {
  void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder f, int c, IntPtr fd, uint fl);
  void GetIDList(out IntPtr p);
  void SetIDList(IntPtr p);
  void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int c);
  void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string s);
  void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int c);
  void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string s);
  void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int c);
  void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string s);
  void GetHotkey(out short h);
  void SetHotkey(short h);
  void GetShowCmd(out int i);
  void SetShowCmd(int i);
  void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int c, out int i);
  void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string s, int i);
  void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string s, uint r);
  void Resolve(IntPtr h, uint f);
  void SetPath([MarshalAs(UnmanagedType.LPWStr)] string s);
}

[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")]
interface IPropertyStore {
  void GetCount(out uint c);
  void GetAt(uint i, out PropertyKey k);
  void GetValue(ref PropertyKey k, out PropVariant v);
  void SetValue(ref PropertyKey k, ref PropVariant v);
  void Commit();
}

[StructLayout(LayoutKind.Sequential, Pack = 4)]
struct PropertyKey { public Guid fmtid; public uint pid; }

[StructLayout(LayoutKind.Explicit)]
struct PropVariant { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; }

public static class DeskShortcut {
  public static void Create(string lnk, string target, string args, string dir, string icon, string desc, string appId) {
    var link = (IShellLinkW)new CShellLink();
    link.SetPath(target);
    link.SetArguments(args);
    link.SetWorkingDirectory(dir);
    link.SetIconLocation(icon, 0);
    link.SetDescription(desc);
    var store = (IPropertyStore)link;
    var key = new PropertyKey { fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), pid = 5 };
    var value = new PropVariant { vt = 31, p = Marshal.StringToCoTaskMemUni(appId) };  // VT_LPWSTR
    try {
      store.SetValue(ref key, ref value);
      store.Commit();
    } finally {
      Marshal.FreeCoTaskMem(value.p);
    }
    ((IPersistFile)link).Save(lnk, true);
  }
}
'@

foreach ($l in $links) {
  [DeskShortcut]::Create($l, $electron, "`"$project`"", $project, $icon, 'Claude Code with multiple accounts', $appId)
  "Created $l"
}
"Open Claude Desk from the Start menu or the desktop. After changing the code, run npm run build."
