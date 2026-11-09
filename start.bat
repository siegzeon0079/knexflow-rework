@echo off
setlocal
cd /d "%~dp0"
set "PYTHONPATH=%~dp0python"

echo ================================================================
echo   Launching K'NEX Flow Web Studio with Compiler Backend...
echo   Directory: %~dp0
echo ================================================================

python -m knexflow_library studio -p 8080 --dir "%~dp0."

if errorlevel 1 (
    echo.
    echo [ERROR] Failed to start K'NEX Flow Studio.
    pause
)
