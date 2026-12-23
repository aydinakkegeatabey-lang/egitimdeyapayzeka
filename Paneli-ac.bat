@echo off
chcp 65001 >nul
title Ogretmenin Yapay Zeka Rehberi - Yerel Onizleme
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js bulunamadi.
  echo.
  echo   Yerel onizleme icin Node.js gerekir. https://nodejs.org adresinden
  echo   "LTS" surumunu kurup bu dosyayi yeniden calistir.
  echo.
  echo   Siteyi guncellemek icin buna gerek yok: canli panel her yerden acilir.
  echo     https://www.egitimdeyapayzeka.tr/yonetim.html
  echo.
  pause
  exit /b 1
)

echo.
echo   Yerel onizleme baslatiliyor... Bu pencereyi KAPATMA.
echo.
echo   DIKKAT: Bu pencere yalnizca ONIZLEME icindir; canli siteye yayinlamaz.
echo   Canli siteyi guncellemek icin: https://www.egitimdeyapayzeka.tr/yonetim.html
echo.
echo   Panel tarayicida kendiliginden acilacak.
echo   Isin bitince bu pencerede Ctrl + C yap ya da pencereyi kapat.
echo.

node yerel-sunucu.js 8731 --ac
pause
