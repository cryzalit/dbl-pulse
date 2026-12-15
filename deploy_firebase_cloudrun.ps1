$Zip = "$HOME\Downloads\dbl-pulse-nextjs-v3.zip"
$Dir = "$HOME\Projects\dbl-pulse"

Expand-Archive -Path $Zip -DestinationPath $Dir -Force
Set-Location $Dir
git init -b main
git add -A
git commit -m "feat: DBL Pulse v3.0 initial release"
git remote add origin https://github.com/cryzalit/dbl-pulse.git
git push -u origin main