@echo off
title Field Manual Vault
cd /d "%~dp0"
where py >nul 2>nul && (py -3 server\fmv_server.py %* & goto :end)
where python >nul 2>nul && (python server\fmv_server.py %* & goto :end)
echo Python 3 was not found on this computer.
echo The manuals still open without it: double-click index.html.
echo To use the map, install Python 3 from python.org (tick "Add python.exe to PATH") and run this again.
pause
:end
