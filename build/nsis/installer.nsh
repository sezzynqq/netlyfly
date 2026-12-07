!macro customInstall
  ; --- Programs & Features registry overrides --------------------------------
  ; electron-builder writes a sensible default set of registry values into
  ; HKLM\Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_REGISTRY_KEY}
  ; based on package.json. We override / clear a few of them explicitly so the
  ; entry shown in "Программы и компоненты" is exactly what we want, regardless
  ; of any leftover values from an upgrade-in-place over an older install.
  ;
  ; SHCTX resolves to HKLM for perMachine installs, HKCU otherwise — matching
  ; whichever hive electron-builder chose for the rest of the entry.

  ; Publisher column — matches the Netlyfly identity.
  WriteRegStr SHCTX "${UNINSTALL_REGISTRY_KEY}" "Publisher" "sezzynq"
  WriteRegStr SHCTX "${UNINSTALL_REGISTRY_KEY}" "Comments" "Netlyfly — sezzynq"

  ; Ensure the icon shown next to Netlyfly in P&F is *our* fresh icon,
  ; rebuilt from design/icon.svg into resources/icon.ico on every build.
  ; Pointing at the standalone .ico (instead of "Netlyfly.exe,0") sidesteps
  ; Windows' aggressive icon cache: the path is different from any older
  ; install, so Explorer is forced to re-read the file from disk.
  WriteRegStr SHCTX "${UNINSTALL_REGISTRY_KEY}" "DisplayIcon" "$INSTDIR\resources\icon.ico"

  ; Strip any URL columns ("Ссылка на службу поддержки", "Ссылка справки",
  ; "Сведения об обновлении"). package.json no longer has a homepage so
  ; electron-builder shouldn't write these, but if a user is upgrading
  ; over an older install the previous values may still be present.
  DeleteRegValue SHCTX "${UNINSTALL_REGISTRY_KEY}" "URLInfoAbout"
  DeleteRegValue SHCTX "${UNINSTALL_REGISTRY_KEY}" "HelpLink"
  DeleteRegValue SHCTX "${UNINSTALL_REGISTRY_KEY}" "URLUpdateInfo"

  ; Show the product version as "1.0" rather than the semver patch value.
  WriteRegStr SHCTX "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion" "1.0"
  WriteRegStr SHCTX "${UNINSTALL_REGISTRY_KEY}" "VersionMajor" "1"
  WriteRegStr SHCTX "${UNINSTALL_REGISTRY_KEY}" "VersionMinor" "0"
  WriteRegStr SHCTX "${UNINSTALL_REGISTRY_KEY}" "Version" "1.0"
!macroend

