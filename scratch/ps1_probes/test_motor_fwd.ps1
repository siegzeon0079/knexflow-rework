Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.Win32.SafeHandles;

public class KnexMotorDirect {
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Auto)]
    public static extern SafeFileHandle CreateFile(
        string lpFileName,
        uint dwDesiredAccess,
        uint dwShareMode,
        IntPtr lpSecurityAttributes,
        uint dwCreationDisposition,
        uint dwFlagsAndAttributes,
        IntPtr hTemplateFile);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool WriteFile(SafeFileHandle hFile, byte[] lpBuffer, uint nNumberOfBytesToWrite, out uint lpNumberOfBytesWritten, IntPtr lpOverlapped);
}
"@

$path = '\\?\hid#vid_2a3a&pid_03e8#6&356e25fc&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}'
$access = [uint32]3221225472
$share = [uint32]3
$handle = [KnexMotorDirect]::CreateFile($path, $access, $share, [IntPtr]::Zero, 3, 0, [IntPtr]::Zero)

if ($handle.IsInvalid) {
    Write-Host "Handle Invalid"
    exit
}

Write-Host "=========================================================="
Write-Host "  TESTING CONTINUOUS MOTOR STREAM (WATCHDOG REFRESH)     "
Write-Host "  Driving Motor A, B, C, D at Full Power for 4 seconds... "
Write-Host "=========================================================="

# Packet format with Report ID 0 at index 0:
# [ReportID=0, 0x55, 0xAA, CMD=0x01, LEN=0x03, Motor=0, Dir=1, Speed=255, Checksum]
# Checksum is sum of (0x55 + 0xAA + 0x01 + 0x03 + 0 + 1 + 255) & 0xFF = 0x5D
$packetA = New-Object byte[] 65
$packetA[0] = 0
$packetA[1] = 0x55
$packetA[2] = 0xAA
$packetA[3] = 0x01 # CMD
$packetA[4] = 0x03 # LEN
$packetA[5] = 0x00 # Motor A (0)
$packetA[6] = 0x01 # Direction 1 (FWD)
$packetA[7] = 0xFF # Speed 255
$packetA[8] = 0x5D # Checksum

# Also test Alternative Format B: 4-Motor State Vector [0, 1, 255, 1, 255, 1, 255, 1, 255]
$packetAll = New-Object byte[] 65
$packetAll[0] = 0
$packetAll[1] = 1   # A dir
$packetAll[2] = 255 # A spd
$packetAll[3] = 1   # B dir
$packetAll[4] = 255 # B spd
$packetAll[5] = 1   # C dir
$packetAll[6] = 255 # C spd
$packetAll[7] = 1   # D dir
$packetAll[8] = 255 # D spd

# Also test Alternative Format C: [0, 0x01, 1, 255, 1, 255, 1, 255, 1, 255]
$packetCmd = New-Object byte[] 65
$packetCmd[0] = 0
$packetCmd[1] = 0x01
$packetCmd[2] = 1
$packetCmd[3] = 255
$packetCmd[4] = 1
$packetCmd[5] = 255
$packetCmd[6] = 1
$packetCmd[7] = 255
$packetCmd[8] = 1
$packetCmd[9] = 255

Write-Host "Phase 1: Sending Format B (State Vector all ports) for 2 seconds..."
$sw = [System.Diagnostics.Stopwatch]::StartNew()
while ($sw.ElapsedMilliseconds -lt 2000) {
    $written = [uint32]0
    [KnexMotorDirect]::WriteFile($handle, $packetAll, 65, [ref]$written, [IntPtr]::Zero) | Out-Null
    [System.Threading.Thread]::Sleep(30) # 30ms heartbeat
}

Write-Host "Phase 2: Sending Format A (Binary Sync Frame 0x55 0xAA) for 2 seconds..."
$sw.Restart()
while ($sw.ElapsedMilliseconds -lt 2000) {
    $written = [uint32]0
    [KnexMotorDirect]::WriteFile($handle, $packetA, 65, [ref]$written, [IntPtr]::Zero) | Out-Null
    [System.Threading.Thread]::Sleep(30) # 30ms heartbeat
}

Write-Host "Phase 3: Sending Format C (Opcode 0x01 prefix) for 2 seconds..."
$sw.Restart()
while ($sw.ElapsedMilliseconds -lt 2000) {
    $written = [uint32]0
    [KnexMotorDirect]::WriteFile($handle, $packetCmd, 65, [ref]$written, [IntPtr]::Zero) | Out-Null
    [System.Threading.Thread]::Sleep(30)
}

# Stop all
$stopBuf = New-Object byte[] 65
$written = [uint32]0
[KnexMotorDirect]::WriteFile($handle, $stopBuf, 65, [ref]$written, [IntPtr]::Zero) | Out-Null

$handle.Close()
Write-Host "Motor Test Sequence Complete!"
