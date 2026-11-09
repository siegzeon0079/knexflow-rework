$ErrorActionPreference = 'Stop'

$script:CompilerDirectory = Join-Path 'C:\Program Files (x86)' "K'NEX Robotics"
$script:ControlAssembly = [Reflection.Assembly]::LoadFrom((Join-Path $script:CompilerDirectory "K'NEX_Control.dll"))
$script:SupportAssembly = [Reflection.Assembly]::LoadFrom((Join-Path $script:CompilerDirectory "K'NEX_SupportClasses.dll"))
$script:ApplicationAssembly = [Reflection.Assembly]::LoadFrom((Join-Path $script:CompilerDirectory "K'Nex Robotics.exe"))
$script:CompilerFlags = [Reflection.BindingFlags]'Public,NonPublic,Instance,Static'
$messageType = $script:SupportAssembly.GetType('KNex_SupportClasses.MT')
$messageType.GetField('m_SortedIDs', $script:CompilerFlags).SetValue($null, [string[]]@())
$messageType.GetField('m_References', $script:CompilerFlags).SetValue($null, [string[]]@())

function Set-CompilerField($Object, $Name, $Value) {
    $Object.GetType().GetField($Name, $script:CompilerFlags).SetValue($Object, $Value)
}

function Get-CompilerStaticField($Name) {
    return ,$script:ApplicationAssembly.GetType('Go.CompileImage').GetField($Name, $script:CompilerFlags).GetValue($null)
}

function Set-CompilerStaticField($Name, $Value) {
    $script:ApplicationAssembly.GetType('Go.CompileImage').GetField($Name, $script:CompilerFlags).SetValue($null, $Value)
}

function Get-BlocklyChild($Node, $Name) {
    foreach ($child in $Node.ChildNodes) {
        if ($child.LocalName -eq $Name) { return $child }
    }
    return $null
}

function Get-BlocklyField($Node, $Name, $DefaultValue) {
    foreach ($field in $Node.ChildNodes) {
        if ($field.LocalName -eq 'field' -and $field.GetAttribute('name') -eq $Name) {
            return $field.InnerText
        }
    }
    return $DefaultValue
}

function Get-BlocklyStatementHead($Node, $Name = 'DO') {
    foreach ($child in $Node.ChildNodes) {
        if ($child.LocalName -eq 'statement' -and $child.GetAttribute('name') -eq $Name) {
            foreach ($statementChild in $child.ChildNodes) {
                if ($statementChild.LocalName -eq 'block') { return $statementChild }
            }
        }
    }
    return $null
}

function Remove-CompilerConditionGrouping([string]$Expression) {
    $value = $Expression.Trim()
    while ($value.StartsWith('(') -and $value.EndsWith(')')) {
        $depth = 0
        $wrapsAll = $true
        for ($index = 0; $index -lt $value.Length; $index++) {
            if ($value[$index] -eq '(') { $depth++ }
            elseif ($value[$index] -eq ')') { $depth-- }
            if ($depth -eq 0 -and $index -lt $value.Length - 1) { $wrapsAll = $false; break }
            if ($depth -lt 0) { return $value }
        }
        if (-not $wrapsAll -or $depth -ne 0) { break }
        $value = $value.Substring(1, $value.Length - 2).Trim()
    }
    return $value
}

function Split-CompilerConditionOperator([string]$Expression, [string]$Operator) {
    $parts = [Collections.Generic.List[string]]::new()
    $depth = 0
    $start = 0
    for ($index = 0; $index -lt $Expression.Length; $index++) {
        if ($Expression[$index] -eq '(') { $depth++ }
        elseif ($Expression[$index] -eq ')') { $depth-- }
        if ($depth -ne 0 -or $index + $Operator.Length -gt $Expression.Length) { continue }
        if (-not $Expression.Substring($index, $Operator.Length).Equals($Operator, [StringComparison]::OrdinalIgnoreCase)) { continue }
        $before = if ($index -eq 0) { ' ' } else { [string]$Expression[$index - 1] }
        $afterIndex = $index + $Operator.Length
        $after = if ($afterIndex -eq $Expression.Length) { ' ' } else { [string]$Expression[$afterIndex] }
        if ($before -match '[A-Za-z0-9_]' -or $after -match '[A-Za-z0-9_]') { continue }
        $parts.Add($Expression.Substring($start, $index - $start).Trim())
        $start = $afterIndex
        $index = $afterIndex - 1
    }
    if ($parts.Count -eq 0) { return @{ Found = $false; Parts = @() } }
    $parts.Add($Expression.Substring($start).Trim())
    if (@($parts | Where-Object { [string]::IsNullOrWhiteSpace($_) }).Count -gt 0) {
        throw 'Boolean condition has an empty operand.'
    }
    return @{ Found = $true; Parts = @($parts.ToArray()) }
}

function ConvertFrom-CompilerCondition([string]$Expression, [int]$Depth = 0) {
    if ($Depth -gt 16) { throw 'Boolean conditions are limited to 16 nested levels.' }
    $value = Remove-CompilerConditionGrouping $Expression
    if ([string]::IsNullOrWhiteSpace($value) -or $value.Length -gt 512 -or $value -match '[\x00-\x1f]') {
        throw 'Boolean condition must be present, contain 512 characters or fewer, and cannot contain control characters.'
    }
    $parts = Split-CompilerConditionOperator $value 'or'
    if ($parts.Found) {
        return [pscustomobject]@{
            Type = 'or'
            Children = @($parts.Parts | ForEach-Object { ConvertFrom-CompilerCondition $_ ($Depth + 1) })
        }
    }
    $parts = Split-CompilerConditionOperator $value 'and'
    if ($parts.Found) {
        return [pscustomobject]@{
            Type = 'and'
            Children = @($parts.Parts | ForEach-Object { ConvertFrom-CompilerCondition $_ ($Depth + 1) })
        }
    }
    if ($value -match '^not\b') {
        $operand = $value -replace '^not\b', ''
        if ([string]::IsNullOrWhiteSpace($operand)) { throw 'Expected a condition after "not".' }
        return [pscustomobject]@{
            Type = 'not'
            Child = ConvertFrom-CompilerCondition $operand ($Depth + 1)
        }
    }
    $comparison = [regex]::Match($value, '^(.*?)\s*(==|!=|<=|>=|<|>)\s*(.*?)$')
    if (-not $comparison.Success -or [string]::IsNullOrWhiteSpace($comparison.Groups[1].Value) -or [string]::IsNullOrWhiteSpace($comparison.Groups[3].Value)) {
        throw 'Conditions must compare numeric expressions using ==, !=, <, <=, >, or >=.'
    }
    $left = $comparison.Groups[1].Value.Trim().ToLowerInvariant()
    $portMatch = [regex]::Match($left, '^distance\s*\(\s*(\d+)\s*\)$')
    $buttonMatch = [regex]::Match($left, '^button\s*\(\s*(\d+)\s*\)$')
    if ($left -match '^light(?:2|diff)?\s*\(') {
        throw 'Browser-calibrated light predicates are available only in live Blockly/text execution and cannot be uploaded to the controller.'
    }
    if ($left -match '^(color|colour)\s*\(') {
        throw 'Browser-calibrated colour predicates are available only in live Blockly/text execution and cannot be uploaded to the controller.'
    }
    if ($portMatch.Success) {
        $port = [int]$portMatch.Groups[1].Value
        if ($port -lt 1 -or $port -gt 6) { throw 'Distance sensor port must be from 1 to 6.' }
        $left = '"' + $port + '{K}"'
    } elseif ($buttonMatch.Success) {
        $port = [int]$buttonMatch.Groups[1].Value
        if ($port -lt 1 -or $port -gt 6) { throw 'Button sensor port must be from 1 to 6.' }
        if ($comparison.Groups[2].Value -notin @('==', '!=')) { throw 'Button conditions support only == and != comparisons.' }
        if ($comparison.Groups[3].Value.Trim() -notin @('0', '1')) { throw 'Button conditions must compare against 0 or 1.' }
        $left = '"' + $port + '{R}"'
    }
    return [pscustomobject]@{
        Type = 'compare'
        Left = $left
        Operator = $comparison.Groups[2].Value
        Right = $comparison.Groups[3].Value.Trim().ToLowerInvariant()
        SensorPort = if ($buttonMatch.Success) { [int]$buttonMatch.Groups[1].Value } elseif ($portMatch.Success) { [int]$portMatch.Groups[1].Value } else { 0 }
        SensorId = if ($buttonMatch.Success) { 3 } elseif ($portMatch.Success) { 1 } else { 0 }
    }
}

