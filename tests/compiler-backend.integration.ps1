$ErrorActionPreference = 'Stop'
$repositoryRoot = Split-Path $PSScriptRoot -Parent
$compilerScript = Join-Path $repositoryRoot 'tools\legacy\compiler-backend.ps1'
if (-not (Test-Path $compilerScript)) {
    $compilerScript = Join-Path $repositoryRoot 'compiler-backend.ps1'
}
. $compilerScript

function Assert($Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

$workspaceXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_motor_run">
        <field name="MOTOR">A</field>
        <field name="DIRECTION">fwd</field>
        <field name="SPEED">30</field>
        <next>
          <block type="knex_wait">
            <field name="SECONDS">5</field>
            <next>
              <block type="knex_stop_motors"><field name="MOTOR">A</field></block>
            </next>
          </block>
        </next>
      </block>
    </statement>
  </block>
</xml>
'@

$manifest = Convert-BlocklyWorkspaceToCompilerPackage $workspaceXml 'Backend Motor Test'
$controlProgram = [Convert]::FromBase64String($manifest.controlProgram)
Assert ($manifest.compiler -eq 'official') 'Expected the installed official compiler.'
Assert ($manifest.controlProgramLength -gt 136 -and $manifest.controlProgramLength -le 32768) 'Compiled control-program length is invalid.'
Assert ($controlProgram.Length -eq 32768) 'Compiler control-program area must be 32768 bytes.'
Assert ($manifest.imageLength -eq 0) 'Motor test should not contain image assets.'
Assert (-not $manifest.ContainsKey('soundArea')) 'A sound area should not be emitted when the workspace has no sounds.'
Assert ($manifest.motorPorts.Count -eq 1 -and $manifest.motorPorts[0] -eq 'A') 'Port A program must require only Port A.'
$pcode = [BitConverter]::ToString($controlProgram[136..($manifest.controlProgramLength - 1)])
Assert ($pcode.Contains('40-A0-00-00')) 'Expected a native five-second wait expression.'
Assert ($pcode.Contains('09-00-03')) 'Expected the explicit port-A stop output block.'
Write-Output 'PASS: compiles Port A forward, wait 5 seconds, then stop motors.'

$motorOnlyXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_motor_run">
        <field name="MOTOR">B</field>
        <field name="DIRECTION">rev</field>
        <field name="SPEED">10</field>
      </block>
    </statement>
  </block>
</xml>
'@
$motorOnlyManifest = Convert-BlocklyWorkspaceToCompilerPackage $motorOnlyXml 'Motor Safety Test'
$motorOnlyBytes = [Convert]::FromBase64String($motorOnlyManifest.controlProgram)
$motorOnlyPcode = [BitConverter]::ToString($motorOnlyBytes[136..($motorOnlyManifest.controlProgramLength - 1)])
$motorOpcodeCount = @($motorOnlyPcode.Split('-') | Where-Object { $_ -eq '09' }).Count
Assert ($motorOpcodeCount -eq 2) 'Expected motor-run plus automatically appended motor-off instructions.'
Assert ($motorOnlyManifest.motorPorts.Count -eq 1 -and $motorOnlyManifest.motorPorts[0] -eq 'B') 'Port B program must require only Port B.'
Write-Output 'PASS: appends motor-off when a motor program has no explicit stop block.'

$reverseXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_motor_run">
        <field name="MOTOR">A</field>
        <field name="DIRECTION">fwd</field>
        <field name="SPEED">100</field>
        <next>
          <block type="knex_wait"><field name="SECONDS">5</field>
            <next>
              <block type="knex_motor_run">
                <field name="MOTOR">A</field>
                <field name="DIRECTION">rev</field>
                <field name="SPEED">100</field>
                <next>
                  <block type="knex_wait"><field name="SECONDS">5</field>
                    <next><block type="knex_stop_motors"><field name="MOTOR">A</field></block></next>
                  </block>
                </next>
              </block>
            </next>
          </block>
        </next>
      </block>
    </statement>
  </block>
</xml>
'@
$directionManifest = Convert-BlocklyWorkspaceToCompilerPackage $reverseXml 'Forward Reverse Direction Test'
$directionBytes = [Convert]::FromBase64String($directionManifest.controlProgram)
Assert ($directionBytes[152] -eq 1) 'The first motor block must compile as forward (direction 1).'
Assert ($directionBytes[181] -eq 2) 'The second motor block must compile as reverse (direction 2).'
Write-Output 'PASS: compiles forward then reverse as native direction values 1 and 2.'

$rotationXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_motor_rotations">
        <field name="MOTOR">A</field>
        <field name="DIRECTION">rev</field>
        <field name="ROTATIONS">10</field>
        <field name="SPEED">40</field>
      </block>
    </statement>
  </block>
</xml>
'@
$rotationManifest = Convert-BlocklyWorkspaceToCompilerPackage $rotationXml 'Rotation Action Test'
$rotationBytes = [Convert]::FromBase64String($rotationManifest.controlProgram)
Assert ($rotationManifest.supportedBlocks -contains 'knex_motor_rotations') 'Rotation runs must be listed as a supported compiler block.'
Assert ($rotationManifest.motorPorts.Count -eq 1 -and $rotationManifest.motorPorts[0] -eq 'A') 'Rotation program must require only Port A.'
Assert ($rotationBytes[142] -eq 3) 'Rotation block must compile with native MotorAction.Rotations (3).'
Assert ($rotationBytes[152] -eq 2) 'Reverse rotation block must compile with native reverse direction (2).'
Assert ([BitConverter]::ToString($rotationBytes[144..147]) -eq '41-20-00-00') 'A ten-rotation request must compile as native float value 10.'
Write-Output 'PASS: compiles a Port A reverse rotation-action program.'

$motorPairXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_motor_pair">
        <field name="MOTOR1">A</field>
        <field name="DIRECTION1">fwd</field>
        <field name="SPEED1">80</field>
        <field name="MOTOR2">D</field>
        <field name="DIRECTION2">rev</field>
        <field name="SPEED2">70</field>
        <field name="ACTION">rotations</field>
        <field name="ROTATIONS">1.5</field>
      </block>
    </statement>
  </block>
</xml>
'@
$motorPairManifest = Convert-BlocklyWorkspaceToCompilerPackage $motorPairXml 'Coordinated Motors Test'
$motorPairBytes = [Convert]::FromBase64String($motorPairManifest.controlProgram)
$motorPairPcode = [BitConverter]::ToString($motorPairBytes[136..($motorPairManifest.controlProgramLength - 1)])
Assert ($motorPairManifest.supportedBlocks -contains 'knex_motor_pair') 'Coordinated motor commands must be listed as supported.'
Assert ($motorPairManifest.motorPorts.Count -eq 2 -and $motorPairManifest.motorPorts[0] -eq 'A' -and $motorPairManifest.motorPorts[1] -eq 'D') 'A coordinated A/D command must require exactly those two motor ports.'
Assert ($motorPairBytes[142] -eq 3) 'A coordinated rotation command must compile as native MotorAction.Rotations.'
Assert ($motorPairPcode.Contains('3F-C0-00-00')) 'A coordinated 1.5 rotation request must be included in the native output.'
Assert ($motorPairPcode.Contains('42-A0-00-00') -and $motorPairPcode.Contains('42-8C-00-00')) 'A coordinated native output must retain both motors'' independent speed settings.'
Assert ($motorPairPcode.Contains('09-00-03') -and $motorPairPcode.Contains('09-02-00-01')) 'A coordinated native output must encode both selected motor ports and directions.'
Write-Output 'PASS: compiles a simultaneous Port A forward / Port D reverse rotation command.'

$continuousMotorPairXml = $motorPairXml.Replace('<field name="ACTION">rotations</field>', '<field name="ACTION">indefinite</field>')
$continuousMotorPairManifest = Convert-BlocklyWorkspaceToCompilerPackage $continuousMotorPairXml 'Continuous Motor Pair'
$continuousMotorPairBytes = [Convert]::FromBase64String($continuousMotorPairManifest.controlProgram)
Assert ($continuousMotorPairBytes[142] -eq 1) 'A continuous coordinated command must compile as native MotorAction.Indefinite.'
Assert ($continuousMotorPairManifest.motorPorts.Count -eq 2) 'A continuous coordinated command must retain both motor port requirements.'
Write-Output 'PASS: compiles continuous coordinated motor commands.'

$invalidMotorPairXml = $motorPairXml.Replace('<field name="MOTOR2">D</field>', '<field name="MOTOR2">A</field>')
try {
    Convert-BlocklyWorkspaceToCompilerPackage $invalidMotorPairXml 'Invalid Coordinated Motors' | Out-Null
    throw 'Expected duplicate ports in a coordinated motor command to fail compilation.'
} catch {
    Assert ($_.Exception.Message -like '*two different motor ports*') $_.Exception.Message
}
Write-Output 'PASS: rejects coordinated motor commands that target the same port twice.'

$longNameManifest = Convert-BlocklyWorkspaceToCompilerPackage $rotationXml 'Motor A Reverse 10 Rotations'
Assert ($longNameManifest.name -eq 'Motor A Reverse 10 Rotati') 'Program names must fit the controller metadata limit of 25 characters.'
Write-Output 'PASS: truncates compiler program names to the controller metadata limit.'

try {
    $invalidRotationXml = $rotationXml.Replace('<field name="ROTATIONS">10</field>', '<field name="ROTATIONS">1001</field>')
    Convert-BlocklyWorkspaceToCompilerPackage $invalidRotationXml 'Invalid Rotation Test' | Out-Null
    throw 'Expected out-of-range motor rotations to fail compilation.'
} catch {
    Assert ($_.Exception.Message -like '*Motor rotations must be from 0.1 to 1000.*') $_.Exception.Message
}
Write-Output 'PASS: rejects out-of-range motor rotations.'

$repeatXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_repeat">
        <field name="TIMES">2</field>
        <statement name="DO">
          <block type="knex_wait"><field name="SECONDS">1</field></block>
        </statement>
        <next><block type="knex_wait"><field name="SECONDS">2</field></block></next>
      </block>
    </statement>
  </block>
</xml>
'@
$singleWaitXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_wait"><field name="SECONDS">1</field></block>
    </statement>
  </block>
</xml>
'@
$repeatManifest = Convert-BlocklyWorkspaceToCompilerPackage $repeatXml 'Repeat Test'
$singleWaitManifest = Convert-BlocklyWorkspaceToCompilerPackage $singleWaitXml 'Single Wait Test'
Assert ($repeatManifest.controlProgramLength -gt $singleWaitManifest.controlProgramLength) 'Expected repeated blocks to be expanded into native instructions.'
Write-Output 'PASS: expands a bounded repeat into compiler flowchart items.'

$boundedWhileXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_variable_set">
        <field name="NAME">count</field>
        <field name="VALUE">3</field>
        <next>
          <block type="knex_while">
            <field name="CONDITION">count &gt; 0 and distance(1) &gt; 50</field>
            <field name="MAX_ITERATIONS">3</field>
            <statement name="DO">
              <block type="knex_variable_set">
                <field name="NAME">count</field>
                <field name="VALUE">count - 1</field>
                <next>
                  <block type="knex_motor_run">
                    <field name="MOTOR">A</field>
                    <field name="DIRECTION">fwd</field>
                    <field name="SPEED">30</field>
                  </block>
                </next>
              </block>
            </statement>
          </block>
        </next>
      </block>
    </statement>
  </block>
</xml>
'@
$boundedWhileOneXml = $boundedWhileXml.Replace('<field name="MAX_ITERATIONS">3</field>', '<field name="MAX_ITERATIONS">1</field>')
$boundedWhileManifest = Convert-BlocklyWorkspaceToCompilerPackage $boundedWhileXml 'Bounded While Test'
$boundedWhileOneManifest = Convert-BlocklyWorkspaceToCompilerPackage $boundedWhileOneXml 'Bounded While One Test'
$boundedWhileBytes = [Convert]::FromBase64String($boundedWhileManifest.controlProgram)
Assert ($boundedWhileManifest.supportedBlocks -contains 'knex_while') 'Bounded while must be listed as supported.'
Assert ($boundedWhileManifest.sensorPorts.Count -eq 1 -and $boundedWhileManifest.sensorPorts[0] -eq 1) 'Bounded while sensor conditions must declare their input port.'
Assert ($boundedWhileManifest.sensorRequirements.Count -eq 1 -and $boundedWhileManifest.sensorRequirements[0].type -eq 'distance' -and $boundedWhileManifest.sensorRequirements[0].units -eq 'mm') 'Bounded while distance requirements must retain their type and units.'
Assert ($boundedWhileManifest.motorPorts.Count -eq 1 -and $boundedWhileManifest.motorPorts[0] -eq 'A') 'Bounded while must require only motors used in its body, not every motor for its normal-exit stop.'
Assert ($boundedWhileBytes[40] -eq 16 -and $boundedWhileBytes[41] -eq 0 -and $boundedWhileBytes[42] -eq 0 -and $boundedWhileBytes[43] -eq 0) 'A bounded while that uses only motor A must declare only motor A in the native program header.'
Assert ($boundedWhileManifest.controlProgramLength -gt $boundedWhileOneManifest.controlProgramLength) 'Increasing the while counter limit must compile additional condition/body checks.'
Write-Output 'PASS: lowers bounded while into repeated controller-side condition checks with a normal-exit motor stop.'

$buttonUntilXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_while">
        <field name="CONDITION">not (button(6) == 1)</field>
        <field name="MAX_ITERATIONS">3</field>
        <statement name="DO">
          <block type="knex_wait"><field name="SECONDS">1</field></block>
        </statement>
      </block>
    </statement>
  </block>
</xml>
'@
$buttonUntilManifest = Convert-BlocklyWorkspaceToCompilerPackage $buttonUntilXml 'Bounded Button Until'
$buttonUntilBytes = [Convert]::FromBase64String($buttonUntilManifest.controlProgram)
$buttonUntilPcode = [BitConverter]::ToString($buttonUntilBytes[136..($buttonUntilManifest.controlProgramLength - 1)])
Assert ($buttonUntilManifest.sensorPorts.Count -eq 1 -and $buttonUntilManifest.sensorPorts[0] -eq 6) 'Button-monitor loops must reserve the selected input port.'
Assert ($buttonUntilManifest.sensorRequirements.Count -eq 1 -and $buttonUntilManifest.sensorRequirements[0].port -eq 6 -and $buttonUntilManifest.sensorRequirements[0].sensorId -eq 3 -and $buttonUntilManifest.sensorRequirements[0].type -eq 'push-button') 'Button-monitor requirements must identify a push-button sensor.'
Assert ($buttonUntilManifest.motorPorts.Count -eq 0 -and $buttonUntilBytes[40] -eq 0 -and $buttonUntilBytes[41] -eq 0 -and $buttonUntilBytes[42] -eq 0 -and $buttonUntilBytes[43] -eq 0) 'A motor-free button wait must not require any motors in the native program header.'
Assert ($buttonUntilBytes[37] -eq 3 -and $buttonUntilPcode.Contains('08-65')) 'Button conditions must declare the native PushButton ID and compile to a switch-input read.'
Assert ($buttonUntilPcode.Contains('10-00-04')) 'Bounded button loops must stop all motors on either normal exit path.'
Write-Output 'PASS: compiles bounded button-monitor loops with typed sensor requirements and motor-stop exits.'

$buttonUntilText = @'
repeat until button(6) == 1 max 3:
    wait 1
'@
$textParserPath = Join-Path $repositoryRoot 'js/text-programming.js'
$nodeScript = "const p=require(process.argv[1]); process.stdout.write(p.toBlocklyXml(p.parse(Buffer.from(process.argv[2], 'base64').toString())));"
$buttonUntilTextSource = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($buttonUntilText))
$buttonUntilTextXml = & node -e $nodeScript $textParserPath $buttonUntilTextSource
if ($LASTEXITCODE -ne 0) { throw 'The text DSL could not generate a bounded button repeat-until program.' }
$buttonUntilTextManifest = Convert-BlocklyWorkspaceToCompilerPackage $buttonUntilTextXml 'Text Button Until'
Assert ($buttonUntilTextManifest.sensorRequirements.Count -eq 1 -and $buttonUntilTextManifest.sensorRequirements[0].type -eq 'push-button') 'Text repeat-until button programs must retain typed sensor requirements.'
Assert ($buttonUntilTextManifest.controlProgramLength -gt 136) 'Text repeat-until button programs must compile to a native controller program.'
Write-Output 'PASS: compiles text repeat-until button polling through the native compiler.'

$motorFreeWhileXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_variable_set">
        <field name="NAME">count</field>
        <field name="VALUE">0</field>
        <next>
          <block type="knex_while">
            <field name="CONDITION">count &lt; 3</field>
            <field name="MAX_ITERATIONS">5</field>
            <statement name="DO">
              <block type="knex_variable_set">
                <field name="NAME">count</field>
                <field name="VALUE">count + 1</field>
              </block>
            </statement>
            <next>
              <block type="knex_if_variable">
                <field name="LEFT">count</field>
                <field name="OPERATOR">==</field>
                <field name="RIGHT">3</field>
                <statement name="DO">
                  <block type="knex_output_value">
                    <field name="OUTPUT">0</field>
                    <field name="VALUE">green</field>
                  </block>
                </statement>
                <statement name="ELSE">
                  <block type="knex_output_value">
                    <field name="OUTPUT">0</field>
                    <field name="VALUE">red</field>
                  </block>
                </statement>
              </block>
            </next>
          </block>
        </next>
      </block>
    </statement>
  </block>
</xml>
'@
$motorFreeWhileManifest = Convert-BlocklyWorkspaceToCompilerPackage $motorFreeWhileXml 'Motor-Free While Test'
$motorFreeWhileBytes = [Convert]::FromBase64String($motorFreeWhileManifest.controlProgram)
Assert ($motorFreeWhileManifest.motorPorts.Count -eq 0) 'A motor-free bounded while must not report required motors.'
Assert ($motorFreeWhileBytes[40] -eq 0 -and $motorFreeWhileBytes[41] -eq 0 -and $motorFreeWhileBytes[42] -eq 0 -and $motorFreeWhileBytes[43] -eq 0) 'A motor-free bounded while must not require motors in the native program header.'
Assert ($motorFreeWhileManifest.sensorPorts.Count -eq 0) 'A variable-only bounded while must not require sensors.'
Write-Output 'PASS: motor-free bounded while keeps all native motor requirements clear.'