!macro customUnInstall
  ; --- Full clean-uninstall ---------------------------------------------------
  ; By default electron-builder removes only the install directory. We ALSO
  ; want to delete every trace Netlyfly ever left behind on the machine, so
  ; reinstalling later (or just uninstalling for good) leaves a pristine
  ; system: no userData, no logs, no scheduled task, no protocol handler.
  ;
  ; UPGRADE GUARD: when the in-app auto-updater (src/main/core/app-updater.ts)
  ; launches a newer installer, it first writes `$INSTDIR\.netlyfly-upgrade`
  ; (or the legacy `.nexus-upgrade`). The OLD installer's uninstaller (this
  ; macro) then runs as part of the in-place upgrade. If we performed the full
  ; wipe below, every user config, tgws secret and zapret strategy choice
  ; would be deleted on every update — the user explicitly does NOT want
  ; that. So when the marker is present we skip the destructive cleanup
  ; entirely (electron-builder still removes the install directory's tracked
  ; files) and let the new installer write fresh binaries over the old ones.
  ; The marker itself is in $INSTDIR which gets replaced anyway, so no manual
  ; cleanup is needed.
  IfFileExists "$INSTDIR\.netlyfly-upgrade" netlyfly_skip_wipe 0
  IfFileExists "$INSTDIR\.nexus-upgrade" netlyfly_skip_wipe 0

  ; 1. Stop any running Netlyfly / legacy NEXUS / Zapret / proxy processes
  ;    that could keep files locked. /F = force, /T = include child
  ;    processes. Failure is non-fatal (process simply isn't running).
  nsExec::ExecToLog 'taskkill /F /IM Netlyfly.exe /T'
  nsExec::ExecToLog 'taskkill /F /IM NEXUS.exe /T'
  nsExec::ExecToLog 'taskkill /F /IM TgWsProxy_windows.exe /T'
  nsExec::ExecToLog 'taskkill /F /IM winws.exe /T'
  nsExec::ExecToLog 'taskkill /F /IM netlyfly-warp.exe /T'
  nsExec::ExecToLog 'taskkill /F /IM nexus-warp.exe /T'
  nsExec::ExecToLog 'taskkill /F /IM elevate.exe /T'
  Sleep 500

  ; 2. Remove any auto-start Scheduled Tasks Netlyfly may have created via
  ;    the in-app "Run on login" toggle, plus the legacy NEXUS task.
  nsExec::ExecToLog 'schtasks /delete /tn "NetlyflyAutoStart" /f'
  nsExec::ExecToLog 'schtasks /delete /tn "Netlyfly Auto Start" /f'
  nsExec::ExecToLog 'schtasks /delete /tn "NexusAutoStart" /f'
  nsExec::ExecToLog 'schtasks /delete /tn "Nexus Auto Start" /f'

  ; 3. Remove run-on-login Registry keys (alternative auto-start mechanism).
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Netlyfly"
  DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "Netlyfly"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Nexus"
  DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "Nexus"

  ; 4. Remove the URI-scheme protocol handlers Netlyfly registers at runtime
  ;    (netlyfly://, tg-ws:// — see src/main/utils/init.ts) and the legacy
  ;    nexus:// handler left by older builds.
  DeleteRegKey HKCR "netlyfly"
  DeleteRegKey HKCR "nexus"
  DeleteRegKey HKCR "tg-ws"
  DeleteRegKey HKCU "Software\Classes\netlyfly"
  DeleteRegKey HKCU "Software\Classes\nexus"
  DeleteRegKey HKCU "Software\Classes\tg-ws"

  ; 5. Wipe the user-data folders for the *current* user (the one running
  ;    the uninstaller). `current` ensures $APPDATA / $LOCALAPPDATA resolve
  ;    to that user's profile even though we installed perMachine.
  ;    Netlyfly's userData lives in `netlyfly` (production) and
  ;    `netlyfly-dev` (developer sandbox, see src/main/index.ts →
  ;    app.setName). Wipe both, plus the legacy `nexus` folders, so
  ;    reinstalling later starts from a fully blank state. We deliberately
  ;    do NOT touch any other folder names — Netlyfly is designed to coexist
  ;    peacefully with unrelated apps that happen to live under %APPDATA%.
  SetShellVarContext current
  RMDir /r "$APPDATA\netlyfly"
  RMDir /r "$LOCALAPPDATA\netlyfly"
  RMDir /r "$APPDATA\netlyfly-dev"
  RMDir /r "$LOCALAPPDATA\netlyfly-dev"
  RMDir /r "$APPDATA\nexus"
  RMDir /r "$LOCALAPPDATA\nexus"
  RMDir /r "$APPDATA\nexus-dev"
  RMDir /r "$LOCALAPPDATA\nexus-dev"
  SetShellVarContext all

  ; 6. Best-effort wipe for *other* users on the same machine, since
  ;    perMachine installs may have been used by anyone. We iterate over
  ;    C:\Users\* and remove any Netlyfly (and legacy NEXUS) userData under
  ;    each profile. Failures are silent — we can't always touch other users'
  ;    folders and that's fine; the per-user uninstaller will catch the rest.
  StrCpy $0 "$PROFILE\.."
  FindFirst $1 $2 "$0\*"
  user_loop:
    StrCmp $2 "" user_done
    StrCmp $2 "."         user_next
    StrCmp $2 ".."        user_next
    StrCmp $2 "Public"    user_next
    StrCmp $2 "Default"   user_next
    StrCmp $2 "Default User" user_next
    StrCmp $2 "All Users" user_next
    RMDir /r "$0\$2\AppData\Roaming\netlyfly"
    RMDir /r "$0\$2\AppData\Local\netlyfly"
    RMDir /r "$0\$2\AppData\Roaming\netlyfly-dev"
    RMDir /r "$0\$2\AppData\Local\netlyfly-dev"
    RMDir /r "$0\$2\AppData\Roaming\nexus"
    RMDir /r "$0\$2\AppData\Local\nexus"
    RMDir /r "$0\$2\AppData\Roaming\nexus-dev"
    RMDir /r "$0\$2\AppData\Local\nexus-dev"
  user_next:
    FindNext $1 $2
    Goto user_loop
  user_done:
  FindClose $1

  ; 7. Make sure the install directory itself is emptied — electron-builder
  ;    already deletes registered files, but some users / antivirus may
  ;    leave runtime-created stragglers (logs, generated configs, etc.).
  RMDir /r "$INSTDIR"

  netlyfly_skip_wipe:
!macroend