function Get-CompilerConditionSensorRequirements($Condition) {
    if ($Condition.Type -eq 'compare') {
        if ($Condition.SensorPort -gt 0) {
            [pscustomobject]@{
                Port = [int]$Condition.SensorPort
                SensorId = if ($Condition.SensorId) { [int]$Condition.SensorId } else { 1 }
            }
        }
        return
    }
    if ($Condition.Type -eq 'not') {
        Get-CompilerConditionSensorRequirements $Condition.Child
        return
    }
    foreach ($child in $Condition.Children) { Get-CompilerConditionSensorRequirements $child }
}

function Get-BlocklyAllBlocks($Blocks) {
    $allBlocks = [Collections.Generic.List[Xml.XmlElement]]::new()
    foreach ($block in $Blocks) {
        $allBlocks.Add($block)
        if ($block.GetAttribute('type') -eq 'knex_while') {
            $bodyHead = Get-BlocklyStatementHead $block 'DO'
            if ($null -ne $bodyHead) {
                foreach ($bodyBlock in (Get-BlocklyAllBlocks (Expand-BlocklyChain $bodyHead 1 ([pscustomobject]@{ Value = 0 })))) {
                    $allBlocks.Add($bodyBlock)
                }
            }
        } elseif ($block.GetAttribute('type') -in @('knex_if_sensor_distance', 'knex_if_variable', 'knex_if_boolean')) {
            foreach ($branchName in @('DO', 'ELSE')) {
                $branchHead = Get-BlocklyStatementHead $block $branchName
                if ($null -ne $branchHead) {
                    foreach ($branchBlock in (Get-BlocklyAllBlocks (Expand-BlocklyChain $branchHead 1 ([pscustomobject]@{ Value = 0 })))) {
                        $allBlocks.Add($branchBlock)
                    }
                }
            }
        }
    }
    return ,$allBlocks
}

function Expand-BlocklyChain($Head, $Depth, $Counter) {
    if ($Depth -gt 8) { throw 'Nested control blocks are limited to 8 levels.' }
    $expanded = [Collections.Generic.List[Xml.XmlElement]]::new()
    $current = $Head
    while ($null -ne $current) {
        $Counter.Value++
        if ($Counter.Value -gt 250) { throw 'The expanded program is limited to 250 blocks.' }
        $type = $current.GetAttribute('type')
        switch ($type) {
            'knex_motor_run' { $expanded.Add($current) }
            'knex_motor_rotations' { $expanded.Add($current) }
            'knex_motor_pair' { $expanded.Add($current) }
            'knex_wait' { $expanded.Add($current) }
            'knex_variable_set' { $expanded.Add($current) }
            'knex_procedure_call' {
                $name = (Get-BlocklyField $current 'NAME' '').Trim()
                if ($name -notmatch '^[A-Za-z_][A-Za-z0-9_]{0,31}$') { throw 'Procedure names must start with a letter or underscore and contain at most 32 letters, digits, or underscores.' }
                $expanded.Add($current)
            }
            'knex_stop_motors' { $expanded.Add($current) }
            'knex_output_value' { $expanded.Add($current) }
            'knex_sensor_led' { $expanded.Add($current) }
            'knex_sensor_gain' { $expanded.Add($current) }
            'knex_display_text' { $expanded.Add($current) }
            'knex_display_clear' { $expanded.Add($current) }
            'knex_while' {
                $maxIterationsText = Get-BlocklyField $current 'MAX_ITERATIONS' '10'
                $maxIterations = 0
                if (-not [int]::TryParse($maxIterationsText, [ref]$maxIterations) -or $maxIterations -lt 1 -or $maxIterations -gt 100) {
                    throw 'While max iterations must be an integer from 1 to 100.'
                }
                ConvertFrom-CompilerCondition (Get-BlocklyField $current 'CONDITION' '') | Out-Null
                $body = Expand-BlocklyChain (Get-BlocklyStatementHead $current 'DO') ($Depth + 1) $Counter
                if ($body.Count -eq 0) { throw 'Bounded while blocks need at least one command in the loop body.' }
                $expanded.Add($current)
            }
            'knex_if_sensor_distance' {
                $expanded.Add($current)
                $thenBlocks = Expand-BlocklyChain (Get-BlocklyStatementHead $current 'DO') ($Depth + 1) $Counter
                if ($thenBlocks.Count -eq 0) { throw 'Distance if blocks need at least one command in the then branch.' }
                $elseBlocks = Expand-BlocklyChain (Get-BlocklyStatementHead $current 'ELSE') ($Depth + 1) $Counter
            }
            'knex_if_variable' {
                $expanded.Add($current)
                $thenBlocks = Expand-BlocklyChain (Get-BlocklyStatementHead $current 'DO') ($Depth + 1) $Counter
                if ($thenBlocks.Count -eq 0) { throw 'Variable if blocks need at least one command in the then branch.' }
                $elseBlocks = Expand-BlocklyChain (Get-BlocklyStatementHead $current 'ELSE') ($Depth + 1) $Counter
            }
            'knex_if_boolean' {
                $expanded.Add($current)
                $thenBlocks = Expand-BlocklyChain (Get-BlocklyStatementHead $current 'DO') ($Depth + 1) $Counter
                if ($thenBlocks.Count -eq 0) { throw 'Boolean if blocks need at least one command in the then branch.' }
                $elseBlocks = Expand-BlocklyChain (Get-BlocklyStatementHead $current 'ELSE') ($Depth + 1) $Counter
            }
            'knex_sensor_value' {
                throw 'Unvalidated generic sensor-value blocks cannot be uploaded; use a runtime distance condition, which requires an ultrasonic sensor.'
            }
            'knex_if_sensor_color' {
                throw 'Browser-calibrated colour predicates are available only in live Blockly/text execution and cannot be uploaded to the controller.'
            }
            'knex_if_sensor_light' {
                throw 'Browser-calibrated light predicates are available only in live Blockly/text execution and cannot be uploaded to the controller.'
            }
            'knex_repeat' {
                $timesText = Get-BlocklyField $current 'TIMES' '3'
                $times = 0
                if (-not [int]::TryParse($timesText, [ref]$times) -or $times -lt 1 -or $times -gt 100) {
                    throw 'Repeat count must be an integer from 1 to 100.'
                }
                $body = Expand-BlocklyChain (Get-BlocklyStatementHead $current) ($Depth + 1) $Counter
                for ($iteration = 0; $iteration -lt $times; $iteration++) {
                    foreach ($bodyBlock in $body) { $expanded.Add($bodyBlock) }
                    if ($expanded.Count -gt 250) { throw 'The expanded program is limited to 250 blocks.' }
                }
            }
            default { throw "Block '$type' is not supported by the native compiler bridge yet." }
        }
        $next = Get-BlocklyChild $current 'next'
        $current = $null
        if ($null -ne $next) {
            foreach ($nextChild in $next.ChildNodes) {
                if ($nextChild.LocalName -eq 'block') { $current = $nextChild; break }
            }
        }
    }
    return ,$expanded
}

function New-CompilerMotorOutput($MotorIndex, $Direction, $Power, $Types, $Y, $MotorAction = 1, $ActionExpression = '0', $WaitForMotors = $false) {
    $item = [Activator]::CreateInstance(
        $script:ApplicationAssembly.GetType('Go.FlowChartItem_Output'),
        @([Drawing.Point]::new(55, $Y))
    )
    $parameters = [Activator]::CreateInstance(
        $script:ApplicationAssembly.GetType('Go.FlowChartItem_Output+FCOutputParameters'),
        @([Enum]::ToObject($Types.Output, 1))
    )
    $motorSet = $parameters.GetType().GetField('m_abMotorSet', $script:CompilerFlags).GetValue($parameters)
    $motorDirections = $parameters.GetType().GetField('m_anMotorDir', $script:CompilerFlags).GetValue($parameters)
    $motorPower = $parameters.GetType().GetField('m_astrMotorPowerExpr', $script:CompilerFlags).GetValue($parameters)
    $motorSet.SetValue($true, $MotorIndex)
    $motorDirections.SetValue([int]$Direction, $MotorIndex)
    $motorPower.SetValue([string]$Power, $MotorIndex)
    Set-CompilerField $parameters 'm_nMotorAction' ([Enum]::ToObject($Types.MotorAction, $MotorAction))
    Set-CompilerField $parameters 'm_strActionExpression' $ActionExpression
    Set-CompilerField $parameters 'm_bWaitForMotorsToFinish' $WaitForMotors
    Set-CompilerField $item 'm_parameters' $parameters
    return $item
}