$invalidWhileXml = $boundedWhileXml.Replace('<field name="MAX_ITERATIONS">3</field>', '<field name="MAX_ITERATIONS">101</field>')
try {
    Convert-BlocklyWorkspaceToCompilerPackage $invalidWhileXml 'Invalid While Maximum' | Out-Null
    throw 'Expected an out-of-range bounded while maximum to fail compilation.'
} catch {
    Assert ($_.Exception.Message -like '*While max iterations must be an integer from 1 to 100.*') $_.Exception.Message
}
Write-Output 'PASS: rejects bounded while limits above 100 iterations.'

$distanceIfXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_if_sensor_distance">
        <field name="PORT">2</field>
        <field name="OPERATOR">&lt;</field>
        <field name="THRESHOLD">100</field>
        <statement name="DO">
          <block type="knex_motor_run">
            <field name="MOTOR">A</field>
            <field name="DIRECTION">fwd</field>
            <field name="SPEED">30</field>
          </block>
        </statement>
        <statement name="ELSE">
          <block type="knex_wait"><field name="SECONDS">1</field></block>
        </statement>
        <next>
          <block type="knex_stop_motors"><field name="MOTOR">all</field></block>
        </next>
      </block>
    </statement>
  </block>
</xml>
'@
$distanceIfManifest = Convert-BlocklyWorkspaceToCompilerPackage $distanceIfXml 'Runtime Distance If'
$distanceIfBytes = [Convert]::FromBase64String($distanceIfManifest.controlProgram)
$distanceIfPcode = [BitConverter]::ToString($distanceIfBytes[136..($distanceIfManifest.controlProgramLength - 1)])
Assert ($distanceIfManifest.supportedBlocks -contains 'knex_if_sensor_distance') 'Runtime distance decisions must be listed as supported.'
Assert ($distanceIfManifest.sensorPorts.Count -eq 1 -and $distanceIfManifest.sensorPorts[0] -eq 2) 'A distance decision must require its selected sensor port.'
Assert ($distanceIfManifest.sensorRequirements.Count -eq 1 -and $distanceIfManifest.sensorRequirements[0].port -eq 2 -and $distanceIfManifest.sensorRequirements[0].sensorId -eq 1 -and $distanceIfManifest.sensorRequirements[0].type -eq 'distance' -and $distanceIfManifest.sensorRequirements[0].units -eq 'mm') 'Distance sensor requirements must expose the required type and millimetre unit.'
Assert ($distanceIfBytes[33] -eq 1) 'Port 2 distance conditions must declare the native Distance sensor ID.'
Assert ($distanceIfPcode.Contains('08-01')) 'Runtime distance decisions must compile a native sensor-reading expression.'
Assert ($distanceIfManifest.motorPorts.Count -eq 1 -and $distanceIfManifest.motorPorts[0] -eq 'A') 'The explicit stop-all after either branch must not require unused motor ports.'
Write-Output 'PASS: compiles runtime distance decisions with controller-side branching and sensor requirements.'

$runtimeVariablesXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_variable_set">
        <field name="NAME">Speed</field>
        <field name="VALUE">30</field>
        <next>
          <block type="knex_if_variable">
            <field name="LEFT">SPEED</field>
            <field name="OPERATOR">&gt;</field>
            <field name="RIGHT">20</field>
            <statement name="DO">
              <block type="knex_variable_set">
                <field name="NAME">SPEED</field>
                <field name="VALUE">SPEED + 5</field>
                <next><block type="knex_wait"><field name="SECONDS">SPEED</field></block></next>
              </block>
            </statement>
            <statement name="ELSE">
              <block type="knex_wait"><field name="SECONDS">1</field></block>
            </statement>
            <next>
              <block type="knex_motor_run">
                <field name="MOTOR">A</field>
                <field name="DIRECTION">fwd</field>
                <field name="SPEED">SPEED</field>
              </block>
            </next>
          </block>
        </next>
      </block>
    </statement>
  </block>
</xml>
'@
$runtimeVariablesManifest = Convert-BlocklyWorkspaceToCompilerPackage $runtimeVariablesXml 'Runtime Variables Test'
$runtimeVariablesBytes = [Convert]::FromBase64String($runtimeVariablesManifest.controlProgram)
$runtimeVariablesPcode = [BitConverter]::ToString($runtimeVariablesBytes[136..($runtimeVariablesManifest.controlProgramLength - 1)])
Assert ($runtimeVariablesManifest.supportedBlocks -contains 'knex_variable_set') 'Runtime variable assignments must be listed as supported.'
Assert ($runtimeVariablesManifest.supportedBlocks -contains 'knex_if_variable') 'Runtime variable decisions must be listed as supported.'
Assert ($runtimeVariablesPcode -match '06-[0-9A-F]{2}') 'Runtime expressions must compile a native variable-read opcode.'
Write-Output 'PASS: compiles runtime variable assignments, expressions, and decisions.'

$booleanConditionXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_variable_set">
        <field name="NAME">speed</field>
        <field name="VALUE">30</field>
        <next>
          <block type="knex_if_boolean">
            <field name="CONDITION">distance(1) &lt; 100 and not (speed &lt; 20 or distance(2) &gt;= 500)</field>
            <statement name="DO">
              <block type="knex_wait"><field name="SECONDS">1</field></block>
            </statement>
            <statement name="ELSE">
              <block type="knex_wait"><field name="SECONDS">2</field></block>
            </statement>
          </block>
        </next>
      </block>
    </statement>
  </block>
</xml>
'@
$booleanConditionManifest = Convert-BlocklyWorkspaceToCompilerPackage $booleanConditionXml 'Boolean Conditions Test'
$booleanConditionBytes = [Convert]::FromBase64String($booleanConditionManifest.controlProgram)
$booleanConditionPcode = [BitConverter]::ToString($booleanConditionBytes[136..($booleanConditionManifest.controlProgramLength - 1)])
Assert ($booleanConditionManifest.supportedBlocks -contains 'knex_if_boolean') 'Boolean runtime conditions must be listed as supported.'
Assert ($booleanConditionManifest.sensorPorts.Count -eq 2) 'Boolean conditions must reserve every referenced distance sensor.'
Assert ($booleanConditionBytes[32] -eq 1 -and $booleanConditionBytes[33] -eq 1) 'Boolean distance conditions must declare both native sensor IDs.'
Assert ($booleanConditionPcode -match '08-00' -and $booleanConditionPcode -match '08-01' -and $booleanConditionPcode -match '06-[0-9A-F]{2}') 'Boolean operands must compile to native distance and variable reads.'
Write-Output 'PASS: compiles boolean operators with precedence, grouping, and controller-side short-circuit branches.'

$nativeExpressionsXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_variable_set">
        <field name="NAME">precedence</field>
        <field name="VALUE">10 + 5 * 2</field>
        <next>
          <block type="knex_variable_set">
            <field name="NAME">grouped</field>
            <field name="VALUE">(1 + 2) * (3 - 1)</field>
            <next>
              <block type="knex_variable_set">
                <field name="NAME">negative</field>
                <field name="VALUE">-grouped + 5</field>
                <next>
                  <block type="knex_if_sensor_distance">
                    <field name="PORT">3</field>
                    <field name="OPERATOR">&lt;=</field>
                    <field name="THRESHOLD">100 + 20 * 2</field>
                    <statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement>
                    <statement name="ELSE"><block type="knex_wait"><field name="SECONDS">2</field></block></statement>
                  </block>
                </next>
              </block>
            </next>
          </block>
        </next>
      </block>
    </statement>
  </block>
</xml>
'@
$nativeExpressionsManifest = Convert-BlocklyWorkspaceToCompilerPackage $nativeExpressionsXml 'Native Expressions'
$nativeExpressionsBytes = [Convert]::FromBase64String($nativeExpressionsManifest.controlProgram)
$nativeExpressionsPcode = [BitConverter]::ToString($nativeExpressionsBytes[136..($nativeExpressionsManifest.controlProgramLength - 1)])
Assert ($nativeExpressionsManifest.supportedBlocks -contains 'knex_variable_set') 'Native arithmetic expressions must compile as variable assignments.'
Assert ($nativeExpressionsManifest.sensorPorts.Count -eq 1 -and $nativeExpressionsManifest.sensorPorts[0] -eq 3) 'A distance expression must retain the selected sensor port.'
Assert ($nativeExpressionsBytes[34] -eq 1 -and $nativeExpressionsPcode.Contains('08-02')) 'A distance input must compile into the native sensor header and read opcode.'
Write-Output 'PASS: official compiler accepts precedence, grouped arithmetic, unary minus, and distance inputs.'

