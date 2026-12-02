@echo off
setlocal
chcp 65001 >nul
title Desinstalador - ANFETA Atajos Globales

echo Deteniendo ANFETA Atajos Globales...
taskkill /F /IM AnfetaHotkeyCompanion.exe >nul 2>&1
timeout /t 1 /nobreak >nul

echo Quitando inicio automatico de Windows...
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "ANFETA_Hotkey_Companion" /f >nul 2>&1

echo Eliminando archivos locales...
if exist "%LOCALAPPDATA%\ANFETA\Companion" (
  rmdir /S /Q "%LOCALAPPDATA%\ANFETA\Companion"
)

echo.
echo [LISTO] ANFETA Atajos Globales fue desinstalado completamente.
pause
