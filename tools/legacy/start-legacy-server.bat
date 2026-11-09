@echo off
title K'NEX Legacy PowerShell Server
echo Starting legacy 32-bit PowerShell Web Server...
"%WINDIR%\SysWOW64\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
pause
