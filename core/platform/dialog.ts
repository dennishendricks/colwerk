// Native file dialogs through the platform's command line tools: macOS `osascript`, Windows PowerShell
// with Windows Forms, Linux `zenity` or `kdialog`. The server runs on the user's machine, so the dialog
// opens there. Only used in the browser (dev server, self-hosted binary); the desktop app uses Tauri's
// dialog plugin (app/utils/desktop.ts).
import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import process from 'node:process'
import { childEnv } from './child-env.ts'
import { AppError } from '../types/index.ts'

function run(
  cmd: string,
  args: string[],
  env?: Record<string, string>,
): Promise<{ code: number; stdout: string; stderr: string } | undefined> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true, env: childEnv(env) })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    // undefined: the tool is not installed.
    child.on('error', (e) => ((e as { code?: string }).code === 'ENOENT' ? resolve(undefined) : reject(e)))
    child.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }))
  })
}

/**
 * Shows an open or save dialog; resolves with the chosen absolute path, undefined if cancelled. `title` comes
 * from the UI in its language; like the name, it never goes into script text.
 */
export async function fileDialog(
  kind: 'open' | 'save' | 'folder',
  defaultName = '',
  title = '',
): Promise<string | undefined> {
  const r =
    process.platform === 'darwin'
      ? await macos(kind, defaultName, title)
      : process.platform === 'win32'
        ? await windows(kind, defaultName, title)
        : await linux(kind, defaultName, title)
  if (!r) throw new AppError('noFileDialog', 'No file dialog available: install zenity or kdialog')
  if (r.cancelled) return undefined
  if (r.code !== 0) {
    const detail = r.stderr.trim() || 'unknown error'
    throw new AppError('fileDialogFailed', `File dialog: ${detail}`, { params: { detail } })
  }
  return r.stdout.replace(/\r?\n$/, '') || undefined
}

async function macos(kind: 'open' | 'save' | 'folder', name: string, title: string) {
  // Name and title go in as arguments, not into the script text. `activate` brings the dialog to the front.
  const choose =
    kind === 'save'
      ? 'choose file name with prompt (item 2 of argv) default name (item 1 of argv)'
      : kind === 'folder'
        ? 'choose folder with prompt (item 2 of argv)'
        : 'choose file with prompt (item 2 of argv)'
  const r = await run('osascript', [
    '-e',
    'on run argv',
    '-e',
    'activate',
    '-e',
    `POSIX path of (${choose})`,
    '-e',
    'end run',
    name,
    title,
  ])
  // -128: "User canceled."
  return r && { ...r, cancelled: r.code !== 0 && r.stderr.includes('-128') }
}

async function windows(kind: 'open' | 'save' | 'folder', name: string, title: string) {
  const script =
    kind === 'folder'
      ? `
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$d = New-Object System.Windows.Forms.FolderBrowserDialog
$d.Description = $env:COLWERK_DIALOG_TITLE
$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }
if ($d.ShowDialog($owner) -ne 'OK') { exit 1 }
[Console]::Out.Write($d.SelectedPath)
`
      : `
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$d = New-Object System.Windows.Forms.${kind === 'save' ? 'SaveFileDialog' : 'OpenFileDialog'}
$d.Title = $env:COLWERK_DIALOG_TITLE
$d.FileName = $env:COLWERK_DIALOG_NAME
$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }
if ($d.ShowDialog($owner) -ne 'OK') { exit 1 }
[Console]::Out.Write($d.FileName)
`
  const encoded = Buffer.from(script, 'utf16le').toString('base64')
  const r = await run('powershell', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', encoded], {
    COLWERK_DIALOG_NAME: name,
    COLWERK_DIALOG_TITLE: title,
  })
  return r && { ...r, cancelled: r.code === 1 }
}

async function linux(kind: 'open' | 'save' | 'folder', name: string, title: string) {
  // Both exit with 1 when cancelled.
  const zenity = await run('zenity', [
    '--file-selection',
    `--title=${title}`,
    ...(kind === 'save' ? ['--save', `--filename=${name}`] : kind === 'folder' ? ['--directory'] : []),
  ])
  const kdialog =
    kind === 'save'
      ? ['--getsavefilename', name]
      : kind === 'folder'
        ? ['--getexistingdirectory']
        : ['--getopenfilename']
  const r = zenity ?? (await run('kdialog', kdialog))
  return r && { ...r, cancelled: r.code === 1 }
}
