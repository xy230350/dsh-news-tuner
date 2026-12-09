@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PATH=C:\msys64\ucrt64\bin;%PATH%
echo 仓库已在本地提交好，下面只做一步：推到你的 GitHub。
git remote remove origin 2>nul
git remote add origin https://github.com/xy230350/dsh-news-tuner.git
git push -u origin main
echo.
echo 如果提示登录：用户名填 xy230350，密码栏填 Personal Access Token（不是登录密码）。
pause