function New-CompilerMotorPairOutput($MotorIndices, $Directions, $Powers, $Types, $Y, $MotorAction, $ActionExpression, $WaitForMotors) {
    $item = New-CompilerMotorOutput $MotorIndices[0] $Directions[0] $Powers[0] $Types $Y $MotorAction $ActionExpression $WaitForMotors
    $parameters = $item.GetType().GetField('m_parameters', $script:CompilerFlags).GetValue($item)
    $motorSet = $parameters.GetType().GetField('m_abMotorSet', $script:CompilerFlags).GetValue($parameters)
    $motorDirections = $parameters.GetType().GetField('m_anMotorDir', $script:CompilerFlags).GetValue($parameters)
    $motorPower = $parameters.GetType().GetField('m_astrMotorPowerExpr', $script:CompilerFlags).GetValue($parameters)
    $motorSet.SetValue($true, $MotorIndices[1])
    $motorDirections.SetValue([int]$Directions[1], $MotorIndices[1])
    $motorPower.SetValue([string]$Powers[1], $MotorIndices[1])
    return $item
}

function New-CompilerStopMotors($Types, $Y, $MotorIndices) {
    $item = New-CompilerMotorOutput 0 0 0 $Types $Y
    $parameters = $item.GetType().GetField('m_parameters', $script:CompilerFlags).GetValue($item)
    $motorSet = $parameters.GetType().GetField('m_abMotorSet', $script:CompilerFlags).GetValue($parameters)
    $motorDirections = $parameters.GetType().GetField('m_anMotorDir', $script:CompilerFlags).GetValue($parameters)
    $motorPower = $parameters.GetType().GetField('m_astrMotorPowerExpr', $script:CompilerFlags).GetValue($parameters)
    foreach ($motorIndex in $MotorIndices) {
        $motorSet.SetValue($true, $motorIndex)
        $motorDirections.SetValue(0, $motorIndex)
        $motorPower.SetValue('0', $motorIndex)
    }
    return $item
}

function New-CompilerWait($Seconds, $Y, $ProcessType) {
    $item = [Activator]::CreateInstance(
        $script:ApplicationAssembly.GetType('Go.FlowChartItem_Process'),
        @([Drawing.Point]::new(55, $Y))
    )
    $parameters = [Activator]::CreateInstance(
        $script:ApplicationAssembly.GetType('Go.FlowChartItem_Process+FCProcessParameters'),
        @([Enum]::ToObject($ProcessType, 1))
    )
    $expression = [string]$Seconds
    Set-CompilerField $parameters 'm_strWaitExpression' $expression
    Set-CompilerField $item 'm_parameters' $parameters
    return $item
}

function New-CompilerStop($Y) {
    $item = [Activator]::CreateInstance(
        $script:ApplicationAssembly.GetType('Go.FlowChartItem_Stop'),
        @([Drawing.Point]::new(60, $Y))
    )
    $stopType = $script:ApplicationAssembly.GetType('Go.FlowChartItem_Stop+StopType')
    $parameters = [Activator]::CreateInstance(
        $script:ApplicationAssembly.GetType('Go.FlowChartItem_Stop+FCStopParameters'),
        @([Enum]::ToObject($stopType, 0))
    )
    Set-CompilerField $item 'm_parameters' $parameters
    return $item
}

function New-CompilerOutputValue($OutputIndex, $OutputValue, $Types, $Y) {
    $item = [Activator]::CreateInstance(
        $script:ApplicationAssembly.GetType('Go.FlowChartItem_Output'),
        @([Drawing.Point]::new(55, $Y))
    )
    $parameters = [Activator]::CreateInstance(
        $script:ApplicationAssembly.GetType('Go.FlowChartItem_Output+FCOutputParameters'),
        @([Enum]::ToObject($Types.Output, 2))
    )
    $outputs = [Array]::CreateInstance($Types.OutputValue, 2)
    $notSet = [Enum]::ToObject($Types.OutputValue, 128)
    $outputs.SetValue($notSet, 0)
    $outputs.SetValue($notSet, 1)
    $outputs.SetValue([Enum]::ToObject($Types.OutputValue, $OutputValue), $OutputIndex)
    Set-CompilerField $parameters 'm_anOutputs' $outputs
    Set-CompilerField $item 'm_parameters' $parameters
    return $item
}

function New-CompilerDisplayText([string]$Text, [int]$Line, $Y) {
    $item = [Activator]::CreateInstance(
        $script:ApplicationAssembly.GetType('Go.FlowChartItem_Output'),
        @([Drawing.Point]::new(55, $Y))
    )
    $outputType = $script:ApplicationAssembly.GetType('Go.FlowChartItem_Output+OutputType')
    $parametersType = $script:ApplicationAssembly.GetType('Go.FlowChartItem_Output+FCOutputParameters')
    $parameters = [Activator]::CreateInstance($parametersType, @([Enum]::Parse($outputType, 'Text')))
    $lines = $parametersType.GetField('m_alstrText', $script:CompilerFlags).GetValue($parameters)
    $lines.GetValue($Line).Add($Text)
    $lineSpecified = $parametersType.GetField('m_abLineSpecified', $script:CompilerFlags).GetValue($parameters)
    $lineSpecified[$Line] = $true
    Set-CompilerField $item 'm_parameters' $parameters
    return $item
}

function New-CompilerDisplayClear($Y) {
    $item = [Activator]::CreateInstance(
        $script:ApplicationAssembly.GetType('Go.FlowChartItem_Output'),
        @([Drawing.Point]::new(55, $Y))
    )
    $outputType = $script:ApplicationAssembly.GetType('Go.FlowChartItem_Output+OutputType')
    $parametersType = $script:ApplicationAssembly.GetType('Go.FlowChartItem_Output+FCOutputParameters')
    $parameters = [Activator]::CreateInstance($parametersType, @([Enum]::Parse($outputType, 'Text')))
    $textType = $script:ApplicationAssembly.GetType('Go.FlowChartItem_Output+TextType')
    Set-CompilerField $parameters 'm_nTextType' ([Enum]::Parse($textType, 'Clear'))
    Set-CompilerField $item 'm_parameters' $parameters
    return $item
}

