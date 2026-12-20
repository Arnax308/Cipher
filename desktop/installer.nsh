; Extra steps for the Cipher installer (electron-builder NSIS).
; The bundled backend runs as its own process; stop it so its files can be replaced or removed.
!macro customInit
  nsExec::Exec 'taskkill /f /im cipher-backend.exe'
!macroend

!macro customUnInit
  nsExec::Exec 'taskkill /f /im cipher-backend.exe'
!macroend

; Uninstalling (not upgrading) removes "start with Windows". The vault in %APPDATA%\Cipher is kept on purpose.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Cipher"
  ${endIf}
!macroend
