@echo off
title MX Audio
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto nonode

if exist node_modules\express if exist node_modules\vite goto build
echo Installiere Programmteile. Das dauert ein paar Minuten ...
call npm install
if errorlevel 1 goto fail

:build
if exist web\dist\index.html goto run
echo Baue die Oberflaeche ...
call npm run build
if errorlevel 1 goto fail

:run
echo Starte MX Audio ... Dieses Fenster bitte offen lassen.
call npm start
if errorlevel 1 goto fail
exit /b 0

:nonode
echo Node.js ist nicht installiert. Lade es von nodejs.org und starte dieses Skript nochmal.
pause
exit /b 1

:fail
echo.
echo Es ist ein Fehler aufgetreten. Schick mir den Text von oben.
pause
exit /b 1
