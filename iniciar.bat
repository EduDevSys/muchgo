@echo off
title MUCHGo - servidor local
cd /d "%~dp0"
echo.
echo  MUCHGo corriendo en http://localhost:8080
echo  Cierra esta ventana para detenerlo.
echo.
where python >nul 2>nul
if %errorlevel%==0 (
  start "" http://localhost:8080
  python -m http.server 8080
  goto :eof
)
where npx >nul 2>nul
if %errorlevel%==0 (
  start "" http://localhost:8080
  npx --yes http-server -p 8080 -c-1
  goto :eof
)
echo  No se encontro Python ni Node.js. Instala uno de los dos o usa Live Server en VS Code.
pause
