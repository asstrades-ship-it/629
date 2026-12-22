@echo off
setlocal
cd /d "%~dp0bulk03\v10" || exit /b 1
set "NODE_OPTIONS="
where node >nul 2>&1 || goto :neednode
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" || goto :neednode
node scripts\pc629.mjs candles
exit /b %errorlevel%
:neednode
echo Install Node.js 24 LTS or later from https://nodejs.org and reopen CMD.
exit /b 1
