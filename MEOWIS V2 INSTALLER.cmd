@echo off
setlocal
chcp 65001 >nul
title MEOWIS V2 INSTALLER
color 0B

for %%I in ("%~dp0.") do set "PROJECT=%%~fI"
set "ORIGINAL=C:\Users\aland\meowis-ai"

echo.
echo ============================================================
echo       MEOWIS V2 - SAKER INSTALLATION OCH UPPGRADERING
echo ============================================================
echo.

if /I "%PROJECT%"=="%ORIGINAL%" (
 echo [STOPP] Originalprojektet meowis-ai far aldrig andras.
 pause
 exit /b 1
)
if /I not "%PROJECT%"=="C:\Users\aland\meowis-v2" (
 echo [STOPP] Installatoren maste ligga i C:\Users\aland\meowis-v2.
 echo Aktuell mapp: %PROJECT%
 pause
 exit /b 1
)
if not exist "%PROJECT%\server.js" (
 echo [FEL] server.js saknas.
 pause
 exit /b 1
)
if not exist "%PROJECT%\public\index.html" (
 echo [FEL] public\index.html saknas.
 pause
 exit /b 1
)

echo [1/6] Kontrollerar Node.js och npm...
where node >nul 2>nul
if errorlevel 1 (
 echo [FEL] Installera Node.js 22.5 eller senare.
 pause
 exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
 echo [FEL] npm hittades inte.
 pause
 exit /b 1
)
node -e "require('node:sqlite');require('node:crypto')" >nul 2>nul
if errorlevel 1 (
 echo [FEL] node:sqlite saknas. Anvand Node.js 22.5 eller senare.
 node --version
 pause
 exit /b 1
)
node --version

echo.
echo [2/6] Skapar full sakerhetskopia fore nagra andringar...
for /f %%T in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd_HHmmss"') do set "STAMP=%%T"
if not defined STAMP (
 echo [FEL] Kunde inte skapa tidsstampel.
 pause
 exit /b 1
)
set "BACKUP_DIR=%PROJECT%\backups\meowis-v2_%STAMP%"
if exist "%BACKUP_DIR%" (
 echo [FEL] Backup-mappen finns redan. Avbryter utan att skriva over den.
 pause
 exit /b 1
)
mkdir "%PROJECT%\backups" >nul 2>nul
robocopy "%PROJECT%" "%BACKUP_DIR%" /E /COPY:DAT /DCOPY:DAT /R:1 /W:1 /XD "%PROJECT%\backups"
if errorlevel 8 (
 echo [FEL] Kopieringen misslyckades. Inga installationssteg kors.
 pause
 exit /b 1
)
if not exist "%BACKUP_DIR%\server.js" (
 echo [FEL] Kunde inte verifiera server.js i sakerhetskopian.
 pause
 exit /b 1
)
if exist "%PROJECT%\.env" if not exist "%BACKUP_DIR%\.env" (
 echo [FEL] .env kom inte med i sakerhetskopian. Avbryter.
 pause
 exit /b 1
)
echo       Verifierad backup: %BACKUP_DIR%
echo       .env andras inte av installatoren.

cd /d "%PROJECT%"
echo.
echo [3/6] Installerar projektets beroenden...
call npm.cmd install --no-audit --no-fund
if errorlevel 1 (
 echo [FEL] npm install misslyckades. Backupen finns kvar.
 pause
 exit /b 1
)

echo.
echo [4/6] Kor projektets tester...
call npm.cmd test
if errorlevel 1 (
 echo [FEL] Testerna misslyckades. Backupen finns kvar for aterstallning.
 pause
 exit /b 1
)

echo.
echo [5/6] Kontrollerar agarkonto...
for /f %%A in ('node check-owner.js') do set "OWNER_STATE=%%A"
if /I "%OWNER_STATE%"=="missing" (
 echo Inget agarkonto finns annu. Skapa det i webblasaren efter serverstart.
) else if /I not "%OWNER_STATE%"=="exists" (
 echo [FEL] Kunde inte kontrollera agarkontot.
 pause
 exit /b 1
)

echo.
echo [6/6] Startar MEOWIS V2...
echo Oppna http://localhost:3000 i webblasaren. Stoppa servern med Ctrl+C.
call npm.cmd start
exit /b %errorlevel%
