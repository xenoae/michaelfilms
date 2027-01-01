# Turns the panel folder into Michaelfilms.zxp, the signed file buyers install, and installs it in your own After Effects.
# Run it from C:\FIlm\Website:   powershell -ExecutionPolicy Bypass -File panel\make.ps1
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$tools = Join-Path $env:LOCALAPPDATA 'Michaelfilms'
$exe = Join-Path $tools 'ZXPSignCmd.exe'
$cert = Join-Path $tools 'panel-signature.p12'
$out = Join-Path $here 'Michaelfilms.zxp'
$new = Join-Path $here 'new.zxp'
New-Item -ItemType Directory -Force $tools | Out-Null

# Adobe's own signing tool, checked against the exact file this was made with
$sum = 'ffc2223167225ce61d024eb463fc5ad1a1be16133f99ef334a646f7311916c98'
if (-not (Test-Path $exe)) {
  Write-Host "Getting Adobe's signing tool"
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest 'https://raw.githubusercontent.com/Adobe-CEP/CEP-Resources/5fd8f99eb0c53f8facff8179c031bfdb837fdb4d/ZXPSignCMD/4.1.3/x64/ZXPSignCmd.exe' -OutFile $exe -UseBasicParsing
}
if ((Get-FileHash $exe -Algorithm SHA256).Hash -ne $sum) { Remove-Item $exe; throw 'The signing tool was not the file Adobe published. Nothing was run. Try again.' }

# the signature is yours. It stays on this PC, outside the website folder, so it never goes to GitHub
$secure = Read-Host 'Password for your signature (make one up the first time, letters and numbers)' -AsSecureString
$pass = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
if ($pass -notmatch '^[A-Za-z0-9]{6,}$') { throw 'Use at least 6 letters and numbers, nothing else.' }
if (-not (Test-Path $cert)) {
  & $exe -selfSignedCert US PA Michaelfilms Michaelfilms $pass $cert -validityDays 5475 | Out-Host
  if (-not (Test-Path $cert)) { throw 'The signature could not be made.' }
}
if (Test-Path $new) { Remove-Item $new }
& $exe -sign (Join-Path $here 'Michaelfilms') $new $cert $pass -tsa http://timestamp.digicert.com | Out-Host
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $new)) {
  Write-Host 'The time stamp server did not answer, signing without it'
  if (Test-Path $new) { Remove-Item $new }
  & $exe -sign (Join-Path $here 'Michaelfilms') $new $cert $pass | Out-Host
}
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $new)) { throw 'Signing did not work. Is the password right?' }
& $exe -verify $new | Out-Host
if ($LASTEXITCODE -ne 0) { throw 'The finished file did not pass its check.' }
Move-Item -Force $new $out

# a .zxp is a zip, so installing it for yourself is unpacking it where After Effects looks
$app = Join-Path $env:APPDATA 'Adobe\CEP\extensions\com.michaelfilms.panel'
$zip = Join-Path $tools 'panel.zip'
Copy-Item -Force $out $zip
if (Test-Path $app) { Remove-Item -Recurse -Force $app }
Expand-Archive -Force $zip $app
Write-Host ''
Write-Host 'Done. Restart After Effects, then open Window, Extensions, Michaelfilms.'
Write-Host 'When it works, push panel\Michaelfilms.zxp and the download page goes live.'
