$asm = [System.Reflection.Assembly]::LoadFrom("C:\Program Files (x86)\K'NEX Robotics\K'NEX_Control.dll")
$knex = New-Object KNex_Control.KNexInterface

Write-Host "Checking IsUSBConnected()..."
$isConn = $knex.IsUSBConnected()
Write-Host "IsUSBConnected: $isConn"

if ($isConn) {
    Write-Host "Connecting to controller via USBHID64..."
    $port = [KNex_Control.KNexConstants+Port]::USBHID64
    $res = $knex.Connect($port, [System.Net.IPAddress]::Any, [System.Net.IPAddress]::Any)
    Write-Host "Connect result: $res"

    if ($res) {
        $fw = ""
        $resFw = $knex.Production_GetFirmwareVersion([ref]$fw)
        Write-Host "Firmware Version: $fw (success: $resFw)"

        $batt = $knex.GetBatteryVoltage()
        Write-Host "Battery Voltage: $batt V"

        Write-Host "`n>>> TESTING MOTOR A: RUNNING FORWARD FOR 2 SECONDS AT 60% SPEED <<<"
        $action = [KNex_Control.KNexConstants+MotorAction]::Time
        $knex.SetMotorValue(0, $action, [float]2.0, [sbyte]60)

        Start-Sleep -Seconds 3

        Write-Host ">>> STOPPING ALL MOTORS <<<"
        $knex.CP_Stop()

        $knex.Disconnect()
        Write-Host "Disconnected cleanly."
    }
} else {
    Write-Host "USB not detected."
}
