; Hooks of the Windows installer (bundle > windows > nsis > installerHooks in tauri.windows.conf.json).
;
; colwerk-server.exe runs not only as the sidecar of the app but also as the stdio bridge of MCP clients
; (`colwerk-server mcp`, launcher/mcp-bridge.ts), as long as the client is open. The installer closes only
; Colwerk.exe, and a running executable cannot be overwritten, but it can be renamed: before copying, the installer
; moves the old file aside, running bridges keep it, and the new file takes its place. Moved-aside files are deleted
; at the end of the installation, or of a later one once no bridge uses them anymore, and by the uninstaller.

!include LogicLib.nsh

; The moved-aside colwerk-server.exe of this installation, empty if there was none.
Var ColwerkOldServer
Var ColwerkIndex

; Runs before the installer closes Colwerk.exe and copies the files.
!macro NSIS_HOOK_PREINSTALL
  StrCpy $ColwerkOldServer ""
  ${If} ${FileExists} "$INSTDIR\colwerk-server.exe"
    ; A free name: the file of an earlier installation may still be in use.
    StrCpy $ColwerkIndex 1
    ${While} ${FileExists} "$INSTDIR\colwerk-server.$ColwerkIndex.old"
      IntOp $ColwerkIndex $ColwerkIndex + 1
    ${EndWhile}
    ClearErrors
    Rename "$INSTDIR\colwerk-server.exe" "$INSTDIR\colwerk-server.$ColwerkIndex.old"
    ${IfNot} ${Errors}
      StrCpy $ColwerkOldServer "$INSTDIR\colwerk-server.$ColwerkIndex.old"
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Files still in use are kept.
  Delete "$INSTDIR\colwerk-server.*.old"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  Delete "$INSTDIR\colwerk-server.*.old"
!macroend

; The installation was aborted, e.g. when Colwerk.exe could not be closed: the old file goes back, unless the new one
; was copied already.
Function .onInstFailed
  ${If} $ColwerkOldServer != ""
  ${AndIfNot} ${FileExists} "$INSTDIR\colwerk-server.exe"
    Rename "$ColwerkOldServer" "$INSTDIR\colwerk-server.exe"
  ${EndIf}
FunctionEnd
