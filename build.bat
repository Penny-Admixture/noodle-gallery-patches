@echo off
rem noodle-gallery-patches - Windows launcher for build.sh.
rem Finds Git Bash and runs build.sh with any arguments passed through,
rem so the build works from PowerShell or cmd without file associations.
setlocal
set "BASH="
if exist "C:\Program Files\Git\bin\bash.exe" set "BASH=C:\Program Files\Git\bin\bash.exe"
if not defined BASH if exist "C:\Program Files (x86)\Git\bin\bash.exe" set "BASH=C:\Program Files (x86)\Git\bin\bash.exe"
if not defined BASH if exist "%LOCALAPPDATA%\Programs\Git\bin\bash.exe" set "BASH=%LOCALAPPDATA%\Programs\Git\bin\bash.exe"
if not defined BASH goto :nobash
"%BASH%" ./build.sh %*
exit /b %ERRORLEVEL%
:nobash
echo Git Bash was not found in any of the usual Git install locations.
echo Open Git Bash in this folder instead and run ./build.sh there.
exit /b 1
