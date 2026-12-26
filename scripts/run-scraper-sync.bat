@echo off
setlocal
set PLAYWRIGHT_BROWSERS_PATH=C:\pw-browsers
set SSC=C:\Users\PRINCE~1\AppData\Local\Temp\v\Scripts\ssc.exe
"%SSC%" sync
"%SSC%" export --dataset events --sport football --format jsonl --out "C:\Users\PRINCE TECHTUNE\AppData\Local\Temp\scraper-export.jsonl"
node "%~dp0import-scraper-to-supabase.mjs" "C:\Users\PRINCE TECHTUNE\AppData\Local\Temp\scraper-export.jsonl"
