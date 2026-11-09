# K'NEX Controller Web Server (Native Windows PowerShell - Zero Dependencies)
$port = 8080
$prefix = "http://localhost:$port/"
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

if (-not (Test-Path (Join-Path $root 'index.html'))) {
    $root = Get-Location
}

$compilerBackendReady = $false
try {
    . (Join-Path $PSScriptRoot 'compiler-backend.ps1')
    $compilerBackendReady = $true
    Write-Host "Official compiler backend loaded." -ForegroundColor Green
} catch {
    Write-Warning "Official compiler backend unavailable: $($_.Exception.Message)"
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($prefix)

function Write-JsonResponse($Context, [int]$StatusCode, $Value) {
    $json = ConvertTo-Json -InputObject $Value -Depth 8 -Compress
    $bytes = [Text.Encoding]::UTF8.GetBytes($json)
    $Context.Response.StatusCode = $StatusCode
    $Context.Response.ContentType = 'application/json; charset=utf-8'
    $Context.Response.ContentLength64 = $bytes.Length
    $Context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
}

try {
    $listener.Start()
    Write-Host "==========================================================" -ForegroundColor DarkCyan
    Write-Host "  K'NEX Education Robotics Web Serial Console Active     " -ForegroundColor Cyan
    Write-Host "  URL: $prefix                                            " -ForegroundColor Green
    Write-Host "  Press Ctrl+C in this window to stop the local server.   " -ForegroundColor DarkGray
    Write-Host "==========================================================" -ForegroundColor DarkCyan

    # Listener ready
    Write-Host "Server listening at $prefix"


    while ($listener.IsListening) {
        $context = $listener.GetContext()
        $request = $context.Request
        $response = $context.Response

        $urlPath = $request.Url.LocalPath.TrimStart('/')
        if ($urlPath -eq 'api/compile') {
            try {
                if ($request.HttpMethod -ne 'POST') {
                    Write-JsonResponse $context 405 @{ error = 'Compile endpoint accepts POST only.' }
                } elseif ($request.Url.Host -ne 'localhost' -or
                    $request.Headers['Origin'] -ne $request.Url.GetLeftPart([UriPartial]::Authority)) {
                    Write-JsonResponse $context 403 @{ error = 'Compile requests must come from this local application origin.' }
                } elseif (-not $compilerBackendReady) {
                    Write-JsonResponse $context 503 @{ error = "The official compiler is unavailable. Run the server with 32-bit Windows PowerShell and install K'NEX Robotics." }
                } elseif ($request.ContentType -notlike 'application/json*') {
                    Write-JsonResponse $context 415 @{ error = 'Compile request must use application/json.' }
                } elseif ($request.ContentLength64 -lt 1 -or $request.ContentLength64 -gt 2097152) {
                    Write-JsonResponse $context 413 @{ error = 'Compile request must be between 1 byte and 2 MB.' }
                } else {
                    $reader = [IO.StreamReader]::new($request.InputStream, [Text.Encoding]::UTF8)
                    try {
                        $body = $reader.ReadToEnd()
                    } finally {
                        $reader.Dispose()
                    }
                    $payload = ConvertFrom-Json -InputObject $body -ErrorAction Stop
                    $workspaceXml = [string]$payload.workspaceXml
                    $programName = [string]$payload.programName
                    if ($workspaceXml -match 'knex_(play_note|tone|play_synth|synth_custom|play_melody|sound_output|drive_distance|turn_degrees|thread_def|loop_forever|display_image)') {
                        $pyFile = [IO.Path]::GetTempFileName()
                        try {
                            [IO.File]::WriteAllText($pyFile, $body, [Text.Encoding]::UTF8)
                            $pyRoot = Join-Path $root 'python'
                            $pyScript = "import sys, json; sys.path.insert(0, r'$pyRoot'); import knexflow_library as k; d = json.load(open(r'$pyFile', encoding='utf-8')); print(json.dumps(k.compile_workspace(d.get('workspaceXml',''), d.get('programName') or 'Blockly Program')))"
                            $jsonOut = & python -c $pyScript
                            if ($LASTEXITCODE -ne 0) { throw "Python compiler failed: $jsonOut" }
                            $outBytes = [Text.Encoding]::UTF8.GetBytes(($jsonOut -join "`n"))
                            $context.Response.StatusCode = 200
                            $context.Response.ContentType = 'application/json; charset=utf-8'
                            $context.Response.ContentLength64 = $outBytes.Length
                            $context.Response.OutputStream.Write($outBytes, 0, $outBytes.Length)
                        } finally {
                            Remove-Item $pyFile -ErrorAction SilentlyContinue
                        }
                    } else {
                        $manifest = Convert-BlocklyWorkspaceToCompilerPackage $workspaceXml $programName
                        Write-JsonResponse $context 200 $manifest
                    }
                }
            } catch {
                Write-Warning "Blockly compilation failed: $($_.Exception.Message)"
                Write-JsonResponse $context 422 @{ error = $_.Exception.Message }
            } finally {
                $response.Close()
            }
            continue
        }

        if ([string]::IsNullOrWhiteSpace($urlPath)) {
            $urlPath = "index.html"
        }

        $localFilePath = Join-Path $root $urlPath

        if (Test-Path $localFilePath -PathType Leaf) {
            $ext = [System.IO.Path]::GetExtension($localFilePath).ToLower()
            $contentType = switch ($ext) {
                ".html" { "text/html; charset=utf-8" }
                ".css"  { "text/css; charset=utf-8" }
                ".js"   { "application/javascript; charset=utf-8" }
                ".json" { "application/json" }
                ".png"  { "image/png" }
                ".jpg"  { "image/jpeg" }
                ".svg"  { "image/svg+xml" }
                Default { "application/octet-stream" }
            }

            $bytes = [System.IO.File]::ReadAllBytes($localFilePath)
            $response.ContentType = $contentType
            $response.Headers.Add("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
            $response.Headers.Add("Pragma", "no-cache")
            $response.Headers.Add("Expires", "0")
            $response.ContentLength64 = $bytes.Length
            $response.StatusCode = 200
            $response.OutputStream.Write($bytes, 0, $bytes.Length)
        } else {
            $response.StatusCode = 404
            $errBytes = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found")
            $response.OutputStream.Write($errBytes, 0, $errBytes.Length)
        }
        $response.Close()
    }
} finally {
    $listener.Stop()
    $listener.Close()
}
