Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.Win32.SafeHandles;

public class KnexQueryTest {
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
$handle = [KnexQueryTest]::CreateFile($path, $access, $share, [IntPtr]::Zero, 3, $flags, [IntPtr]::Zero)

if ($handle.IsInvalid) {
    Write-Host "Failed to open handle"
    exit
}

$queries = @(
    @{ Name = "Empty 0s"; Bytes = (New-Object byte[] 65) },
    @{ Name = "CMD 0x01 (Status/Outputs)"; Bytes = ( [byte[]]@(0, 1) + (New-Object byte[] 63) ) },
    @{ Name = "CMD 0x02 (Query Inputs)"; Bytes = ( [byte[]]@(0, 2) + (New-Object byte[] 63) ) },
    @{ Name = "CMD 0x10 (Poll Sensors)"; Bytes = ( [byte[]]@(0, 0x10) + (New-Object byte[] 63) ) },
    @{ Name = "Binary Sync [55 AA 10]"; Bytes = ( [byte[]]@(0, 0x55, 0xAA, 0x10, 0x00, 0x0F) + (New-Object byte[] 59) ) },
    @{ Name = "ASCII '?IN'"; Bytes = ( [byte[]]@(0, 0x3F, 0x49, 0x4E, 0x0D, 0x0A) + (New-Object byte[] 59) ) },
    @{ Name = "Flowol '?'"; Bytes = ( [byte[]]@(0, 0x3F, 0x0D) + (New-Object byte[] 62) ) },
    @{ Name = "Motor All Fwd Test [0, 1, 255, 1, 255, 1, 255, 1, 255]"; Bytes = ( [byte[]]@(0, 1, 255, 1, 255, 1, 255, 1, 255) + (New-Object byte[] 56) ) }
)

$hEvent = [KnexQueryTest]::CreateEvent([IntPtr]::Zero, $true, $false, $null)

foreach ($q in $queries) {
    Write-Host "Sending query candidate: $($q.Name)..."
    $written = [uint32]0
    [KnexQueryTest]::WriteFile($handle, $q.Bytes, 65, [ref]$written, [IntPtr]::Zero) | Out-Null
    
    $ov = New-Object System.Threading.NativeOverlapped
    $ov.EventHandle = $hEvent
    $buf = New-Object byte[] 65
    $read = [uint32]0
    
    [KnexQueryTest]::ReadFile($handle, $buf, 65, [ref]$read, [ref]$ov) | Out-Null
    $waitRes = [KnexQueryTest]::WaitForSingleObject($hEvent, 200) # wait 200ms
    if ($waitRes -eq 0) {
        $transferred = [uint32]0
        [KnexQueryTest]::GetOverlappedResult($handle, [ref]$ov, [ref]$transferred, $false) | Out-Null
        Write-Host ">>> RESPONSE RECEIVED for $($q.Name)! ($transferred bytes)" -ForegroundColor Green
        Write-Host ([BitConverter]::ToString($buf, 0, [int]$transferred))
        break
    } else {
        Write-Host "No response within 200ms."
    }
}

[KnexQueryTest]::CloseHandle($hEvent) | Out-Null
$handle.Close()
