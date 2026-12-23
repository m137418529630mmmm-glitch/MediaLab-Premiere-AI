!macro customInstall
  ; Automatically enable Adobe CEP Debug Mode for Premiere Pro (CSXS 9 through 14)
  WriteRegStr HKCU "Software\Adobe\CSXS.9"  "PlayerDebugMode" "1"
  WriteRegStr HKCU "Software\Adobe\CSXS.10" "PlayerDebugMode" "1"
  WriteRegStr HKCU "Software\Adobe\CSXS.11" "PlayerDebugMode" "1"
  WriteRegStr HKCU "Software\Adobe\CSXS.12" "PlayerDebugMode" "1"
  WriteRegStr HKCU "Software\Adobe\CSXS.13" "PlayerDebugMode" "1"
  WriteRegStr HKCU "Software\Adobe\CSXS.14" "PlayerDebugMode" "1"
!macroend

!macro customUnInstall
  ; Only remove extension, bridge data, and downloaded runtimes on a REAL uninstall (preserve on app updates!)
  ${ifNot} ${isUpdated}
    RMDir /r "$APPDATA\Adobe\CEP\extensions\com.medialab.premiere.ai"
    RMDir /r "$APPDATA\MediaLab-Premiere-AI"
    RMDir /r "$LOCALAPPDATA\MediaLab-AI-Studio-Runtimes"
  ${endIf}
!macroend
