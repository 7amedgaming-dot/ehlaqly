# Puts each Android signing secret on the clipboard, one at a time, and opens its GitHub page.
# Nothing is printed except names and lengths. Run:  powershell -ExecutionPolicy Bypass -File scripts\copy-signing-secrets.ps1
$dir  = Join-Path $HOME 'Desktop\New folder\احلقلي - Google Play package'
$info = Get-Content (Join-Path $dir 'signing-key-info.txt') -Encoding UTF8
function Field($label) { (($info | Where-Object { $_ -like "${label}:*" }) -replace "^${label}:\s*", '').Trim() }

$secrets = [ordered]@{
  'ANDROID_KEYSTORE_BASE64'   = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $dir 'signing.keystore')))
  'ANDROID_KEYSTORE_PASSWORD' = Field 'Key store password'
  'ANDROID_KEY_ALIAS'         = Field 'Key alias'
  'ANDROID_KEY_PASSWORD'      = Field 'Key password'
}
$base = 'https://github.com/mediazone2025-web/ehlaqly/settings/secrets/actions/'
$i = 0
foreach ($name in $secrets.Keys) {
  $i++
  $value = $secrets[$name]
  if (-not $value) { Write-Host "($i/4) $name : empty in the file - stop." -ForegroundColor Red; exit 1 }
  Set-Clipboard -Value $value
  Start-Process ($base + $name)
  Write-Host ""
  Write-Host "($i/4) $name  (copied, $($value.Length) characters)" -ForegroundColor Green
  Write-Host "     In the page that opened: clear the box, Ctrl+V, then 'Update secret'."
  Write-Host "     Do not copy anything else now."
  Read-Host "     Press Enter when done" | Out-Null
}
Set-Clipboard -Value ' '
Write-Host "All 4 done. Clipboard cleared." -ForegroundColor Green
