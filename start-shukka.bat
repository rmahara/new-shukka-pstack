@echo off
rem ============================================================
rem  shukka-web launcher for Windows
rem  - ASCII only on purpose (cmd reads this file with the console code page)
rem  - keep CRLF line endings (see .gitattributes)
rem  Optional environment variables:
rem    SHUKKA_DB          DB file             (default: data\shukka.db)
rem    PORT               listen port         (default: 3000)
rem    SHUKKA_LEGACY_DB   legacy shukka.db to migrate on first run
rem    SHUKKA_NO_BROWSER  set to 1 to not open the browser
rem ============================================================
setlocal EnableExtensions
rem UTF-8 console so that the Japanese output of the Node tools is not garbled
chcp 65001 >nul
cd /d "%~dp0"
title shukka-web

if not defined SHUKKA_DB set "SHUKKA_DB=data\shukka.db"
if not defined PORT set "PORT=3000"

rem ---- Node.js 24 or later ----
where node >nul 2>&1
if errorlevel 1 goto :no_node
node -e "process.exit(Number(process.versions.node.split('.')[0])>=24?0:1)"
if errorlevel 1 goto :old_node

rem ---- dependencies ----
if exist "node_modules\" goto :deps_ok
echo [shukka] Installing dependencies - npm ci ...
call npm ci
if errorlevel 1 goto :fail
:deps_ok

rem ---- DB (first run only) ----
if exist "%SHUKKA_DB%" goto :run
for %%I in ("%SHUKKA_DB%") do if not exist "%%~dpI" mkdir "%%~dpI"

set "LEGACY="
if defined SHUKKA_LEGACY_DB set "LEGACY=%SHUKKA_LEGACY_DB%"
if not defined LEGACY if exist "%~dp0..\legacy-shukka\publish\shukka.db" set "LEGACY=%~dp0..\legacy-shukka\publish\shukka.db"
if not defined LEGACY goto :make_empty
echo [shukka] Legacy DB found: %LEGACY%
choice /c YN /m "Migrate it into the new DB (Y), or start with an empty DB (N)"
if errorlevel 2 goto :make_empty

echo [shukka] Migrating ...
call npm run migrate -- "%LEGACY%" "%SHUKKA_DB%"
if errorlevel 1 goto :fail
goto :make_user

:make_empty
echo [shukka] Creating an empty DB ...
call npm run init-db -- "%SHUKKA_DB%"
if errorlevel 1 goto :fail

:make_user
echo.
echo [shukka] Creating the administrator user: admin
echo [shukka] The password is shown ONLY ONCE below. Write it down.
echo.
call npm run add-user -- "%SHUKKA_DB%" admin kanri Administrator
if errorlevel 1 goto :fail
echo.
pause

rem ---- start ----
:run
echo [shukka] Login ID of the first administrator: admin  (its password was shown only at the first run)
echo [shukka] Starting: http://127.0.0.1:%PORT%/   (Ctrl+C to stop)
if defined SHUKKA_NO_BROWSER goto :serve
start "" /min cmd /c "ping -n 4 127.0.0.1 >nul && start http://127.0.0.1:%PORT%/"
:serve
call npm start -- "%SHUKKA_DB%"
echo.
echo [shukka] The server has stopped.
pause
exit /b %errorlevel%

:no_node
echo [ERROR] Node.js was not found. Install Node.js 24 or later: https://nodejs.org/
goto :fail
:old_node
echo [ERROR] Node.js 24 or later is required. Installed version:
node -v
goto :fail
:fail
echo.
echo [shukka] Failed. See the messages above.
pause
exit /b 1
