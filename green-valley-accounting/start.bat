@echo off
rem Start the Green Valley app on this computer and open it in the browser
cd /d "%~dp0server"
start "" http://localhost:4000
node --import tsx src/index.ts
pause
