Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

public class KnexHidDiag {
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Auto)]
    public static extern SafeFileHandle CreateFile(
        string lpFileName,
        uint dwDesiredAccess,
        uint dwShareMode,
        IntPtr lpSecurityAttributes,
        uint dwCreationDisposition,
        uint dwFlagsAndAttributes,
        IntPtr hTemplateFile);

    [DllImport("hid.dll", SetLastError = true)]
    public static extern bool HidD_GetInputReport(SafeFileHandle HidDeviceObject, byte[] ReportBuffer, uint ReportBufferLength);

    [DllImport("hid.dll", SetLastError = true)]
    public static extern bool HidD_SetOutputReport(SafeFileHandle HidDeviceObject, byte[] ReportBuffer, uint ReportBufferLength);

    [DllImport("hid.dll", SetLastError = true)]
    public static extern bool HidD_SetFeature(SafeFileHandle HidDeviceObject, byte[] ReportBuffer, uint ReportBufferLength);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool WriteFile(SafeFileHandle hFile, byte[] lpBuffer, uint nNumberOfBytesToWrite, out uint lpNumberOfBytesWritten, IntPtr lpOverlapped);
}
"@

$path = '\\?\hid#vid_2a3a&pid_03e8#6&356e25fc&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}'
# GENERIC_READ (0x80000000) | GENERIC_WRITE (0x40000000) = 3221225472
$access = [uint32]3221225472
$share = [uint32]3 # FILE_SHARE_READ | FILE_SHARE_WRITE
$handle = [KnexHidDiag]::CreateFile($path, $access, $share, [IntPtr]::Zero, 3, 0, [IntPtr]::Zero)

if ($handle.IsInvalid) {
    $err = [System.Runtime.InteropServices.Marshal]::GetLastWin32Error()
    Write-Host "CreateFile FAILED with Win32 Error: $err"
    # Try with 0 access (query only)
    $handle = [KnexHidDiag]::CreateFile($path, [uint32]0, $share, [IntPtr]::Zero, 3, 0, [IntPtr]::Zero)
    if ($handle.IsInvalid) {
        Write-Host "CreateFile(0) also failed"
        exit
    }
}

Write-Host ">>> Device Handle Opened Successfully! <<<"

# Test 1: Read Input Report
$inBuf = New-Object byte[] 65
$inBuf[0] = 0
$res = [KnexHidDiag]::HidD_GetInputReport($handle, $inBuf, 65)
if ($res) {
    Write-Host "SUCCESS: HidD_GetInputReport:"
    Write-Host ([BitConverter]::ToString($inBuf))
} else {
    $err = [System.Runtime.InteropServices.Marshal]::GetLastWin32Error()
    Write-Host "HidD_GetInputReport failed (Win32: $err)"
}

# Test 2: Send Output Report using SetOutputReport
Write-Host "Testing SetOutputReport (State Vector format: Motor A FWD at 255)..."
$outBuf = New-Object byte[] 65
$outBuf[0] = 0   # Report ID 0
$outBuf[1] = 1   # Motor A Dir: 1 (FWD)
$outBuf[2] = 255 # Motor A Speed: 255
$resOut = [KnexHidDiag]::HidD_SetOutputReport($handle, $outBuf, 65)
Write-Host "HidD_SetOutputReport result: $resOut"
if (-not $resOut) {
    $err = [System.Runtime.InteropServices.Marshal]::GetLastWin32Error()
    Write-Host "SetOutputReport error code: $err"
}

# Test 3: Send Output Report using WriteFile
$written = [uint32]0
$resWrite = [KnexHidDiag]::WriteFile($handle, $outBuf, 65, [ref]$written, [IntPtr]::Zero)
Write-Host "WriteFile result: $resWrite, bytesWritten: $written"
if (-not $resWrite) {
    $err = [System.Runtime.InteropServices.Marshal]::GetLastWin32Error()
    Write-Host "WriteFile error code: $err"
}

$handle.Close()
