@echo off
rem noodle-gallery-patches - one-paste deploy for the patched image.
rem Run this from the patches folder after build.bat finishes.
rem It changes into the sibling noodle-gallery folder, where the
rem compose files live, and brings the patched stack up.
setlocal
cd /d "%~dp0..\noodle-gallery"
if errorlevel 1 goto badcd
docker compose -f docker-compose.yml -f docker-compose.patches.yml up -d
if errorlevel 1 goto badup
echo Deploy done - the patched gallery stack is up.
echo Hard-refresh the gallery tab in your browser with Ctrl+F5.
exit /b 0
:badcd
echo Deploy FAILED - could not change into the noodle-gallery folder next to this one.
exit /b 1
:badup
echo Deploy FAILED - docker compose up returned an error. Scroll up for the docker output.
exit /b 1
