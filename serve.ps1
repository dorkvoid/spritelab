param(
  [int]$Port = 8080,
  [string]$Root = $PSScriptRoot
)

$ErrorActionPreference = 'Stop'
$rootFull = [System.IO.Path]::GetFullPath($Root)
$prefix = "http://localhost:$Port/"

$mimeTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.htm'  = 'text/html; charset=utf-8'
  '.js'   = 'text/javascript; charset=utf-8'
  '.mjs'  = 'text/javascript; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.gif'  = 'image/gif'
  '.webp' = 'image/webp'
  '.svg'  = 'image/svg+xml'
  '.ico'  = 'image/x-icon'
  '.woff' = 'font/woff'
  '.woff2'= 'font/woff2'
  '.ttf'  = 'font/ttf'
  '.mp3'  = 'audio/mpeg'
  '.wav'  = 'audio/wav'
  '.ogg'  = 'audio/ogg'
  '.m4a'  = 'audio/mp4'
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($prefix)
$listener.Start()
Write-Host "SPRITELAB dev server running at $prefix (serving $rootFull)"

try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $req = $ctx.Request
    $res = $ctx.Response
    try {
      $urlPath = [System.Uri]::UnescapeDataString($req.Url.AbsolutePath)
      if ($urlPath -eq '/' -or $urlPath -eq '') { $urlPath = '/index.html' }
      $relPath = $urlPath.TrimStart('/').Replace('/', [System.IO.Path]::DirectorySeparatorChar)
      $fullPath = [System.IO.Path]::GetFullPath((Join-Path $rootFull $relPath))

      if (-not $fullPath.StartsWith($rootFull, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $fullPath -PathType Leaf)) {
        $res.StatusCode = 404
        $bytes = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found: $urlPath")
        $res.ContentType = 'text/plain; charset=utf-8'
        $res.ContentLength64 = $bytes.Length
        $res.OutputStream.Write($bytes, 0, $bytes.Length)
      } else {
        $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
        $res.ContentType = if ($mimeTypes.ContainsKey($ext)) { $mimeTypes[$ext] } else { 'application/octet-stream' }
        $res.Headers['Cache-Control'] = 'no-store'
        $res.Headers['Accept-Ranges'] = 'bytes'

        $fileInfo = New-Object System.IO.FileInfo($fullPath)
        $fileLen = $fileInfo.Length
        $rangeHeader = $req.Headers['Range']
        $start = [int64]0
        $end = $fileLen - 1
        $isPartial = $false

        if ($rangeHeader -and $rangeHeader -match '^bytes=(\d*)-(\d*)$') {
          $rStart = $Matches[1]
          $rEnd = $Matches[2]
          if ($rStart -ne '' -and $rEnd -ne '') {
            $start = [int64]$rStart
            $end = [int64]$rEnd
          } elseif ($rStart -ne '') {
            $start = [int64]$rStart
            # Cap open-ended range chunks to 2 MB so media buffering never blocks single-threaded dev serving
            $end = [Math]::Min($fileLen - 1, $start + [int64]2097151)
          } elseif ($rEnd -ne '') {
            $suffix = [int64]$rEnd
            $start = [Math]::Max([int64]0, $fileLen - $suffix)
            $end = $fileLen - 1
          }
          if ($start -lt 0 -or $start -ge $fileLen -or $end -lt $start) {
            $res.StatusCode = 416
            $res.Headers['Content-Range'] = "bytes */$fileLen"
            $res.ContentLength64 = 0
            continue
          }
          if ($end -ge $fileLen) { $end = $fileLen - 1 }
          $isPartial = $true
        }

        $sendLen = ($end - $start) + 1
        if ($isPartial) {
          $res.StatusCode = 206
          $res.Headers['Content-Range'] = "bytes $start-$end/$fileLen"
        } else {
          $res.StatusCode = 200
        }
        $res.ContentLength64 = $sendLen

        if ($req.HttpMethod -ne 'HEAD' -and $sendLen -gt 0) {
          $fs = [System.IO.File]::Open($fullPath, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
          try {
            if ($start -gt 0) { [void]$fs.Seek($start, [System.IO.SeekOrigin]::Begin) }
            $buf = New-Object byte[] 65536
            $remaining = $sendLen
            while ($remaining -gt 0) {
              $toRead = [int][Math]::Min([int64]$buf.Length, $remaining)
              $read = $fs.Read($buf, 0, $toRead)
              if ($read -le 0) { break }
              $res.OutputStream.Write($buf, 0, $read)
              $remaining -= $read
            }
          } finally {
            $fs.Dispose()
          }
        }
      }
    } catch {
      try {
        $res.StatusCode = 500
      } catch {}
    } finally {
      try { $res.OutputStream.Close() } catch {}
    }
  }
} finally {
  $listener.Stop()
  $listener.Close()
}
