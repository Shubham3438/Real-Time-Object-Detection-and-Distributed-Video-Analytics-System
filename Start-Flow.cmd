@echo off
setlocal
cd /d "%~dp0"
echo Starting Flow. Leave Docker Desktop running while you scan.
docker compose up --build -d --wait
if errorlevel 1 (
  echo Check Docker Desktop and make sure the old Flow stack is stopped.
  docker compose ps -a
  pause
  exit /b 1
)
start "" "http://localhost:8090"
