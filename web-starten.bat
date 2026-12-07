@echo off
chcp 65001 >nul
rem Startet den kleinen Webserver und öffnet das Spiel im Standardbrowser.
rem Das Fenster offen lassen, solange gespielt wird. Beenden mit Strg+C oder Fenster schließen.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js wurde nicht gefunden. Bitte von https://nodejs.org installieren und noch einmal starten.
  pause
  exit /b 1
)
node tools\server.mjs --open
pause
