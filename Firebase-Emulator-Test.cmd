@echo off
set "JAVA_HOME=E:\Development\Tools\java21\jdk-21.0.12.1+1-jre"
set "PATH=%JAVA_HOME%\bin;E:\Development\Tools\node-v22.23.2-win-x64;%PATH%"
set "TEMP=E:\Development\Temp"
set "TMP=E:\Development\Temp"
set "FIREBASE_EMULATORS_PATH=E:\Development\firebase-emulators"
cd /d "%~dp0"
node "E:\Development\Tools\firebase-cli\node_modules\firebase-tools\lib\bin\firebase.js" emulators:exec --only firestore --project demo-elbadry --config firebase.emulator.json "node --test functions/test/integration.emulator.js"
pause
