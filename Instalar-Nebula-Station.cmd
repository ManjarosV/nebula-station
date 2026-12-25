@echo off
setlocal EnableExtensions
set "ROOT=%~dp0"
set "SETUP=%ROOT%Nebula-Station-Setup.exe"
if not exist "%SETUP%" set "SETUP=%ROOT%Nebula-Station-Setup-fixed.exe"
if not exist "%SETUP%" (
  echo [Nebula] Instalador nao encontrado ao lado deste arquivo.
  echo Coloque este .cmd na mesma pasta do Nebula-Station-Setup.exe
  pause
  exit /b 1
)

rem --- WebView2 Runtime check (required by Tauri/WebView2) ---
set "WV=0"
reg query "HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" /v pv >nul 2>nul && set "WV=1"
if "%WV%"=="0" reg query "HKCU\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" /v pv >nul 2>nul && set "WV=1"
if "%WV%"=="1" goto run

echo [Nebula] Instalando WebView2 Runtime (necessario)...
set "WV_BOOT=%TEMP%\MicrosoftEdgeWebview2Setup.exe"
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Invoke-WebRequest -Uri 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $env:WV_BOOT -UseBasicParsing } catch { exit 1 }"
if not exist "%WV_BOOT%" (
  echo [Nebula] Nao foi possivel baixar o WebView2. Conecte-se a internet e tente de novo.
  echo Download manual: https://go.microsoft.com/fwlink/p/?LinkId=2124703
  pause
  exit /b 1
)
"%WV_BOOT%" /silent /install
set "WVERR=%ERRORLEVEL%"
if not "%WVERR%"=="0" if not "%WVERR%"=="3010" (
  echo [Nebula] Falha ao instalar WebView2 (erro %WVERR%).
  pause
  exit /b 1
)

:run
start "" "%SETUP%"
exit /b 0
