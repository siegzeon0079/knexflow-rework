$ErrorActionPreference = 'Stop'
$directory = Join-Path 'C:\Program Files (x86)' "K'NEX Robotics"
[Reflection.Assembly]::LoadFrom((Join-Path $directory "K'NEX_Control.dll")) | Out-Null
$manifestPath = Join-Path $env:TEMP 'knexflow-sound-only-slot2.json'
$manifest = Get-Content -Raw $manifestPath | ConvertFrom-Json
$controlProgram = [byte[]]$manifest.controlProgram
$imageArea = [byte[]]$manifest.imageArea
$soundArea = [byte[]]$manifest.soundArea
if ($controlProgram.Length -ne 32768 -or $imageArea.Length -ne 32768 -or $soundArea.Length -ne 131072) {
  throw 'The compiler manifest contains an invalid area size.'
}

$knex = New-Object KNex_Control.KNexInterface
if (-not $knex.IsUSBConnected()) { throw 'The K’NEX controller is not detected over USB.' }
if (-not $knex.Connect([KNex_Control.KNexConstants+Port]::USBHID64, [Net.IPAddress]::Any, [Net.IPAddress]::Any)) {
  throw 'The official K’NEX API could not connect to the controller.'
}

try {
  $slot = -1
  for ($candidate = 0; $candidate -lt 10; $candidate++) {
    $candidatePresent = $false
    $candidateName = ''
    $candidateCompileTime = [DateTime]::MinValue
    if (-not $knex.CP_GetCurrentDownload($candidate, [ref]$candidatePresent, [ref]$candidateName, [ref]$candidateCompileTime)) {
      throw "The official API could not query slot $candidate."
    }
    if ($candidatePresent) {
      throw "Slot $candidate contains '$candidateName'; refusing to start a test while stored programs remain."
    }
    if ($slot -lt 0) { $slot = $candidate }
  }
  if ($slot -lt 0) {
    throw 'No empty program slot is available; refusing to overwrite stored programs.'
  }
  Write-Output "All program slots are empty. Selected slot $slot for the isolated sound test."

  $soundMap = [System.Collections.Generic.Dictionary[int, string]]::new()
  $soundMap.Add(0, (Join-Path (Join-Path $env:TEMP 'knexflow-sound-only-test') 'generated-tone-sequence.wav'))
  $progressCallback = [Action[KNex_Control.KNexInterface+DownloadCallbackActions, int]]{
    param($action, $value)
  }
  $uploaded = $knex.CP_Download_ControlProgram(
    $slot,
    $controlProgram,
    [int]$manifest.controlProgramLength,
    [int]$manifest.controlProgramChecksum,
    $imageArea,
    [int]$manifest.imageLength,
    [int]$manifest.imageChecksum,
    $soundArea,
    [int]$manifest.soundLength,
    [int]$manifest.soundChecksum,
    $progressCallback,
    $soundMap
  )
  if (-not $uploaded) { throw 'The official API reported that the upload failed.' }

  $present = $false
  $name = ''
  $compileTime = [DateTime]::MinValue
  if (-not $knex.CP_GetCurrentDownload($slot, [ref]$present, [ref]$name, [ref]$compileTime)) {
    throw "The official API could not verify slot $slot after upload."
  }
  Write-Output "Upload result: $uploaded"
  Write-Output "After upload: present=$present name='$name' compileTime='$compileTime'"
  if (-not $present -or $name.Trim() -ne $manifest.name) {
    throw "Slot $slot did not verify as the requested program; present=$present name='$name'."
  }
  Write-Output "Uploaded and verified the sound-only program in slot $slot. It was not started."
} finally {
  $knex.Disconnect()
}