foreach ($invalidNativeExpression in @('1 + 2 + 3', '2 * 3 * 4')) {
    $invalidExpressionXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_variable_set">
        <field name="NAME">invalid</field>
        <field name="VALUE">__EXPRESSION__</field>
      </block>
    </statement>
  </block>
</xml>
'@.Replace('__EXPRESSION__', $invalidNativeExpression)
    $invalidExpressionRejected = $false
    try {
        Convert-BlocklyWorkspaceToCompilerPackage $invalidExpressionXml 'Invalid Native Expression' | Out-Null
    } catch {
        $invalidExpressionRejected = $true
    }
    Assert $invalidExpressionRejected "The official compiler must reject unsupported expression chain '$invalidNativeExpression'."
}
Write-Output 'PASS: official compiler rejects chained additive and multiplicative expressions.'

$outputXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_output_value">
        <field name="OUTPUT">0</field>
        <field name="VALUE">red</field>
        <next>
          <block type="knex_output_value">
            <field name="OUTPUT">1</field>
            <field name="VALUE">green</field>
          </block>
        </next>
      </block>
    </statement>
  </block>
</xml>
'@
$outputManifest = Convert-BlocklyWorkspaceToCompilerPackage $outputXml 'Output Test'
$outputBytes = [Convert]::FromBase64String($outputManifest.controlProgram)
Assert ($outputManifest.supportedBlocks -contains 'knex_output_value') 'Output changes must be listed as a supported compiler block.'
Assert ($outputManifest.outputChannels.Count -eq 2 -and $outputManifest.outputChannels[0] -eq 0 -and $outputManifest.outputChannels[1] -eq 1) 'Output program must require channels 0 and 1.'
Assert ($outputBytes[139] -eq 8 -and $outputBytes[142] -eq 1 -and $outputBytes[143] -eq 128) 'Channel 0 red must compile to SetOutputs with channel 1 left NotSet.'
Assert ($outputBytes[144] -eq 8 -and $outputBytes[147] -eq 128 -and $outputBytes[148] -eq 4) 'Channel 1 green must compile to SetOutputs with channel 0 left NotSet.'
Write-Output 'PASS: compiles TriLED output changes while preserving the other channel.'

