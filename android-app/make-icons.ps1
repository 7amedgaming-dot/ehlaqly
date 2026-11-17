# Makes the Android launcher icons and splash from the site's icon (public/icons/maskable-512.png).
# Run from android-app/:  powershell -ExecutionPolicy Bypass -File make-icons.ps1
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$src = [System.Drawing.Bitmap]::FromFile((Join-Path $root '..\public\icons\maskable-512.png'))
$res = Join-Path $root 'android\app\src\main\res'

function Save-Resized($size, $path) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.DrawImage($src, 0, 0, $size, $size)
  $g.Dispose()
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

# density: legacy icon (48dp), adaptive foreground (108dp)
$d = @{ 'mdpi' = 1; 'hdpi' = 1.5; 'xhdpi' = 2; 'xxhdpi' = 3; 'xxxhdpi' = 4 }
foreach ($k in $d.Keys) {
  $dir = Join-Path $res "mipmap-$k"
  Save-Resized ([int](48 * $d[$k])) (Join-Path $dir 'ic_launcher.png')
  Save-Resized ([int](48 * $d[$k])) (Join-Path $dir 'ic_launcher_round.png')
  Save-Resized ([int](108 * $d[$k])) (Join-Path $dir 'ic_launcher_foreground.png')
}
# splash (older Android): the icon in the middle, drawn by drawable/splash.xml
Save-Resized 288 (Join-Path $res 'drawable\splash_icon.png')
$src.Dispose()
Write-Output 'icons ok'
