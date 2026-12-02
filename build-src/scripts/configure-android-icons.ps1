$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$iconPath = Join-Path $projectRoot 'app-icon.png'
if (-not (Test-Path -LiteralPath $iconPath -PathType Leaf)) { throw 'app-icon.png is missing from the project root.' }

$iconSource = [System.Drawing.Image]::FromFile($iconPath)
$densitySizes = [ordered]@{
  'mipmap-mdpi' = 48
  'mipmap-hdpi' = 72
  'mipmap-xhdpi' = 96
  'mipmap-xxhdpi' = 144
  'mipmap-xxxhdpi' = 192
}
$brandGreen = [System.Drawing.Color]::FromArgb(2, 99, 8)

try {
  foreach ($density in $densitySizes.Keys) {
    $size = [int]$densitySizes[$density]
    $folder = Join-Path $projectRoot "android\app\src\main\res\$density"
    if (-not (Test-Path -LiteralPath $folder -PathType Container)) { New-Item -ItemType Directory -Path $folder | Out-Null }

    foreach ($name in 'ic_launcher.png','ic_launcher_round.png') {
      $bitmap = [System.Drawing.Bitmap]::new($size, $size)
      $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
      try {
        $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $graphics.DrawImage($iconSource, 0, 0, $size, $size)
        $target = Join-Path $folder $name
        if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Force }
        $bitmap.Save($target, [System.Drawing.Imaging.ImageFormat]::Png)
      } finally { $graphics.Dispose(); $bitmap.Dispose() }
    }

    $foreground = [System.Drawing.Bitmap]::new($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $foregroundGraphics = [System.Drawing.Graphics]::FromImage($foreground)
    try {
      $foregroundGraphics.Clear($brandGreen)
      $foregroundGraphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $foregroundGraphics.DrawImage($iconSource, 0, 0, $size, $size)
      $center = ($size - 1) / 2.0
      $safeRadius = $size * 0.47
      for ($y = 0; $y -lt $size; $y++) {
        for ($x = 0; $x -lt $size; $x++) {
          $dx = $x - $center; $dy = $y - $center
          if (($dx * $dx + $dy * $dy) -gt ($safeRadius * $safeRadius)) {
            $foreground.SetPixel($x, $y, [System.Drawing.Color]::Transparent)
          }
        }
      }
      $target = Join-Path $folder 'ic_launcher_foreground.png'
      if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Force }
      $foreground.Save($target, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally { $foregroundGraphics.Dispose(); $foreground.Dispose() }
  }
} finally { $iconSource.Dispose() }

Write-Output 'Android launcher icons generated from app-icon.png.'
