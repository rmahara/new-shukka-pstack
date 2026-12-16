@echo off
rem ============================================================
rem  shukka-web: reset the password of a user (for a forgotten password)
rem  - ASCII only on purpose (cmd reads this file with the console code page)
rem  - keep CRLF line endings (see .gitattributes)
rem  A new random password is shown ONLY ONCE. The server need not be stopped.
rem  Optional environment variables:
rem    SHUKKA_DB          DB file             (default: data\shukka.db)
rem    SHUKKA_USER_PASSWORD  use this password (12+ chars) instead of a random one
rem ============================================================
setlocal EnableExtensions EnableDelayedExpansion
rem UTF-8 console so that the Japanese output of the Node tool is not garbled
chcp 65001 >nul
cd /d "%~dp0"
title shukka-web reset password

if not defined SHUKKA_DB set "SHUKKA_DB=data\shukka.db"

where node >nul 2>&1
if errorlevel 1 goto :no_node
if not exist "node_modules\" goto :no_deps
if not exist "%SHUKKA_DB%" goto :no_db

set "LOGIN_ID="
set /p "LOGIN_ID=Login ID to reset (press Enter for admin): "
if not defined LOGIN_ID set "LOGIN_ID=admin"
rem a double quote would break the command line below
set LOGIN_ID | "%SystemRoot%\System32\find.exe" """" >nul && goto :bad_id

echo.
call npm run reset-password -- "%SHUKKA_DB%" "!LOGIN_ID!"
if errorlevel 1 goto :fail
echo.
echo [shukka] Write down the password above, then close this window.
pause
exit /b 0

:no_node
echo [ERROR] Node.js was not found. Install Node.js 24 or later: https://nodejs.org/
goto :fail
:no_deps
echo [ERROR] node_modules was not found. Run start-shukka.bat once first.
goto :fail
:no_db
echo [ERROR] The DB file was not found: %SHUKKA_DB%
goto :fail
:bad_id
echo [ERROR] The login ID must not contain a double quote.
goto :fail
:fail
echo.
echo [shukka] Failed. See the messages above.
pause
exit /b 1