function New-CompilerFlowItem($Block, $Context) {
    $type = $Block.GetAttribute('type')
    $y = $Context.NextY
    $Context.NextY += 40
    if ($type -eq 'knex_variable_set') {
        $name = (Get-BlocklyField $Block 'NAME' '').Trim().ToLowerInvariant()
        if ($name -notmatch '^[a-z_][a-z0-9_]{0,31}$') {
            throw 'Variable names must start with a letter or underscore and contain at most 32 letters, digits, or underscores.'
        }
        $expression = (Get-BlocklyField $Block 'VALUE' '').Trim().ToLowerInvariant()
        if ([string]::IsNullOrWhiteSpace($expression) -or $expression.Length -gt 128 -or $expression -match '[\x00-\x1f]') {
            throw 'Variable expressions must be present, contain 128 characters or fewer, and cannot contain control characters.'
        }
        $item = [Activator]::CreateInstance(
            $script:ApplicationAssembly.GetType('Go.FlowChartItem_Process'),
            @([Drawing.Point]::new(55, $y))
        )
        $parameters = [Activator]::CreateInstance(
            $script:ApplicationAssembly.GetType('Go.FlowChartItem_Process+FCProcessParameters'),
            @([Enum]::ToObject($Context.ProcessType, 3))
        )
        $assignments = [Collections.Generic.List[string]]::new()
        $assignments.Add($name)
        $expressions = [Collections.Generic.List[string]]::new()
        $expressions.Add($expression)
        Set-CompilerField $parameters 'm_lstrMakeAssign' $assignments
        Set-CompilerField $parameters 'm_lstrMakeExpression' $expressions
        Set-CompilerField $item 'm_parameters' $parameters
        return $item
    }
    if ($type -eq 'knex_procedure_call') {
        $name = (Get-BlocklyField $Block 'NAME' '').Trim()
        if ($name -notmatch '^[A-Za-z_][A-Za-z0-9_]{0,31}$') {
            throw 'Procedure names must start with a letter or underscore and contain at most 32 letters, digits, or underscores.'
        }
        $repeatExpression = (Get-BlocklyField $Block 'TIMES' '').Trim().ToLowerInvariant()
        if ($repeatExpression.Length -gt 128 -or $repeatExpression -match '[\x00-\x1f]') {
            throw 'Procedure call count must contain 128 characters or fewer and cannot contain control characters.'
        }
        if ($repeatExpression) {
            $repeatCount = 0
            if (-not [int]::TryParse($repeatExpression, [ref]$repeatCount) -or $repeatCount -lt 1 -or $repeatCount -gt 100) {
                throw 'Procedure call count must be an integer from 1 to 100.'
            }
        }
        $item = [Activator]::CreateInstance(
            $script:ApplicationAssembly.GetType('Go.FlowChartItem_Process'),
            @([Drawing.Point]::new(55, $y))
        )
        $parameters = [Activator]::CreateInstance(
            $script:ApplicationAssembly.GetType('Go.FlowChartItem_Process+FCProcessParameters'),
            @([Enum]::ToObject($Context.ProcessType, 2))
        )
        Set-CompilerField $parameters 'm_strProcedure' $name
        Set-CompilerField $parameters 'm_strProcRepeatExpression' $repeatExpression
        Set-CompilerField $item 'm_parameters' $parameters
        return $item
    }
    if ($type -in @('knex_motor_run', 'knex_motor_rotations')) {
        $motor = [array]::IndexOf(@('A', 'B', 'C', 'D'), (Get-BlocklyField $Block 'MOTOR' 'A'))
        if ($motor -lt 0) { throw 'Motor port must be A, B, C, or D.' }
        $direction = switch (Get-BlocklyField $Block 'DIRECTION' 'fwd') {
            'fwd' { 1 }
            'rev' { 2 }
            default { throw 'Motor direction must be forward or reverse.' }
        }
        $speedText = (Get-BlocklyField $Block 'SPEED' '40').Trim().ToLowerInvariant()
        $speed = 0
        if ([string]::IsNullOrWhiteSpace($speedText) -or $speedText.Length -gt 128 -or $speedText -match '[\x00-\x1f]') {
            throw 'Motor speed expression must be present, contain 128 characters or fewer, and cannot contain control characters.'
        }
        if ([int]::TryParse($speedText, [ref]$speed) -and ($speed -lt 1 -or $speed -gt 100)) {
            throw 'Motor speed must be an integer from 1 to 100.'
        }
        if ($type -eq 'knex_motor_rotations') {
            $rotationsText = (Get-BlocklyField $Block 'ROTATIONS' '1').Trim().ToLowerInvariant()
            $rotations = 0.0
            if ([string]::IsNullOrWhiteSpace($rotationsText) -or $rotationsText.Length -gt 128 -or $rotationsText -match '[\x00-\x1f]') {
                throw 'Motor rotation expression must be present, contain 128 characters or fewer, and cannot contain control characters.'
            }
            if ([double]::TryParse($rotationsText, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$rotations) -and ($rotations -lt 0.1 -or $rotations -gt 1000)) {
                throw 'Motor rotations must be from 0.1 to 1000.'
            }
            return (New-CompilerMotorOutput $motor $direction $speedText $Context.Types $y 3 $rotationsText $true)
        }
        return (New-CompilerMotorOutput $motor $direction $speedText $Context.Types $y)
    }
    if ($type -eq 'knex_motor_pair') {
        $motorNames = @((Get-BlocklyField $Block 'MOTOR1' 'A'), (Get-BlocklyField $Block 'MOTOR2' 'D'))
        if ($motorNames[0] -eq $motorNames[1]) { throw 'A coordinated motor command must use two different motor ports.' }
        $motorIndices = @()
        $directions = @()
        $speeds = @()
        for ($motorIndex = 0; $motorIndex -lt 2; $motorIndex++) {
            $portIndex = [array]::IndexOf(@('A', 'B', 'C', 'D'), $motorNames[$motorIndex])
            if ($portIndex -lt 0) { throw 'Motor ports must be A, B, C, or D.' }
            $motorIndices += $portIndex
            $directions += switch (Get-BlocklyField $Block "DIRECTION$($motorIndex + 1)" 'fwd') {
                'fwd' { 1 }
                'rev' { 2 }
                default { throw 'Motor direction must be forward or reverse.' }
            }
            $speedText = (Get-BlocklyField $Block "SPEED$($motorIndex + 1)" '40').Trim().ToLowerInvariant()
            $speed = 0
            if ([string]::IsNullOrWhiteSpace($speedText) -or $speedText.Length -gt 128 -or $speedText -match '[\x00-\x1f]') {
                throw 'Motor speed expression must be present, contain 128 characters or fewer, and cannot contain control characters.'
            }
            if ([int]::TryParse($speedText, [ref]$speed) -and ($speed -lt 1 -or $speed -gt 100)) {
                throw 'Motor speed must be an integer from 1 to 100.'
            }
            $speeds += $speedText
        }
        $action = Get-BlocklyField $Block 'ACTION' 'indefinite'
        if ($action -eq 'rotations') {
            $actionExpression = (Get-BlocklyField $Block 'ROTATIONS' '1').Trim().ToLowerInvariant()
            $rotations = 0.0
            if ([string]::IsNullOrWhiteSpace($actionExpression) -or $actionExpression.Length -gt 128 -or $actionExpression -match '[\x00-\x1f]') {
                throw 'Motor rotation expression must be present, contain 128 characters or fewer, and cannot contain control characters.'
            }
            if ([double]::TryParse($actionExpression, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$rotations) -and ($rotations -lt 0.1 -or $rotations -gt 1000)) {
                throw 'Motor rotations must be from 0.1 to 1000.'
            }
            return (New-CompilerMotorPairOutput $motorIndices $directions $speeds $Context.Types $y 3 $actionExpression $true)
        }
        if ($action -ne 'indefinite') { throw 'Coordinated motor action must be indefinite or rotations.' }
        return (New-CompilerMotorPairOutput $motorIndices $directions $speeds $Context.Types $y 1 '0' $false)
    }
    if ($type -eq 'knex_wait') {
        $secondsText = (Get-BlocklyField $Block 'SECONDS' '1').Trim().ToLowerInvariant()
        $seconds = 0.0
        if ([string]::IsNullOrWhiteSpace($secondsText) -or $secondsText.Length -gt 128 -or $secondsText -match '[\x00-\x1f]') {
            throw 'Wait expression must be present, contain 128 characters or fewer, and cannot contain control characters.'
        }
        if ([double]::TryParse($secondsText, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$seconds) -and ($seconds -lt 0 -or $seconds -gt 60)) {
            throw 'Wait duration must be from 0 to 60 seconds.'
        }
        return (New-CompilerWait $secondsText $y $Context.ProcessType)
    }
    if ($type -eq 'knex_stop_motors') {
        $motorTarget = Get-BlocklyField $Block 'MOTOR' 'all'
        if ($motorTarget -eq 'all') {
            $stopMotorIndices = @(0, 1, 2, 3)
        } elseif ($motorTarget -in @('A', 'B', 'C', 'D')) {
            $stopMotorIndices = @([array]::IndexOf(@('A', 'B', 'C', 'D'), $motorTarget))
        } else {
            throw 'Stop motor target must be all, A, B, C, or D.'
        }
        return (New-CompilerStopMotors $Context.Types $y $stopMotorIndices)
    }
    if ($type -eq 'knex_output_value') {
        $outputText = Get-BlocklyField $Block 'OUTPUT' '0'
        $outputIndex = 0
        if (-not [int]::TryParse($outputText, [ref]$outputIndex) -or $outputIndex -lt 0 -or $outputIndex -gt 1) {
            throw 'Output channel must be 0 or 1.'
        }
        $outputName = (Get-BlocklyField $Block 'VALUE' 'off').ToLowerInvariant()
        $outputValue = switch ($outputName) {
            'off' { 0 }
            'red' { 1 }
            'green' { 4 }
            'yellow' { 5 }
            'notset' { 128 }
            default { throw 'Output value must be off, red, green, yellow, or notset.' }
        }
        return (New-CompilerOutputValue $outputIndex $outputValue $Context.Types $y)
    }
    if ($type -eq 'knex_display_text') {
        $lineText = Get-BlocklyField $Block 'LINE' '0'
        $line = 0
        if (-not [int]::TryParse($lineText, [ref]$line) -or $line -lt 0 -or $line -gt 3) {
            throw 'LCD line must be 0, 1, 2, or 3.'
        }
        $displayText = Get-BlocklyField $Block 'TEXT' ''
        if ($displayText.Length -gt 120 -or $displayText -match '[\x00-\x1f]') {
            throw 'LCD text must be 120 characters or fewer and cannot contain control characters.'
        }
        return (New-CompilerDisplayText $displayText $line $y)
    }
    if ($type -eq 'knex_display_clear') {
        return (New-CompilerDisplayClear $y)
    }
    if ($type -in @('knex_sensor_led', 'knex_sensor_gain')) {
        $portText = Get-BlocklyField $Block 'PORT' '1'
        $port = 0
        if (-not [int]::TryParse($portText, [ref]$port) -or $port -lt 1 -or $port -gt 6) {
            throw 'Sensor port must be 1, 2, 3, 4, 5, or 6.'
        }
        $sensorIndex = $port - 1
        $currentSensorId = [int]$Context.SensorIds.GetValue($sensorIndex)
        if ($currentSensorId -ne 0 -and $currentSensorId -ne 2) {
            throw "Sensor port $port cannot be configured as both distance and colour."
        }
        $Context.SensorIds.SetValue([Enum]::ToObject($Context.SensorIdType, 2), $sensorIndex)
        if ($type -eq 'knex_sensor_led') {
            $state = (Get-BlocklyField $Block 'STATE' 'OFF').ToUpperInvariant()
            if ($state -notin @('ON', 'OFF')) { throw 'Sensor LED state must be ON or OFF.' }
            $Context.SensorLedStates[$sensorIndex] = $state -eq 'ON'
            return $null
        }
        $gainText = Get-BlocklyField $Block 'GAIN' '0'
        $gain = 0
        if (-not [int]::TryParse($gainText, [ref]$gain) -or $gain -lt 0 -or $gain -gt 2) {
            throw 'Sensor gain must be 0, 1, or 2.'
        }
        $Context.SensorSensitivities.SetValue([Enum]::ToObject($Context.SensitivityType, $gain), $sensorIndex)
        return $null
    }
    throw "Block '$type' cannot be translated."
}

