@echo off
chcp 65001 >nul
cd /d "%~dp0"
where python >nul 2>nul
if %errorlevel%==0 (
  python serve.py
  goto :eof
)
where py >nul 2>nul
if %errorlevel%==0 (
  py serve.py
  goto :eof
)
echo.
echo  未找到 Python。请安装 Python 3.10 或更新版本后重试。
echo  也可以使用任意本地静态服务器托管本文件夹，然后打开 index.html。
echo.
pause