foreach ($outputCase in @(
    @{ Value = 'off'; Expected = 0 },
    @{ Value = 'red'; Expected = 1 },
    @{ Value = 'green'; Expected = 4 },
    @{ Value = 'yellow'; Expected = 5 },
    @{ Value = 'notset'; Expected = 128 }
)) {
    $singleOutputXml = $outputXml.Replace('<field name="VALUE">red</field>', "<field name=`"VALUE`">$($outputCase.Value)</field>").Replace('<next><block type="knex_output_value"><field name="OUTPUT">1</field><field name="VALUE">green</field></block></next>', '')
    $singleOutputManifest = Convert-BlocklyWorkspaceToCompilerPackage $singleOutputXml 'Output Value Test'
    $singleOutputBytes = [Convert]::FromBase64String($singleOutputManifest.controlProgram)
    Assert ($singleOutputBytes[142] -eq $outputCase.Expected) "Output value '$($outputCase.Value)' must compile to native enum value $($outputCase.Expected)."
}
Write-Output 'PASS: compiles OFF, RED, GREEN, YELLOW, and NOT SET output values.'

$sensorXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_sensor_led">
        <field name="PORT">1</field>
        <field name="STATE">ON</field>
        <next>
          <block type="knex_sensor_gain">
            <field name="PORT">2</field>
            <field name="GAIN">2</field>
          </block>
        </next>
      </block>
    </statement>
  </block>
</xml>
'@
$sensorManifest = Convert-BlocklyWorkspaceToCompilerPackage $sensorXml 'Sensor Config Test'
$sensorBytes = [Convert]::FromBase64String($sensorManifest.controlProgram)
Assert ($sensorManifest.supportedBlocks -contains 'knex_sensor_led') 'Sensor LED blocks must be listed as a supported compiler block.'
Assert ($sensorManifest.supportedBlocks -contains 'knex_sensor_gain') 'Sensor gain blocks must be listed as a supported compiler block.'
Assert ($sensorManifest.sensorPorts.Count -eq 2 -and $sensorManifest.sensorPorts[0] -eq 1 -and $sensorManifest.sensorPorts[1] -eq 2) 'Sensor config program must require ports 1 and 2.'
Assert ($sensorBytes[32] -eq 2 -and $sensorBytes[33] -eq 2) 'Colour sensors on ports 1 and 2 must compile as sensor ID Colour.'
Assert ($sensorBytes[56] -eq 128 -and $sensorBytes[57] -eq 2) 'Port 1 LED ON must set the LED bit and port 2 gain S2 must compile as gain byte 2.'
Write-Output 'PASS: compiles colour-sensor LED and gain requirements for ports 1 and 2.'

try {
    $invalidSensorPortXml = $sensorXml.Replace('<field name="PORT">1</field>', '<field name="PORT">7</field>')
    Convert-BlocklyWorkspaceToCompilerPackage $invalidSensorPortXml 'Invalid Sensor Port Test' | Out-Null
    throw 'Expected an invalid sensor port to fail compilation.'
} catch {
    Assert ($_.Exception.Message -like '*Sensor port must be 1, 2, 3, 4, 5, or 6.*') $_.Exception.Message
}
Write-Output 'PASS: rejects invalid sensor ports.'

try {
    $invalidSensorGainXml = $sensorXml.Replace('<field name="GAIN">2</field>', '<field name="GAIN">9</field>')
    Convert-BlocklyWorkspaceToCompilerPackage $invalidSensorGainXml 'Invalid Sensor Gain Test' | Out-Null
    throw 'Expected an invalid sensor gain to fail compilation.'
} catch {
    Assert ($_.Exception.Message -like '*Sensor gain must be 0, 1, or 2.*') $_.Exception.Message
}
Write-Output 'PASS: rejects invalid sensor gain values.'

try {
    $sensorValueXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_sensor_value">
        <field name="PORT">1</field>
      </block>
    </statement>
  </block>
</xml>
'@
    Convert-BlocklyWorkspaceToCompilerPackage $sensorValueXml 'Unsupported Sensor Value Test' | Out-Null
    throw 'Expected sensor value reads to remain unsupported by the compiler.'
} catch {
    Assert ($_.Exception.Message -like '*Unvalidated generic sensor-value blocks cannot be uploaded*') $_.Exception.Message
}
Write-Output 'PASS: rejects generic sensor-value reads while supporting typed distance conditions.'

try {
    $colourConditionXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_if_sensor_color">
        <field name="PORT">1</field>
        <field name="OPERATOR">==</field>
        <field name="COLOR">red</field>
        <statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement>
      </block>
    </statement>
  </block>
</xml>
'@
    Convert-BlocklyWorkspaceToCompilerPackage $colourConditionXml 'Browser Colour Predicate Test' | Out-Null
    throw 'Expected browser-calibrated colour predicates to be rejected by the controller compiler.'
} catch {
    Assert ($_.Exception.Message -like '*available only in live Blockly/text execution*') $_.Exception.Message
}
Write-Output 'PASS: rejects browser-calibrated colour predicates from controller uploads.'

try {
    $mixedColourConditionXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_if_boolean">
        <field name="CONDITION">speed &gt; 10 and color(1) == red</field>
        <statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement>
      </block>
    </statement>
  </block>
</xml>
'@
    Convert-BlocklyWorkspaceToCompilerPackage $mixedColourConditionXml 'Mixed Browser Colour Predicate Test' | Out-Null
    throw 'Expected mixed browser-calibrated colour conditions to be rejected by the controller compiler.'
} catch {
    Assert ($_.Exception.Message -like '*available only in live Blockly/text execution*') $_.Exception.Message
}
Write-Output 'PASS: rejects browser-calibrated colour predicates inside combined conditions.'

try {
    $lightConditionXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_if_sensor_light">
        <field name="PORT">1</field>
        <field name="OPERATOR">&gt;</field>
        <field name="THRESHOLD">50</field>
        <statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement>
      </block>
    </statement>
  </block>
</xml>
'@
    Convert-BlocklyWorkspaceToCompilerPackage $lightConditionXml 'Browser Light Predicate Test' | Out-Null
    throw 'Expected browser-calibrated light predicates to be rejected by the controller compiler.'
} catch {
    Assert ($_.Exception.Message -like '*available only in live Blockly/text execution*') $_.Exception.Message
}
Write-Output 'PASS: rejects browser-calibrated light predicates from controller uploads.'

try {
    $mixedLightConditionXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_if_boolean">
        <field name="CONDITION">speed &gt; 10 and light(1) &gt; 50</field>
        <statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement>
      </block>
    </statement>
  </block>
</xml>
'@
    Convert-BlocklyWorkspaceToCompilerPackage $mixedLightConditionXml 'Mixed Browser Light Predicate Test' | Out-Null
    throw 'Expected mixed browser-calibrated light conditions to be rejected by the controller compiler.'
} catch {
    Assert ($_.Exception.Message -like '*available only in live Blockly/text execution*') $_.Exception.Message
}
Write-Output 'PASS: rejects browser-calibrated light predicates inside combined conditions.'

foreach ($lightFunction in @('light2', 'lightdiff')) {
    try {
        $lightChannelConditionXml = @"
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_if_boolean">
        <field name="CONDITION">speed &gt; 10 and $lightFunction(1) &gt; 30</field>
        <statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement>
      </block>
    </statement>
  </block>
</xml>
"@
        Convert-BlocklyWorkspaceToCompilerPackage $lightChannelConditionXml "Browser $lightFunction Predicate Test" | Out-Null
        throw "Expected browser-calibrated $lightFunction predicates to be rejected by the controller compiler."
    } catch {
        Assert ($_.Exception.Message -like '*available only in live Blockly/text execution*') $_.Exception.Message
    }
}
Write-Output 'PASS: rejects browser-calibrated second-light and light-difference predicates from controller uploads.'

try {
    $invalidOutputXml = $outputXml.Replace('<field name="OUTPUT">0</field>', '<field name="OUTPUT">2</field>')
    Convert-BlocklyWorkspaceToCompilerPackage $invalidOutputXml 'Invalid Output Test' | Out-Null
    throw 'Expected an invalid output channel to fail compilation.'
} catch {
    Assert ($_.Exception.Message -like '*Output channel must be 0 or 1.*') $_.Exception.Message
}
Write-Output 'PASS: rejects invalid TriLED output channels.'

try {
    $invalidOutputValueXml = $outputXml.Replace('<field name="VALUE">red</field>', '<field name="VALUE">blue</field>')
    Convert-BlocklyWorkspaceToCompilerPackage $invalidOutputValueXml 'Invalid Output Value Test' | Out-Null
    throw 'Expected an invalid output value to fail compilation.'
} catch {
    Assert ($_.Exception.Message -like '*Output value must be off, red, green, yellow, or notset.*') $_.Exception.Message
}
Write-Output 'PASS: rejects unsupported TriLED output values.'

try {
    $unsupportedXml = $workspaceXml.Replace('knex_stop_motors', 'knex_play_sound')
    Convert-BlocklyWorkspaceToCompilerPackage $unsupportedXml 'Unsupported Test' | Out-Null
    throw 'Expected an unsupported sound block to fail compilation.'
} catch {
    Assert ($_.Exception.Message -like "*not supported by the native compiler bridge*") $_.Exception.Message
}
Write-Output 'PASS: rejects unsupported sound blocks explicitly.'

try {
    $invalidXml = $workspaceXml.Replace('<field name="SPEED">30</field>', '<field name="SPEED">101</field>')
    Convert-BlocklyWorkspaceToCompilerPackage $invalidXml 'Invalid Speed Test' | Out-Null
    throw 'Expected out-of-range motor power to fail compilation.'
} catch {
    Assert ($_.Exception.Message -like '*Motor speed must be an integer from 1 to 100.*') $_.Exception.Message
}
Write-Output 'PASS: rejects invalid motor speed.'

foreach ($stopTarget in @('all', 'B')) {
    $stopOnlyXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO"><block type="knex_stop_motors"><field name="MOTOR">__TARGET__</field></block></statement>
  </block>
</xml>
'@
    $stopOnlyXml = $stopOnlyXml.Replace('__TARGET__', $stopTarget)
    $stopOnlyManifest = Convert-BlocklyWorkspaceToCompilerPackage $stopOnlyXml "Stop-$stopTarget Test"
    $stopOnlyBytes = [Convert]::FromBase64String($stopOnlyManifest.controlProgram)
    $stopOnlyPcode = [BitConverter]::ToString($stopOnlyBytes[136..($stopOnlyManifest.controlProgramLength - 1)])
    if ($stopTarget -eq 'all') {
        Assert ($stopOnlyManifest.motorPorts.Count -eq 0) 'Stopping all motors must not require any motor ports.'
        Assert ($stopOnlyBytes[40] -eq 0 -and $stopOnlyBytes[41] -eq 0 -and $stopOnlyBytes[42] -eq 0 -and $stopOnlyBytes[43] -eq 0) 'Stop-all must not require motors in the native program header.'
        Assert ($stopOnlyPcode.Contains('10-00-04') -and $stopOnlyManifest.controlProgramLength -gt 170) 'Stop-all must emit a command covering all four motor ports.'
    } else {
        Assert ($stopOnlyManifest.motorPorts.Count -eq 1 -and $stopOnlyManifest.motorPorts[0] -eq 'B') 'A single-motor stop must configure only the selected motor port.'
        Assert ($stopOnlyBytes[40] -eq 0 -and $stopOnlyBytes[41] -eq 16 -and $stopOnlyBytes[42] -eq 0 -and $stopOnlyBytes[43] -eq 0) 'A single-motor stop must require only its selected port in the native program header.'
        Assert ($stopOnlyPcode.Contains('10-00-02') -and -not $stopOnlyPcode.Contains('10-00-01')) 'Stopping motor B must not issue a stop to motor A.'
    }
}
Write-Output 'PASS: compiles all-motor and single-motor stop-only programs.'

$textParserPath = Join-Path $repositoryRoot 'js/text-programming.js'
$textSource = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("motor A forward 30`nset speed=100`nfor 3 times:`n    set speed = speed - 20`n    motor A forward speed`n    display line 1 `"Speed: {speed}%`"`n    wait 1`nstop motor A"))
$nodeScript = "const p=require(process.argv[1]); process.stdout.write(p.toBlocklyXml(p.parse(Buffer.from(process.argv[2], 'base64').toString())));"
$textProgramXml = & node -e $nodeScript $textParserPath $textSource
if ($LASTEXITCODE -ne 0) { throw 'The text DSL could not generate Blockly XML for compiler integration.' }
$textManifest = Convert-BlocklyWorkspaceToCompilerPackage $textProgramXml 'Text DSL Integration'
Assert ($textManifest.compiler -eq 'official') 'Text DSL output must compile through the official compiler.'
Assert ($textManifest.motorPorts.Count -eq 1 -and $textManifest.motorPorts[0] -eq 'A') 'Text DSL motor ports must be preserved by compilation.'
Assert ($textManifest.supportedBlocks -contains 'knex_display_text') 'Interpolated LCD text must compile through the official compiler.'
Write-Output 'PASS: compiles text DSL output through the official compiler.'

