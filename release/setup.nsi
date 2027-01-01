Unicode true
Name "MILAD AI TEAM 1.0 RC5"
OutFile "${TARGET}"
InstallDir "$LOCALAPPDATA\MiladPortal\App-RC5"
RequestExecutionLevel user
VIProductVersion "1.0.0.5"
VIAddVersionKey "ProductName" "MILAD AI TEAM"
VIAddVersionKey "ProductVersion" "1.0.0-rc.5"
VIAddVersionKey "FileVersion" "1.0.0.5"
VIAddVersionKey "FileDescription" "MILAD AI TEAM RC5 Private Setup"
SetCompressor zlib
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
Section
  SetOutPath "$INSTDIR"
  File /r "${SOURCE}/*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\MILAD Portal RC5.lnk" "$INSTDIR\Start-MILAD.cmd"
  CreateShortcut "$DESKTOP\MILAD Sara RC5.lnk" "$INSTDIR\Start-Sara.cmd"
  CreateShortcut "$DESKTOP\MILAD Command RC5.lnk" "$INSTDIR\Start-Command.cmd"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MiladPortalRC5" "DisplayName" "MILAD AI TEAM RC5"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MiladPortalRC5" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
SectionEnd
Section "Uninstall"
  Delete "$DESKTOP\MILAD Portal RC5.lnk"
  Delete "$DESKTOP\MILAD Sara RC5.lnk"
  Delete "$DESKTOP\MILAD Command RC5.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MiladPortalRC5"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "MiladPortalHost"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "MiladPortalCompanion"
  !include "${CLEANUP}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
