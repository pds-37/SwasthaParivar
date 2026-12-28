@echo off
setlocal
cd /d "%~dp0"
if not exist "node_modules\mongodb-memory-server-core\package.json" (
  call npm.cmd ci --no-audit --no-fund
  if errorlevel 1 goto failed
)
if not exist "SwasthaParivar-Backend-main\SwasthaParivar-Backend-main\node_modules\pdfjs-dist\package.json" goto setup
if not exist "SwasthaParivar-Frontend-main\SwasthaParivar-Frontend-main\node_modules\vite\package.json" goto setup
goto launch
:setup
call npm.cmd run setup
if errorlevel 1 goto failed
:launch
echo Starting SwasthaParivar. When ready, open http://127.0.0.1:5173
call npm.cmd start
if not errorlevel 1 exit /b 0
:failed
echo Check the error above or read docs\running-locally.md.
pause
exit /b 1
