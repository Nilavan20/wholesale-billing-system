@echo off
setlocal EnableExtensions
cd /d "%~dp0"
set "APPDIR=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=$env:APPDIR; $s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\Lanka Pure Springs Billing.lnk'); $s.TargetPath=$env:SystemRoot+'\System32\wscript.exe'; $s.Arguments=[char]34+$d+'launch.vbs'+[char]34; $s.WorkingDirectory=$d; $s.IconLocation=$d+'assets\app.ico,0'; $s.Description='Lanka Pure Springs Wholesale Billing'; $s.Save(); $old=[Environment]::GetFolderPath('Startup')+'\Lanka Pure Springs Server.lnk'; if(Test-Path $old){Remove-Item $old}"
if errorlevel 1 (echo Could not create the Desktop shortcut.) else (echo Desktop shortcut "Lanka Pure Springs Billing" is ready.)
if /i not "%~1"=="quiet" pause
endlocal
