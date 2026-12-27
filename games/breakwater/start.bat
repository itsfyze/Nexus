@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found, opening the game directly instead.
  start "" "index.html"
  exit /b
)
node server.js
pause
