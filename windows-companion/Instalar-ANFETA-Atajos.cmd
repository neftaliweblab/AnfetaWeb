@echo off
setlocal
chcp 65001 >nul
title Instalador - ANFETA Atajos Globales (Windows)

echo ========================================================
echo   ANFETA Atajos Globales para Windows (Sin Extension)
echo ========================================================
echo.

set "DEST=%LOCALAPPDATA%\ANFETA\Companion"
set "SRC=%~dp0AnfetaHotkeyCompanion.exe"

if not exist "%SRC%" (
  echo [ERROR] No se encontro AnfetaHotkeyCompanion.exe junto a este instalador.
  echo Extrae todo el contenido del ZIP en una carpeta antes de ejecutar este archivo.
  echo.
  pause
  exit /b 1
)

echo 1. Deteniendo version anterior si estaba abierta...
taskkill /F /IM AnfetaHotkeyCompanion.exe >nul 2>&1
timeout /t 1 /nobreak >nul

echo 2. Copiando complemento a carpeta permanente:
echo    %DEST%
if not exist "%DEST%" mkdir "%DEST%"
copy /Y "%SRC%" "%DEST%\AnfetaHotkeyCompanion.exe" >nul
if errorlevel 1 (
  echo [ERROR] No se pudo copiar el archivo. Verifica que no este bloqueado.
  pause
  exit /b 1
)

echo 3. Activando inicio automatico con Windows (usuario actual)...
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "ANFETA_Hotkey_Companion" /t REG_SZ /d "\"%DEST%\AnfetaHotkeyCompanion.exe\"" /f >nul

echo 4. Iniciando ANFETA Atajos Globales...
start "" "%DEST%\AnfetaHotkeyCompanion.exe" --restart
timeout /t 2 /nobreak >nul

echo.
echo [LISTO] ANFETA Atajos Globales ya esta activo en tu bandeja del sistema (junto al reloj).
echo.
echo Atajos iniciales:
echo   * Ctrl + Shift + 8  -^> Mostrar / Minimizar ANFETA (desde cualquier app)
echo   * Ctrl + Shift + 9  -^> Alternar Buscador ^<^-^> Calendario
echo   * Alt  + Shift + M  -^> Siguiente modulo
echo.
echo Ahora vuelve a ANFETA Web -^> Configuracion -^> General para ver el estado "Activo"
echo y personalizar cualquier atajo a tu gusto.
echo.
pause
