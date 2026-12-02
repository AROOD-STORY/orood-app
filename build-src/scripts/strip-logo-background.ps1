Add-Type -AssemblyName System.Drawing

$inputPath = Join-Path $PSScriptRoot '..\app-icon.png'
$outputPath = Join-Path $PSScriptRoot '..\logo-transparent.png'
$loaded = [System.Drawing.Bitmap]::new([System.IO.Path]::GetFullPath($inputPath))
$source = [System.Drawing.Bitmap]::new($loaded.Width, $loaded.Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [System.Drawing.Graphics]::FromImage($source)
try { $graphics.DrawImage($loaded, 0, 0, $loaded.Width, $loaded.Height) }
finally { $graphics.Dispose(); $loaded.Dispose() }
try {
    $samples = @(
        $source.GetPixel(4, 4),
        $source.GetPixel($source.Width - 5, 4),
        $source.GetPixel(4, $source.Height - 5),
        $source.GetPixel($source.Width - 5, $source.Height - 5)
    )
    $background = [pscustomobject]@{
        R = [int](($samples | Measure-Object R -Average).Average)
        G = [int](($samples | Measure-Object G -Average).Average)
        B = [int](($samples | Measure-Object B -Average).Average)
    }
    $left = $source.Width; $top = $source.Height; $right = 0; $bottom = 0
    for ($y = 0; $y -lt $source.Height; $y++) {
        for ($x = 0; $x -lt $source.Width; $x++) {
            $pixel = $source.GetPixel($x, $y)
            $dominant = [Math]::Max($pixel.R, $pixel.B)
            if ($pixel.G -gt ($dominant * 1.1) -and $pixel.G -gt 2) {
                $source.SetPixel($x, $y, [System.Drawing.Color]::FromArgb(0, 0, 0, 0))
                continue
            }
            $current = $source.GetPixel($x, $y)
            if ($current.A -gt 12) { $left = [Math]::Min($left, $x); $right = [Math]::Max($right, $x); $top = [Math]::Min($top, $y); $bottom = [Math]::Max($bottom, $y) }
        }
    }
    $margin = 10
    $left = [Math]::Max(0, $left - $margin); $top = [Math]::Max(0, $top - $margin)
    $right = [Math]::Min($source.Width - 1, $right + $margin); $bottom = [Math]::Min($source.Height - 1, $bottom + $margin)
    $rect = [System.Drawing.Rectangle]::new($left, $top, $right - $left + 1, $bottom - $top + 1)
    $cropped = $source.Clone($rect, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    try { $cropped.Save([System.IO.Path]::GetFullPath($outputPath), [System.Drawing.Imaging.ImageFormat]::Png) }
    finally { $cropped.Dispose() }
    Write-Output "Saved transparent logo $($rect.Width)x$($rect.Height) to $outputPath"
}
finally { $source.Dispose() }
