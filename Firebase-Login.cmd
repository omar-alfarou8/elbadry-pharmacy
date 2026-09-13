@echo off
set "PATH=E:\Development\Tools\node-v22.23.2-win-x64;%PATH%"
set "TEMP=E:\Development\Temp"
set "TMP=E:\Development\Temp"
cd /d "%~dp0"
node "E:\Development\Tools\firebase-cli\node_modules\firebase-tools\lib\bin\firebase.js" login --no-localhost
pauseبف