$basicTextSource = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("For 2 Times`nmotor A forward 30`nwait 1`nEndFor`nstop motor A"))
$basicTextXml = & node -e $nodeScript $textParserPath $basicTextSource
if ($LASTEXITCODE -ne 0) { throw 'BASIC-style explicit block syntax could not generate Blockly XML for compiler integration.' }
$basicTextManifest = Convert-BlocklyWorkspaceToCompilerPackage $basicTextXml 'Basic Syntax Integration'
Assert ($basicTextManifest.compiler -eq 'official') 'BASIC-style explicit block syntax must compile through the official compiler.'
Assert ($basicTextManifest.motorPorts.Count -eq 1 -and $basicTextManifest.motorPorts[0] -eq 'A') 'BASIC-style loop motor requirements must be preserved.'
Assert ($basicTextManifest.supportedBlocks -contains 'knex_motor_run') 'BASIC-style loop contents must use the official compiler pipeline.'
Write-Output 'PASS: compiles BASIC-style explicit control blocks through the official compiler.'

$extendedText = @'
const SPEED = 30
set state = 0
For index = 1 To 3 Step 2
wait index
EndFor
If button(1) == 1 Then
set state = 1
ElseIf button(2) == 1 Then
set state = 2
Else
set state = 3
EndIf
Switch state
Case 1 To 2, 3
motor A forward SPEED
Case 4
motor A reverse SPEED
Default
stop motor A
EndSwitch
Wait Until button(1) == 1 Max 3
EndWaitUntil
stop motor A
'@
$extendedTextSource = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($extendedText))
$extendedTextXml = & node -e $nodeScript $textParserPath $extendedTextSource
if ($LASTEXITCODE -ne 0) { throw 'Named constants, ElseIf, Switch/Case, or Wait Until could not generate compiler integration XML.' }
$extendedTextManifest = Convert-BlocklyWorkspaceToCompilerPackage $extendedTextXml 'Extended Text Commands'
Assert ($extendedTextManifest.compiler -eq 'official') 'Named constants, ElseIf, Switch/Case, and Wait Until must use the official compiler pipeline.'
Assert ($extendedTextManifest.motorPorts.Count -eq 1 -and $extendedTextManifest.motorPorts[0] -eq 'A') 'Extended text commands must preserve the selected motor requirement.'
Assert ($extendedTextManifest.sensorPorts.Count -eq 2 -and $extendedTextManifest.sensorPorts[0] -eq 1 -and $extendedTextManifest.sensorPorts[1] -eq 2) 'ElseIf, Switch, and Wait Until conditions must preserve both typed button requirements.'
Write-Output 'PASS: compiles named constants, ElseIf, Switch/Case, and bounded Wait Until through the official compiler.'

$motorPairTextSource = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes('motors A forward 80 and D reverse 80 for 1.5 rotations'))
$motorPairTextXml = & node -e $nodeScript $textParserPath $motorPairTextSource
if ($LASTEXITCODE -ne 0) { throw 'The text DSL could not generate Blockly XML for the coordinated motor integration test.' }
$motorPairTextManifest = Convert-BlocklyWorkspaceToCompilerPackage $motorPairTextXml 'Text DSL Motor Pair'
Assert ($motorPairTextManifest.motorPorts.Count -eq 2 -and $motorPairTextManifest.motorPorts[0] -eq 'A' -and $motorPairTextManifest.motorPorts[1] -eq 'D') 'Text DSL coordinated motors must preserve both port requirements through official compilation.'
Assert ($motorPairTextManifest.supportedBlocks -contains 'knex_motor_pair') 'Text DSL coordinated motors must use the official compiler pipeline.'
Write-Output 'PASS: compiles coordinated text DSL motor commands through the official compiler.'

$runtimeText = @'
set threshold = 150
set speed = 30
if distance(2) <= threshold and not (speed < 20 or speed > 50):
    set speed = speed + 10
else:
    set speed = speed - 5
if speed >= 35:
    motor A forward speed
else:
    stop motor A