function New-CompilerConditionEntry($Condition, $TrueEntry, $FalseEntry, $Context) {
    if ($Condition.Type -eq 'not') {
        return (New-CompilerConditionEntry $Condition.Child $FalseEntry $TrueEntry $Context)
    }
    if ($Condition.Type -eq 'and' -or $Condition.Type -eq 'or') {
        $nextEntry = if ($Condition.Type -eq 'and') { $TrueEntry } else { $FalseEntry }
        for ($index = $Condition.Children.Count - 1; $index -ge 0; $index--) {
            if ($Condition.Type -eq 'and') {
                $nextEntry = New-CompilerConditionEntry $Condition.Children[$index] $nextEntry $FalseEntry $Context
            } else {
                $nextEntry = New-CompilerConditionEntry $Condition.Children[$index] $TrueEntry $nextEntry $Context
            }
        }
        return $nextEntry
    }
    if ($Condition.Type -ne 'compare') { throw 'Boolean condition contains an unsupported expression.' }
    $decision = [Activator]::CreateInstance(
        $Context.DecisionItemType,
        @([Drawing.Point]::new(55, $Context.NextY))
    )
    $Context.NextY += 40
    $decisionKind = [Enum]::Parse($Context.DecisionKindType, 'Is')
    $parameters = [Activator]::CreateInstance($Context.DecisionParametersType, @($decisionKind))
    $comparisonName = switch ($Condition.Operator) {
        '==' { 'EqualTo' }
        '!=' { 'NotEqualTo' }
        '>' { 'GreaterThan' }
        '>=' { 'GreaterThanOrEqual' }
        '<' { 'LessThan' }
        '<=' { 'LessThanOrEqual' }
        default { throw 'Condition comparison operator is invalid.' }
    }
    Set-CompilerField $parameters 'm_bSwitchYN' $false
    Set-CompilerField $parameters 'm_strLeftCompare' $Condition.Left
    Set-CompilerField $parameters 'm_strRightCompare' $Condition.Right
    Set-CompilerField $parameters 'm_nComparison' ([Enum]::Parse($Context.CompareType, $comparisonName))
    Set-CompilerField $decision 'm_parameters' $parameters
    $decision.SetNextItem(0, $TrueEntry)
    $decision.SetNextItem(1, $FalseEntry)
    $Context.Items.Add($decision) | Out-Null
    return $decision
}

function New-CompilerFlowchartChain($Blocks, $Continuation, $Context, $Depth = 0) {
    if ($Depth -gt 8) { throw 'Nested control blocks are limited to 8 levels.' }
    $entry = $Continuation
    for ($index = $Blocks.Count - 1; $index -ge 0; $index--) {
        $block = $Blocks[$index]
        if ($block.GetAttribute('type') -eq 'knex_while') {
            $maxIterationsText = Get-BlocklyField $block 'MAX_ITERATIONS' '10'
            $maxIterations = 0
            if (-not [int]::TryParse($maxIterationsText, [ref]$maxIterations) -or $maxIterations -lt 1 -or $maxIterations -gt 100) {
                throw 'While max iterations must be an integer from 1 to 100.'
            }
            $condition = ConvertFrom-CompilerCondition (Get-BlocklyField $block 'CONDITION' '')
            foreach ($sensorRequirement in (Get-CompilerConditionSensorRequirements $condition)) {
                $sensorIndex = [int]$sensorRequirement.Port - 1
                $currentSensorId = [int]$Context.SensorIds.GetValue($sensorIndex)
                if ($currentSensorId -ne 0 -and $currentSensorId -ne $sensorRequirement.SensorId) {
                    throw "Sensor port $($sensorRequirement.Port) is required as incompatible sensor types."
                }
                $Context.SensorIds.SetValue([Enum]::ToObject($Context.SensorIdType, $sensorRequirement.SensorId), $sensorIndex)
            }
            $bodyCounter = [pscustomobject]@{ Value = 0 }
            $bodyBlocks = Expand-BlocklyChain (Get-BlocklyStatementHead $block 'DO') ($Depth + 1) $bodyCounter
            if ($bodyBlocks.Count -eq 0) { throw 'Bounded while blocks need at least one command in the loop body.' }

            $loopStop = New-CompilerStopMotors $Context.Types $Context.NextY @(0, 1, 2, 3)
            $Context.NextY += 40
            $loopStop.SetNextItem(0, $entry)
            $Context.Items.Add($loopStop) | Out-Null
            $loopExit = $loopStop
            $nextIterationEntry = $loopExit
            for ($iteration = $maxIterations - 1; $iteration -ge 0; $iteration--) {
                $bodyEntry = New-CompilerFlowchartChain $bodyBlocks $nextIterationEntry $Context ($Depth + 1)
                $nextIterationEntry = New-CompilerConditionEntry $condition $bodyEntry $loopExit $Context
                if ($Context.Items.Count -gt 250) {
                    throw 'Bounded while expansion exceeds 250 native flowchart items; reduce the loop maximum or body size.'
                }
            }
            $entry = $nextIterationEntry
            continue
        }
        if ($block.GetAttribute('type') -in @('knex_if_sensor_distance', 'knex_if_variable', 'knex_if_boolean')) {
            $isDistanceDecision = $block.GetAttribute('type') -eq 'knex_if_sensor_distance'
            if ($isDistanceDecision) {
                $portText = Get-BlocklyField $block 'PORT' '1'
                $port = 0
                if (-not [int]::TryParse($portText, [ref]$port) -or $port -lt 1 -or $port -gt 6) {
                    throw 'Distance sensor port must be from 1 to 6.'
                }
                $leftExpression = '"' + $port + '{K}"'
                $rightExpression = (Get-BlocklyField $block 'THRESHOLD' '').Trim().ToLowerInvariant()
                if ([string]::IsNullOrWhiteSpace($rightExpression) -or $rightExpression.Length -gt 128 -or $rightExpression -match '[\x00-\x1f]') {
                    throw 'Distance threshold expression must be present, contain 128 characters or fewer, and cannot contain control characters.'
                }
                $threshold = 0.0
                if ([double]::TryParse($rightExpression, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$threshold) -and ($threshold -lt 0 -or $threshold -gt 2500)) {
                    throw 'Distance threshold must be from 0 to 2500 mm.'
                }
                $condition = [pscustomobject]@{
                    Type = 'compare'
                    Left = $leftExpression
                    Operator = (Get-BlocklyField $block 'OPERATOR' '<')
                    Right = $rightExpression
                    SensorPort = $port
                }
            } elseif ($block.GetAttribute('type') -eq 'knex_if_variable') {
                $leftExpression = (Get-BlocklyField $block 'LEFT' '').Trim().ToLowerInvariant()
                $rightExpression = (Get-BlocklyField $block 'RIGHT' '').Trim().ToLowerInvariant()
                foreach ($expression in @($leftExpression, $rightExpression)) {
                    if ([string]::IsNullOrWhiteSpace($expression) -or $expression.Length -gt 128 -or $expression -match '[\x00-\x1f]') {
                        throw 'Variable condition expressions must be present, contain 128 characters or fewer, and cannot contain control characters.'
                    }
                }
                $condition = [pscustomobject]@{
                    Type = 'compare'
                    Left = $leftExpression
                    Operator = (Get-BlocklyField $block 'OPERATOR' '<')
                    Right = $rightExpression
                    SensorPort = 0
                }
            } else {
                $condition = ConvertFrom-CompilerCondition (Get-BlocklyField $block 'CONDITION' '')
            }
            foreach ($sensorRequirement in (Get-CompilerConditionSensorRequirements $condition)) {
                $sensorIndex = [int]$sensorRequirement.Port - 1
                $currentSensorId = [int]$Context.SensorIds.GetValue($sensorIndex)
                if ($currentSensorId -ne 0 -and $currentSensorId -ne $sensorRequirement.SensorId) {
                    throw "Sensor port $($sensorRequirement.Port) is required as incompatible sensor types."
                }
                $Context.SensorIds.SetValue([Enum]::ToObject($Context.SensorIdType, $sensorRequirement.SensorId), $sensorIndex)
            }

            $thenCounter = [pscustomobject]@{ Value = 0 }
            $thenBlocks = Expand-BlocklyChain (Get-BlocklyStatementHead $block 'DO') ($Depth + 1) $thenCounter
            $thenEntry = New-CompilerFlowchartChain $thenBlocks $entry $Context ($Depth + 1)
            $elseHead = Get-BlocklyStatementHead $block 'ELSE'
            if ($null -ne $elseHead) {
                $elseCounter = [pscustomobject]@{ Value = 0 }
                $elseBlocks = Expand-BlocklyChain $elseHead ($Depth + 1) $elseCounter
                $elseEntry = New-CompilerFlowchartChain $elseBlocks $entry $Context ($Depth + 1)
            } else {
                $elseEntry = $entry
            }

            $entry = New-CompilerConditionEntry $condition $thenEntry $elseEntry $Context
            continue
        }
        $item = New-CompilerFlowItem $block $Context
        if ($null -eq $item) { continue }
        $item.SetNextItem(0, $entry)
        $Context.Items.Add($item) | Out-Null
        $entry = $item
    }
    return $entry
}

