Add-Type -AssemblyName System.Drawing
$width = 512
$height = 512
$bmp = New-Object System.Drawing.Bitmap $width, $height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias

# Background dark rounded rect
$brushBg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 10, 14, 23))
$g.FillRectangle($brushBg, 0, 0, $width, $height)

# Glowing outer ring
$penCyan = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 6, 182, 212)), 16
$g.DrawEllipse($penCyan, 40, 40, 432, 432)

# Violet inner accent
$penViolet = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 139, 92, 246)), 8
$g.DrawEllipse($penViolet, 70, 70, 372, 372)

# Lightning / Play Crest
$p1 = New-Object System.Drawing.Point(280, 110)
$p2 = New-Object System.Drawing.Point(170, 270)
$p3 = New-Object System.Drawing.Point(250, 270)
$p4 = New-Object System.Drawing.Point(220, 410)
$p5 = New-Object System.Drawing.Point(350, 230)
$p6 = New-Object System.Drawing.Point(270, 230)
$points = [System.Drawing.Point[]]@($p1, $p2, $p3, $p4, $p5, $p6)

$pStart = New-Object System.Drawing.Point(170, 110)
$pEnd = New-Object System.Drawing.Point(350, 410)
$brushLightning = New-Object System.Drawing.Drawing2D.LinearGradientBrush (
    $pStart,
    $pEnd,
    [System.Drawing.Color]::FromArgb(255, 34, 211, 238),
    [System.Drawing.Color]::FromArgb(255, 168, 85, 247)
)
$g.FillPolygon($brushLightning, $points)

# Recording red dot in top right
$brushRed = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 239, 68, 68))
$g.FillEllipse($brushRed, 370, 90, 48, 48)

$targetPng = "c:\Users\Axthrowa\Desktop\Projeler\axt-capture\desktop\icon.png"
$bmp.Save($targetPng, [System.Drawing.Imaging.ImageFormat]::Png)

$hIcon = $bmp.GetHicon()
$icon = [System.Drawing.Icon]::FromHandle($hIcon)
$targetIco = "c:\Users\Axthrowa\Desktop\Projeler\axt-capture\desktop\icon.ico"
$fs = New-Object System.IO.FileStream($targetIco, [System.IO.FileMode]::Create)
$icon.Save($fs)
$fs.Close()
$icon.Dispose()

$g.Dispose()
$bmp.Dispose()
Write-Host "Generated 512x512 icon successfully at $targetPng and $targetIco"
