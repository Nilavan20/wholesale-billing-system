' Started by the Desktop icon. Runs start-desktop.bat without a black window.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
appDir = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = appDir
cmd = """" & appDir & "\start-desktop.bat"""
If fso.FolderExists(appDir & "\node_modules") And fso.FileExists(appDir & "\dist\index.html") Then
  If sh.Run(cmd & " hidden", 0, True) <> 0 Then
    MsgBox "The app could not start. Double-click start-desktop.bat in the app folder, or check logs\server.log.", 16, "Billing App"
  End If
Else
  ' First-time setup: show the window so progress and errors can be seen.
  sh.Run cmd, 1, False
End If