function Convert-BlocklyWorkspaceToCompilerPackage([string]$WorkspaceXml, [string]$ProgramName) {
    if ([string]::IsNullOrWhiteSpace($WorkspaceXml) -or $WorkspaceXml.Length -gt 1048576) {
        throw 'Workspace XML must be present and smaller than 1 MB.'
    }
    $document = [Xml.XmlDocument]::new()
    $document.XmlResolver = $null
    $settings = [Xml.XmlReaderSettings]::new()
    $settings.DtdProcessing = [Xml.DtdProcessing]::Prohibit
    $settings.XmlResolver = $null
    $settings.MaxCharactersInDocument = 1048576
    $reader = [Xml.XmlReader]::Create([IO.StringReader]::new($WorkspaceXml), $settings)
    try {
        $document.Load($reader)
    } finally {
        $reader.Dispose()
    }
    if ($document.DocumentElement.LocalName -ne 'xml') { throw 'Request must contain Blockly workspace XML.' }

    $startBlocks = @($document.DocumentElement.ChildNodes | Where-Object {
        $_.LocalName -eq 'block' -and $_.GetAttribute('type') -eq 'knex_start'
    })
    if ($startBlocks.Count -ne 1) { throw 'Workspace must contain exactly one "when program starts" block.' }
    $procedureBlocks = @($document.DocumentElement.ChildNodes | Where-Object {
        $_.LocalName -eq 'block' -and $_.GetAttribute('type') -eq 'knex_procedure_def'
    })
    $otherTopBlocks = @($document.DocumentElement.ChildNodes | Where-Object {
        $_.LocalName -eq 'block' -and $_.GetAttribute('type') -notin @('knex_start', 'knex_procedure_def')
    })
    if ($otherTopBlocks.Count -gt 0) { throw 'Top-level blocks must be the program start chart or a named procedure definition.' }

    $counter = [pscustomobject]@{ Value = 0 }
    $blockList = Expand-BlocklyChain (Get-BlocklyStatementHead $startBlocks[0]) 0 $counter
    if ($blockList.Count -eq 0) { throw 'Connect at least one supported block beneath "when program starts".' }
    $procedureCharts = [Collections.Generic.List[object]]::new()
    $procedureNames = @{}
    foreach ($procedureBlock in $procedureBlocks) {
        $procedureName = (Get-BlocklyField $procedureBlock 'NAME' '').Trim()
        if ($procedureName -notmatch '^[A-Za-z_][A-Za-z0-9_]{0,31}$') {
            throw 'Procedure names must start with a letter or underscore and contain at most 32 letters, digits, or underscores.'
        }
        if ($procedureNames.ContainsKey($procedureName)) { throw "Procedure '$procedureName' is defined more than once." }
        $procedureNames[$procedureName] = $true
        $procedureCounter = [pscustomobject]@{ Value = 0 }
        $procedureBody = Expand-BlocklyChain (Get-BlocklyStatementHead $procedureBlock 'DO') 0 $procedureCounter
        if ($procedureBody.Count -eq 0) { throw "Procedure '$procedureName' needs at least one command." }
        $procedureCharts.Add([pscustomobject]@{ Name = $procedureName; Blocks = $procedureBody })
    }
    $allBlocks = [Collections.Generic.List[Xml.XmlElement]]::new()
    foreach ($block in (Get-BlocklyAllBlocks $blockList)) { $allBlocks.Add($block) }
    foreach ($procedureChart in $procedureCharts) {
        foreach ($block in (Get-BlocklyAllBlocks $procedureChart.Blocks)) { $allBlocks.Add($block) }
    }
    if ($allBlocks.Count -gt 250) { throw 'Programs and procedures are limited to 250 total blocks.' }
    foreach ($block in $allBlocks) {
        if ($block.GetAttribute('type') -eq 'knex_procedure_call') {
            $procedureName = (Get-BlocklyField $block 'NAME' '').Trim()
            if (-not $procedureNames.ContainsKey($procedureName)) { throw "Procedure '$procedureName' is not defined." }
        }
    }
    $procedureCallGraph = @{}
    foreach ($procedureChart in $procedureCharts) {
        $procedureCallGraph[$procedureChart.Name] = @(
            Get-BlocklyAllBlocks $procedureChart.Blocks |
                Where-Object { $_.GetAttribute('type') -eq 'knex_procedure_call' } |
                ForEach-Object { (Get-BlocklyField $_ 'NAME' '').Trim() }
        )
    }
    $pendingCalls = [Collections.Generic.Stack[object]]::new()
    foreach ($block in (Get-BlocklyAllBlocks $blockList)) {
        if ($block.GetAttribute('type') -eq 'knex_procedure_call') {
            $pendingCalls.Push([pscustomobject]@{ Name = (Get-BlocklyField $block 'NAME' '').Trim(); Depth = 1; Path = @() })
        }
    }
    foreach ($procedureChart in $procedureCharts) {
        $pendingCalls.Push([pscustomobject]@{ Name = $procedureChart.Name; Depth = 1; Path = @() })
    }
    while ($pendingCalls.Count -gt 0) {
        $pendingCall = $pendingCalls.Pop()
        if ($pendingCall.Depth -gt 14) { throw 'Procedure calls may nest at most 14 levels.' }
        if (@($pendingCall.Path) -contains $pendingCall.Name) { throw "Recursive procedure calls are not supported ('$($pendingCall.Name)')." }
        $nextPath = @($pendingCall.Path) + $pendingCall.Name
        foreach ($calledName in $procedureCallGraph[$pendingCall.Name]) {
            $pendingCalls.Push([pscustomobject]@{ Name = $calledName; Depth = $pendingCall.Depth + 1; Path = $nextPath })
        }
    }
    $safeName = ([string]$ProgramName).Trim()
    if ([string]::IsNullOrWhiteSpace($safeName)) { $safeName = 'Blockly Program' }
    if ($safeName.Length -gt 25) { $safeName = $safeName.Substring(0, 25) }

    $controlProgram = [Activator]::CreateInstance($script:ApplicationAssembly.GetType('Go.ControlProgram'))
    Set-CompilerField $controlProgram 'm_strProgramName' $safeName
    Set-CompilerField $controlProgram 'm_dtSaved' ([DateTime]::Now)
    $flowCharts = [Collections.ArrayList]::new()
    Set-CompilerField $controlProgram 'm_alFlowCharts' $flowCharts
    $compileChartsType = [Type]::GetType('System.Collections.Generic.List`1').MakeGenericType(
        $script:ApplicationAssembly.GetType('Go.FlowChart')
    )
    $compileCharts = [Activator]::CreateInstance($compileChartsType)
    Set-CompilerField $controlProgram 'm_lfcCompileFlowCharts' $compileCharts

    $sensorIdType = $script:ControlAssembly.GetType('KNex_Control.Sensors+SensorID')
    $motorIds = [Array]::CreateInstance($sensorIdType, 4)
    $outputIds = [Array]::CreateInstance($sensorIdType, 2)
    $requiredMotors = @{}
    $requiredOutputs = @{}
    $requiredSensors = @{}
    foreach ($block in $allBlocks) {
        if ($block.GetAttribute('type') -in @('knex_motor_run', 'knex_motor_rotations')) {
            $motorName = Get-BlocklyField $block 'MOTOR' 'A'
            $motorIndex = [array]::IndexOf(@('A', 'B', 'C', 'D'), $motorName)
            if ($motorIndex -lt 0) { throw 'Motor port must be A, B, C, or D.' }
            $requiredMotors[$motorIndex] = $true
        } elseif ($block.GetAttribute('type') -eq 'knex_motor_pair') {
            $firstMotor = Get-BlocklyField $block 'MOTOR1' 'A'
            $secondMotor = Get-BlocklyField $block 'MOTOR2' 'D'
            if ($firstMotor -eq $secondMotor) { throw 'A coordinated motor command must use two different motor ports.' }
            foreach ($motorName in @($firstMotor, $secondMotor)) {
                $motorIndex = [array]::IndexOf(@('A', 'B', 'C', 'D'), $motorName)
                if ($motorIndex -lt 0) { throw 'Motor ports must be A, B, C, or D.' }
                $requiredMotors[$motorIndex] = $true
            }
        } elseif ($block.GetAttribute('type') -eq 'knex_stop_motors') {
            $motorTarget = Get-BlocklyField $block 'MOTOR' 'all'
            if ($motorTarget -in @('A', 'B', 'C', 'D')) {
                $requiredMotors[[array]::IndexOf(@('A', 'B', 'C', 'D'), $motorTarget)] = $true
            } elseif ($motorTarget -ne 'all') {
                throw 'Stop motor target must be all, A, B, C, or D.'
            }
        } elseif ($block.GetAttribute('type') -eq 'knex_output_value') {
            $outputText = Get-BlocklyField $block 'OUTPUT' '0'
            $outputIndex = 0
            if (-not [int]::TryParse($outputText, [ref]$outputIndex) -or $outputIndex -lt 0 -or $outputIndex -gt 1) {
                throw 'Output channel must be 0 or 1.'
            }
            $requiredOutputs[$outputIndex] = $true
        } elseif ($block.GetAttribute('type') -in @('knex_sensor_led', 'knex_sensor_gain')) {
            $portText = Get-BlocklyField $block 'PORT' '1'
            $sensorIndex = 0
            if (-not [int]::TryParse($portText, [ref]$sensorIndex) -or $sensorIndex -lt 1 -or $sensorIndex -gt 6) {
                throw 'Sensor port must be 1, 2, 3, 4, 5, or 6.'
            }
            if ($requiredSensors.ContainsKey($sensorIndex - 1) -and $requiredSensors[$sensorIndex - 1] -ne 2) {
                throw "Sensor port $sensorIndex cannot be configured as both distance and colour."
            }
            $requiredSensors[$sensorIndex - 1] = 2
        } elseif ($block.GetAttribute('type') -eq 'knex_if_sensor_distance') {
            $portText = Get-BlocklyField $block 'PORT' '1'
            $sensorIndex = 0
            if (-not [int]::TryParse($portText, [ref]$sensorIndex) -or $sensorIndex -lt 1 -or $sensorIndex -gt 6) {
                throw 'Distance sensor port must be from 1 to 6.'
            }
            if ($requiredSensors.ContainsKey($sensorIndex - 1) -and $requiredSensors[$sensorIndex - 1] -ne 1) {
                throw "Sensor port $sensorIndex cannot be configured as both distance and colour."
            }
            $requiredSensors[$sensorIndex - 1] = 1
        } elseif ($block.GetAttribute('type') -eq 'knex_if_boolean') {
            $condition = ConvertFrom-CompilerCondition (Get-BlocklyField $block 'CONDITION' '')
            foreach ($sensorRequirement in (Get-CompilerConditionSensorRequirements $condition)) {
                $sensorIndex = [int]$sensorRequirement.Port - 1
                if ($requiredSensors.ContainsKey($sensorIndex) -and $requiredSensors[$sensorIndex] -ne $sensorRequirement.SensorId) {
                    throw "Sensor port $($sensorRequirement.Port) is required as incompatible sensor types."
                }
                $requiredSensors[$sensorIndex] = [int]$sensorRequirement.SensorId
            }
        } elseif ($block.GetAttribute('type') -eq 'knex_while') {
            $condition = ConvertFrom-CompilerCondition (Get-BlocklyField $block 'CONDITION' '')
            foreach ($sensorRequirement in (Get-CompilerConditionSensorRequirements $condition)) {
                $sensorIndex = [int]$sensorRequirement.Port - 1
                if ($requiredSensors.ContainsKey($sensorIndex) -and $requiredSensors[$sensorIndex] -ne $sensorRequirement.SensorId) {
                    throw "Sensor port $($sensorRequirement.Port) is required as incompatible sensor types."
                }
                $requiredSensors[$sensorIndex] = [int]$sensorRequirement.SensorId
            }
        }
    }
    $requiredMotorIndices = @($requiredMotors.Keys | Sort-Object)
    foreach ($motorIndex in $requiredMotors.Keys) {
        $motorIds.SetValue([Enum]::ToObject($sensorIdType, 16), [int]$motorIndex)
    }
    foreach ($outputIndex in $requiredOutputs.Keys) {
        $outputIds.SetValue([Enum]::ToObject($sensorIdType, 32), [int]$outputIndex)
    }
    $sensorIds = [Array]::CreateInstance($sensorIdType, 7)
    $sensitivityType = $script:ControlAssembly.GetType('KNex_Control.Sensors+ColourSensitivity')
    $sensorSensitivities = [Array]::CreateInstance($sensitivityType, 6)
    $sensorLedStates = [bool[]]::new(6)
    foreach ($sensorIndex in $requiredSensors.Keys) {
        $sensorIds.SetValue([Enum]::ToObject($sensorIdType, [int]$requiredSensors[$sensorIndex]), [int]$sensorIndex)
    }
    Set-CompilerField $controlProgram 'm_anMotorIDs' $motorIds
    Set-CompilerField $controlProgram 'm_anSensorIDs' $sensorIds
    Set-CompilerField $controlProgram 'm_anOutputIDs' $outputIds
    Set-CompilerField $controlProgram 'm_anColourSensitivity' $sensorSensitivities
    Set-CompilerField $controlProgram 'm_abColourLEDOn' $sensorLedStates

    $types = @{
        Output = $script:ApplicationAssembly.GetType('Go.FlowChartItem_Output+OutputType')
        OutputValue = $script:ControlAssembly.GetType('KNex_Control.KNexConstants+OutputValue')
        MotorAction = $script:ControlAssembly.GetType('KNex_Control.KNexConstants+MotorAction')
    }
    $processType = $script:ApplicationAssembly.GetType('Go.FlowChartItem_Process+ProcessType')
    $contextTemplate = @{
        Types = $types
        ProcessType = $processType
        SensorIds = $sensorIds
        SensorIdType = $sensorIdType
        SensitivityType = $sensitivityType
        SensorSensitivities = $sensorSensitivities
        SensorLedStates = $sensorLedStates
        DecisionItemType = $script:ApplicationAssembly.GetType('Go.FlowChartItem_Decision')
        DecisionKindType = $script:ApplicationAssembly.GetType('Go.FlowChartItem_Decision+DecisionType')
        DecisionParametersType = $script:ApplicationAssembly.GetType('Go.FlowChartItem_Decision+FCDecisionParameters')
        CompareType = $script:ApplicationAssembly.GetType('Go.FlowChartItem_Decision+CompareType')
    }
    $startType = $script:ApplicationAssembly.GetType('Go.FlowChartItem_Start')
    $chartSpecifications = [Collections.Generic.List[object]]::new()
    $chartSpecifications.Add([pscustomobject]@{ Name = 'Untitled1'; IsProcedure = $false; Blocks = $blockList })
    foreach ($procedureChart in $procedureCharts) {
        $chartSpecifications.Add([pscustomobject]@{ Name = $procedureChart.Name; IsProcedure = $true; Blocks = $procedureChart.Blocks })
    }
    foreach ($chartSpecification in $chartSpecifications) {
        $flowChart = [Activator]::CreateInstance($script:ApplicationAssembly.GetType('Go.FlowChart'))
        $items = [Collections.ArrayList]::new()
        Set-CompilerField $flowChart 'm_alFCI' $items
        $flowCharts.Add($flowChart) | Out-Null
        $compileCharts.Add($flowChart)

        $itemsStart = [Activator]::CreateInstance($startType, @([Drawing.Point]::new(40, 10)))
        $startKind = if ($chartSpecification.IsProcedure) { 1 } else { 0 }
        $startParameters = [Activator]::CreateInstance(
            $script:ApplicationAssembly.GetType('Go.FlowChartItem_Start+FCStartParameters'),
            @([Enum]::ToObject($startType.GetNestedType('StartType', $script:CompilerFlags), $startKind), $chartSpecification.Name)
        )
        Set-CompilerField $itemsStart 'm_parameters' $startParameters
        $items.Add($itemsStart) | Out-Null

        $context = @{} + $contextTemplate
        $context.NextY = 40
        $context.Items = $items
        $lastBlock = $chartSpecification.Blocks[$chartSpecification.Blocks.Count - 1]
        $lastBlockType = $lastBlock.GetAttribute('type')
        $lastStopTarget = if ($lastBlockType -eq 'knex_stop_motors') { Get-BlocklyField $lastBlock 'MOTOR' 'all' } else { '' }
        $stop = New-CompilerStop ($context.NextY + 40)
        $items.Add($stop) | Out-Null
        $continuation = $stop
        if (-not $chartSpecification.IsProcedure) {
            $chartBlocks = Get-BlocklyAllBlocks $chartSpecification.Blocks
            $containsMotorRun = @($chartBlocks | Where-Object { $_.GetAttribute('type') -in @('knex_motor_run', 'knex_motor_rotations', 'knex_motor_pair') }).Count -gt 0
            if ($containsMotorRun -and $lastStopTarget -ne 'all') {
                $safeStop = New-CompilerStopMotors $types $context.NextY $requiredMotorIndices
                $safeStop.SetNextItem(0, $stop)
                $items.Add($safeStop) | Out-Null
                $continuation = $safeStop
            }
        }
        $entry = New-CompilerFlowchartChain $chartSpecification.Blocks $continuation $context
        $itemsStart.SetNextItem(0, $entry)
    }

    $compileType = $script:ApplicationAssembly.GetType('Go.CompileImage')
    $compileForType = $compileType.GetNestedType('CompileFor', $script:CompilerFlags)
    Set-CompilerStaticField 'm_nCompileFor' ([Enum]::Parse($compileForType, 'DownLoad'))
    Set-CompilerStaticField 'm_nThreadToFollow' 0
    Set-CompilerStaticField 'm_mapVariablesToNames' ([Activator]::CreateInstance($script:ApplicationAssembly.GetType('Go.Map_VariablesToNames')))
    Set-CompilerStaticField 'm_mapFlowChartItemIndexToItem' ([Activator]::CreateInstance($script:ApplicationAssembly.GetType('Go.Map_FlowChartItemIndexToItem')))
    $genericList = [Type]::GetType('System.Collections.Generic.List`1')
    $flowItemType = $script:ApplicationAssembly.GetType('Go.FlowChartItemBase')
    $dictionaryType = [Type]::GetType('System.Collections.Generic.Dictionary`2').MakeGenericType([int], [string])
    Set-CompilerStaticField 'm_dictMapSoundIDToSimSound' ([Activator]::CreateInstance($dictionaryType))
    Set-CompilerStaticField 'm_lfcibError' ([Activator]::CreateInstance($genericList.MakeGenericType($flowItemType)))
    $fixupType = $compileType.GetNestedType('FixupLink', $script:CompilerFlags)
    Set-CompilerStaticField 'm_lfixupStarts' ([Activator]::CreateInstance($genericList.MakeGenericType($fixupType)))
    Set-CompilerStaticField 'm_lfcibDecisionGotos' ([Activator]::CreateInstance($genericList.MakeGenericType($flowItemType)))
    Set-CompilerStaticField 'm_abControlProgram' ([byte[]]::new(32768))
    Set-CompilerStaticField 'm_abImages' ([byte[]]::new(32768))
    Set-CompilerStaticField 'm_abSound' ([byte[]]::new(131072))
    Set-CompilerStaticField 'm_nControlProgramUsableLength' 136
    Set-CompilerStaticField 'm_strErrorMessage' ''
    $script:ApplicationAssembly.GetType('Go.DS').GetField('m_cpEditing', $script:CompilerFlags).SetValue($null, $controlProgram)

    $stages = @(
        'Compile_CreateFlowchartItemMap', 'Compile_CreateVariableMap',
        'Compile_CheckUsedVariablesHaveAssignments', 'Compile_ImageItems',
        'Compile_SoundItems', 'Compile_AddSensorRequirements', 'Compile_AddDate',
        'Compile_AddCPName', 'Compile_Pass1', 'Compile_Pass2', 'Compile_LinkPass',
        'Compile_AddChecksum_ControlProgram'
    )
    foreach ($stage in $stages) {
        $method = $compileType.GetMethod($stage, $script:CompilerFlags)
        try {
            if ($stage -eq 'Compile_Pass1') {
                foreach ($chart in $compileCharts) { $method.Invoke($null, @($controlProgram, $chart)) | Out-Null }
            } elseif ($method.GetParameters().Count -eq 0) {
                $method.Invoke($null, @()) | Out-Null
            } else {
                $method.Invoke($null, @($controlProgram)) | Out-Null
            }
        } catch {
            throw "Native compiler stage '$stage' failed: $($_.Exception.InnerException)"
        }
        $errorMessage = Get-CompilerStaticField 'm_strErrorMessage'
        if ($errorMessage) { throw "Native compiler stage '$stage' failed: $errorMessage" }
    }

    $controlBytes = [byte[]](Get-CompilerStaticField 'm_abControlProgram')
    for ($motorIndex = 0; $motorIndex -lt 4; $motorIndex++) {
        $controlBytes[40 + $motorIndex] = if ($requiredMotors.ContainsKey($motorIndex)) { 16 } else { 0 }
    }
    foreach ($sensorIndex in $requiredSensors.Keys) {
        $sensorIndexInt = [int]$sensorIndex
        $controlBytes[32 + $sensorIndexInt] = [byte]$requiredSensors[$sensorIndex]
        $gainValue = [int]([Enum]::ToObject($sensitivityType, $sensorSensitivities.GetValue($sensorIndexInt)))
        $gainByte = switch ($gainValue) {
            0 { 0 }
            1 { 1 }
            2 { 2 }
            default { 0 }
        }
        if ($sensorLedStates[$sensorIndexInt]) { $gainByte = [int]($gainByte -bor 128) }
        $controlBytes[56 + $sensorIndexInt] = [byte]$gainByte
    }
    Set-CompilerStaticField 'm_abControlProgram' $controlBytes
    $checksum = 0
    foreach ($byteValue in $controlBytes) { $checksum += [int]$byteValue }
    Set-CompilerStaticField 'm_nControlProgramChecksum' $checksum

    $imageBytes = [byte[]](Get-CompilerStaticField 'm_abImages')
    $soundBytes = [byte[]](Get-CompilerStaticField 'm_abSound')
    $sensorRequirements = @(
        foreach ($sensorIndex in ($requiredSensors.Keys | Sort-Object)) {
            $sensorId = [int]$requiredSensors[$sensorIndex]
            $sensorType = switch ($sensorId) {
                1 { 'distance' }
                2 { 'colour-light' }
                3 { 'push-button' }
                default { throw "Unsupported required sensor ID '$sensorId' on port $([int]$sensorIndex + 1)." }
            }
            $sensorUnits = if ($sensorId -eq 1) { 'mm' } else { $null }
            [ordered]@{
                port = [int]$sensorIndex + 1
                sensorId = $sensorId
                type = $sensorType
                units = $sensorUnits
            }
        }
    )
    $manifest = @{
        name = $safeName
        compiler = 'official'
        controlProgram = [Convert]::ToBase64String($controlBytes)
        controlProgramLength = [int](Get-CompilerStaticField 'm_nControlProgramUsableLength')
        imageArea = [Convert]::ToBase64String($imageBytes)
        imageLength = [int](Get-CompilerStaticField 'm_nImagesUsableLength')
        supportedBlocks = @(
            'knex_motor_run', 'knex_motor_rotations', 'knex_motor_pair', 'knex_wait',
            'knex_variable_set', 'knex_procedure_call', 'knex_procedure_def',
            'knex_stop_motors', 'knex_output_value', 'knex_sensor_led', 'knex_sensor_gain',
            'knex_display_text', 'knex_display_clear', 'knex_repeat', 'knex_while',
            'knex_if_sensor_distance', 'knex_if_variable', 'knex_if_boolean'
        )
        motorPorts = @($requiredMotorIndices | ForEach-Object { [string][char](65 + [int]$_) })
        outputChannels = @($requiredOutputs.Keys | Sort-Object | ForEach-Object { [int]$_ })
        sensorPorts = @($requiredSensors.Keys | Sort-Object | ForEach-Object { [int]$_ + 1 })
        sensorRequirements = $sensorRequirements
    }
    $soundLength = [int](Get-CompilerStaticField 'm_nSoundUsableLength')
    if ($soundLength -gt 0) {
        $manifest.soundArea = [Convert]::ToBase64String($soundBytes)
        $manifest.soundLength = $soundLength
        $manifest.soundChecksum = [int](Get-CompilerStaticField 'm_nSoundChecksum')
    }
    return $manifest
}
