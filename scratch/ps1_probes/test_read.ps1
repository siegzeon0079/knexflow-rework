Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.Win32.SafeHandles;

public class KnexReadTest {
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
    public static extern bool ReadFile(SafeFileHandle hFile, byte[] lpBuffer, uint nNumberOfBytesToRead, out uint lpNumberOfBytesRead, [In] ref NativeOverlapped lpOverlapped);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool GetOverlappedResult(SafeFileHandle hFile, [In] ref NativeOverlapped lpOverlapped, out uint lpNumberOfBytesTransferred, bool bWait);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern IntPtr CreateEvent(IntPtr lpEventAttributes, bool bManualReset, bool bInitialState, string lpName);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool CloseHandle(IntPtr hObject);
}
"@

$path = '\\?\hid#vid_2a3a&pid_03e8#6&356e25fc&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}'
# FILE_FLAG_OVERLAPPED = 0x40000000
$flags = [uint32]0x40000000
$access = [uint32]3221225472
$share = [uint32]3
$handle = [KnexReadTest]::CreateFile($path, $access, $share, [IntPtr]::Zero, 3, $flags, [IntPtr]::Zero)

if ($handle.IsInvalid) {
    Write-Host "Failed to open handle"
    exit
}

Write-Host "Waiting up to 2 seconds for an Input Report from K'NEX brick..."
$hEvent = [KnexReadTest]::CreateEvent([IntPtr]::Zero, $true, $false, $null)
$ov = New-Object System.Threading.NativeOverlapped
$ov.EventHandle = $hEvent

$buf = New-Object byte[] 65
$read = [uint32]0

$ok = [KnexReadTest]::ReadFile($handle, $buf, 65, [ref]$read, [ref]$ov)
$waitRes = [KnexReadTest]::WaitForSingleObject($hEvent, 2000)

if ($waitRes -eq 0) {
    # Signaled!
    $transferred = [uint32]0
    [KnexReadTest]::GetOverlappedResult($handle, [ref]$ov, [ref]$transferred, $false) | Out-Null
    Write-Host "INPUT REPORT RECEIVED! Length: $transferred bytes"
    Write-Host ([BitConverter]::ToString($buf, 0, [int]$transferred))
} else {
    Write-Host "No Input Report received within 2s (Status: $waitRes). The device only sends reports when queried or polled!"
}

[KnexReadTest]::CloseHandle($hEvent) | Out-Null
$handle.Close()
