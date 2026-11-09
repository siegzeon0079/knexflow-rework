@echo off
title K'NEX Flow Studio
echo Starting K'NEX Flow Studio...
python -m knexflow_library studio
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo K'NEX Flow Studio encountered an error.
    pause
)
