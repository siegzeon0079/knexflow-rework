Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.Win32.SafeHandles;

public class KnexHandshake {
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
    public static extern bool WriteFile(SafeFileHandle hFile, byte[] lpBuffer, uint nNumberOfBytesToWrite, out uint lpNumberOfBytesWritten, IntPtr lpOverlapped);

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
$flags = [uint32]0x40000000
$access = [uint32]3221225472
$share = [uint32]3
$handle = [KnexHandshake]::CreateFile($path, $access, $share, [IntPtr]::Zero, 3, $flags, [IntPtr]::Zero)

if ($handle.IsInvalid) {
    Write-Host "Handle Invalid"
    exit
}

$candidates = @(
    @{ Name = "Connect Opcode 0x01 [0, 0x01, 0, 0...]"; Bytes = ([byte[]]@(0, 0x01) + (New-Object byte[] 63)) },
    @{ Name = "Connect Opcode 0xFF [0, 0xFF, 0, 0...]"; Bytes = ([byte[]]@(0, 0xFF) + (New-Object byte[] 63)) },
    @{ Name = "Connect Opcode 0x80 [0, 0x80, 0, 0...]"; Bytes = ([byte[]]@(0, 0x80) + (New-Object byte[] 63)) },
    @{ Name = "Sync Connect [0, 0x55, 0xAA, 0x00, 0x00]"; Bytes = ([byte[]]@(0, 0x55, 0xAA, 0x00, 0x00) + (New-Object byte[] 60)) },
    @{ Name = "Sync Mode Switch [0, 0x55, 0xAA, 0x05, 0x01, 0x01]"; Bytes = ([byte[]]@(0, 0x55, 0xAA, 0x05, 0x01, 0x01) + (New-Object byte[] 59)) },
    @{ Name = "ASCII 'CONNECT\r\n'"; Bytes = ([byte[]]@(0) + [System.Text.Encoding]::ASCII.GetBytes("CONNECT`r`n") + (New-Object byte[] 55)) },
    @{ Name = "ASCII 'ONLINE\r\n'"; Bytes = ([byte[]]@(0) + [System.Text.Encoding]::ASCII.GetBytes("ONLINE`r`n") + (New-Object byte[] 56)) },
    @{ Name = "ASCII 'M:A:1:255\r\n'"; Bytes = ([byte[]]@(0) + [System.Text.Encoding]::ASCII.GetBytes("M:A:1:255`r`n") + (New-Object byte[] 53)) }
)

$hEvent = [KnexHandshake]::CreateEvent([IntPtr]::Zero, $true, $false, $null)

foreach ($c in $candidates) {
    Write-Host "Trying handshake: $($c.Name)..."
    $written = [uint32]0
    [KnexHandshake]::WriteFile($handle, $c.Bytes, 65, [ref]$written, [IntPtr]::Zero) | Out-Null
    
    $ov = New-Object System.Threading.NativeOverlapped
    $ov.EventHandle = $hEvent
    $buf = New-Object byte[] 65
    $read = [uint32]0
    
    [KnexHandshake]::ReadFile($handle, $buf, 65, [ref]$read, [ref]$ov) | Out-Null
    $waitRes = [KnexHandshake]::WaitForSingleObject($hEvent, 150)
    if ($waitRes -eq 0) {
        $transferred = [uint32]0
        [KnexHandshake]::GetOverlappedResult($handle, [ref]$ov, [ref]$transferred, $false) | Out-Null
        Write-Host ">>> ACK RECEIVED! Transferred: $transferred bytes" -ForegroundColor Green
        if ($transferred -gt 0) {
            Write-Host ([BitConverter]::ToString($buf, 0, [int]$transferred))
        }
    }
}

[KnexHandshake]::CloseHandle($hEvent) | Out-Null
$handle.Close()
Write-Host "Handshake candidate scan finished."
