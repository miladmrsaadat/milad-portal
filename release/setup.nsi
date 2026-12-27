Unicode true
Name "MILAD AI TEAM 1.0 RC4"
OutFile "${TARGET}"
InstallDir "$LOCALAPPDATA\MiladPortal\App"
RequestExecutionLevel user
VIProductVersion "1.0.0.4"
VIAddVersionKey "ProductName" "MILAD AI TEAM"
VIAddVersionKey "ProductVersion" "1.0.0-rc.4"
VIAddVersionKey "FileVersion" "1.0.0.4"
VIAddVersionKey "FileDescription" "MILAD AI TEAM RC4 Private Setup"
SetCompressor zlib
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
Section
  SetOutPath "$INSTDIR"
  File /r "${SOURCE}/*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\MILAD Portal RC.lnk" "$INSTDIR\Windows\MiladHost.exe"
  CreateShortcut "$DESKTOP\MILAD Sara RC.lnk" "$INSTDIR\Windows\MiladCompanion.exe"
  CreateShortcut "$DESKTOP\MILAD Command RC.lnk" "$INSTDIR\Start-Command.cmd"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MiladPortalRC" "DisplayName" "MILAD AI TEAM RC4"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MiladPortalRC" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
SectionEnd
Section "Uninstall"
  Delete "$DESKTOP\MILAD Portal RC.lnk"
  Delete "$DESKTOP\MILAD Sara RC.lnk"
  Delete "$DESKTOP\MILAD Command RC.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MiladPortalRC"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "MiladPortalHost"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "MiladPortalCompanion"
  !include "${CLEANUP}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