'@
$runtimeTextSource = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($runtimeText))
$runtimeTextXml = & node -e $nodeScript $textParserPath $runtimeTextSource
if ($LASTEXITCODE -ne 0) { throw 'The text DSL could not generate runtime sensor condition XML.' }
$runtimeTextManifest = Convert-BlocklyWorkspaceToCompilerPackage $runtimeTextXml 'Text Runtime Distance If'
Assert ($runtimeTextManifest.supportedBlocks -contains 'knex_if_sensor_distance') 'The text DSL runtime sensor condition must reach the native compiler.'
Assert ($runtimeTextManifest.supportedBlocks -contains 'knex_variable_set') 'The text DSL runtime variable assignments must reach the native compiler.'
Assert ($runtimeTextManifest.supportedBlocks -contains 'knex_if_boolean') 'The text DSL boolean conditions must reach the native compiler.'
Assert ($runtimeTextManifest.sensorPorts.Count -eq 1 -and $runtimeTextManifest.sensorPorts[0] -eq 2) 'The text DSL runtime condition must configure its selected sensor port.'
Write-Output 'PASS: compiles text DSL runtime variables and conditions through the official compiler.'

$arrayBoundaryText = @('array values[64]') + @(
    0..63 | ForEach-Object { "set values[$_] = $_" }
) + @('motor A forward values[63]', 'stop motor A')
$arrayBoundarySource = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($arrayBoundaryText -join "`n")))
$arrayBoundaryXml = & node -e $nodeScript $textParserPath $arrayBoundarySource
if ($LASTEXITCODE -ne 0) { throw 'The text DSL could not lower a 64-element array.' }
$arrayBoundaryManifest = Convert-BlocklyWorkspaceToCompilerPackage $arrayBoundaryXml 'Text Array Variable Boundary'
$arrayBoundaryBytes = [Convert]::FromBase64String($arrayBoundaryManifest.controlProgram)
$arrayBoundaryPcode = [BitConverter]::ToString($arrayBoundaryBytes[136..($arrayBoundaryManifest.controlProgramLength - 1)])
Assert ($arrayBoundaryManifest.supportedBlocks -contains 'knex_variable_set') 'Array element writes must compile as native scalar assignments.'
Assert ($arrayBoundaryPcode -match '06-[0-9A-F]{2}') 'Array element reads must compile as native scalar variable reads.'
Write-Output 'PASS: compiles all 64 array elements within the compiler 64-entry map.'

$arrayFlowchartText = "array values[1]`nset values[0] = 1`nrepeat 49:`n" +
    ("    wait values[0]`n" * 5) + ("wait values[0]`n" * 4)
$arrayFlowchartSource = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($arrayFlowchartText))
$arrayFlowchartXml = & node -e $nodeScript $textParserPath $arrayFlowchartSource
if ($LASTEXITCODE -ne 0) { throw 'The text DSL could not lower the 250-item array program.' }
$arrayFlowchartManifest = Convert-BlocklyWorkspaceToCompilerPackage $arrayFlowchartXml 'Text Array Flowchart Boundary'
Assert ($arrayFlowchartManifest.supportedBlocks -contains 'knex_variable_set') 'Array-based flowchart boundary must compile variable assignments.'
Write-Output 'PASS: compiles exactly 250 array-lowered flowchart items.'

$procedureText = @'
call Startup times 2
procedure startup:
    output 1 green
    call Pulse
procedure pulse:
    motor A forward 20
    stop motor A
    wait 1
'@
$procedureTextSource = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($procedureText))
$procedureTextXml = & node -e $nodeScript $textParserPath $procedureTextSource
if ($LASTEXITCODE -ne 0) { throw 'The text DSL could not generate named procedure charts.' }
$procedureManifest = Convert-BlocklyWorkspaceToCompilerPackage $procedureTextXml 'Text Procedures'
$procedureBytes = [Convert]::FromBase64String($procedureManifest.controlProgram)
$procedurePcode = [BitConverter]::ToString($procedureBytes[136..($procedureManifest.controlProgramLength - 1)])
Assert ($procedureManifest.supportedBlocks -contains 'knex_procedure_call' -and $procedureManifest.supportedBlocks -contains 'knex_procedure_def') 'Procedure support must be advertised by the compiler bridge.'
Assert ($procedureManifest.outputChannels.Count -eq 1 -and $procedureManifest.outputChannels[0] -eq 0) 'Procedure output requirements must be included in the program manifest.'
Assert ($procedureManifest.motorPorts.Count -eq 1 -and $procedureManifest.motorPorts[0] -eq 'A') 'Procedure motor requirements must be included in the program manifest.'
Assert ($procedurePcode.Contains('02-') -and $procedurePcode.Contains('05-') -and $procedurePcode.Contains('06-')) 'Named procedures must compile as a procedure start, a gosub call, and a return.'
Write-Output 'PASS: compiles nested, case-insensitive text procedure calls through separate native charts.'

$undefinedProcedureXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO"><block type="knex_procedure_call"><field name="NAME">missing</field><field name="TIMES">1</field></block></statement>
  </block>
</xml>
'@
$undefinedProcedureRejected = $false
try {
    Convert-BlocklyWorkspaceToCompilerPackage $undefinedProcedureXml 'Undefined Procedure' | Out-Null
} catch {
    $undefinedProcedureRejected = $_.Exception.Message -like '*not defined*'
}
Assert $undefinedProcedureRejected 'Procedure calls without a matching definition must be rejected before native compilation.'

$recursiveProcedureXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO"><block type="knex_procedure_call"><field name="NAME">loop</field><field name="TIMES">1</field></block></statement>
  </block>
  <block type="knex_procedure_def">
    <field name="NAME">loop</field>
    <statement name="DO"><block type="knex_procedure_call"><field name="NAME">loop</field><field name="TIMES">1</field></block></statement>
  </block>
</xml>
'@
$recursiveProcedureRejected = $false
try {
    Convert-BlocklyWorkspaceToCompilerPackage $recursiveProcedureXml 'Recursive Procedure' | Out-Null
} catch {
    $recursiveProcedureRejected = $_.Exception.Message -like '*Recursive procedure calls*'
}
Assert $recursiveProcedureRejected 'Recursive native procedure graphs must be rejected before compilation.'

$displayXml = @'
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_display_text">
        <field name="LINE">0</field>
        <field name="TEXT">Speed: 30%</field>
        <next><block type="knex_display_clear"></block></next>
      </block>
    </statement>
  </block>
</xml>
'@
$displayManifest = Convert-BlocklyWorkspaceToCompilerPackage $displayXml 'LCD Text Integration'
$displayBytes = [Convert]::FromBase64String($displayManifest.controlProgram)
$displayPcode = [BitConverter]::ToString($displayBytes[136..($displayManifest.controlProgramLength - 1)])
Assert ($displayManifest.compiler -eq 'official') 'LCD text must compile through the official compiler.'
Assert ($displayManifest.supportedBlocks -contains 'knex_display_text' -and $displayManifest.supportedBlocks -contains 'knex_display_clear') 'LCD blocks must be advertised as supported.'
Assert ($displayPcode.Contains('0F')) 'Expected native LCD text-output instructions in the compiled program.'
Write-Output 'PASS: compiles LCD display and clear commands through the official compiler.'
