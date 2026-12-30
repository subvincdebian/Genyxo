!define MUI_HEADERIMAGE_RIGHT
!define OLDNAME "Genyxo Desktop"

!macro GENYXO_MOVE_LINK folder
  ${If} ${FileExists} "${folder}\${OLDNAME}.lnk"
    ${If} ${FileExists} "${folder}\${PRODUCTNAME}.lnk"
      Delete "${folder}\${OLDNAME}.lnk"
    ${Else}
      Rename "${folder}\${OLDNAME}.lnk" "${folder}\${PRODUCTNAME}.lnk"
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREINSTALL
  ReadRegStr $R9 HKCU "${MANUKEY}\${OLDNAME}" ""
  ${If} $R9 != ""
  ${AndIf} $INSTDIR == "$LOCALAPPDATA\${PRODUCTNAME}"
  ${AndIf} ${FileExists} "$R9\${MAINBINARYNAME}.exe"
    SetOutPath $R9
    RMDir "$INSTDIR"
    StrCpy $INSTDIR $R9
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ReadRegStr $R9 HKCU "${MANUKEY}\${OLDNAME}" ""
  ${If} $R9 != ""
  ${AndIf} $R9 == $INSTDIR
    !insertmacro GENYXO_MOVE_LINK "$SMPROGRAMS"
    !insertmacro GENYXO_MOVE_LINK "$DESKTOP"
    DeleteRegKey HKCU "${WINDOWSUNINSTKEY}\${OLDNAME}"
    DeleteRegKey HKCU "${MANUKEY}\${OLDNAME}"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey HKCU "Software\Google\Chrome\NativeMessagingHosts\com.genyxo.desktop"
  DeleteRegKey HKCU "Software\Microsoft\Edge\NativeMessagingHosts\com.genyxo.desktop"
  DeleteRegKey HKCU "Software\Chromium\NativeMessagingHosts\com.genyxo.desktop"
!macroend
