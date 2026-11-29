param(
  [Parameter(Mandatory)] [string]$SdkLauncher,
  [string]$SdkJar,
  [ValidateSet('InvoiceFile','Hash')] [string]$PreviousArgument = 'InvoiceFile'
)
$ErrorActionPreference = 'Stop'
$launcher = (Resolve-Path -LiteralPath $SdkLauncher).Path
$jar = if ($SdkJar) { (Resolve-Path -LiteralPath $SdkJar).Path }
$baseArguments = @()
if ($jar) {
  $jarVersion = [regex]::Match((Split-Path -Leaf $jar),'^cli-(\d+\.\d+\.\d+)-').Groups[1].Value
  if (!$jarVersion) { throw 'Could not identify SDK version from its CLI JAR filename.' }
  $baseArguments = @('-Dfile.encoding=UTF-8','-jar',$jar,'--globalVersion',$jarVersion)
}
$directory = (Resolve-Path -LiteralPath "$PSScriptRoot/../.tmp/zatca-issuance").Path
$entries = ConvertFrom-Json -InputObject (Get-Content -LiteralPath "$directory/chain.json" -Raw)
if ($entries.Count -ne 2) { throw 'Two consecutive issued XML files are required.' }

function Invoke-Sdk {
  param([string]$LogName, [string[]]$Arguments)
  $ErrorActionPreference = 'Continue'
  $lines = @(& $launcher @baseArguments @Arguments 2>&1 | ForEach-Object { $_.ToString() })
  $code = $LASTEXITCODE
  $lines | Set-Content -LiteralPath "$directory/$LogName.log" -Encoding utf8
  return @{ Output = ($lines -join [Environment]::NewLine); ExitCode = $code }
}

$summary = @()
$computedPrevious = $null
$originalConfig = $env:SDK_CONFIG
if ($jar -and !$originalConfig) { throw 'Set SDK_CONFIG to the relocated local SDK configuration.' }
Push-Location -LiteralPath (Split-Path -Parent $(if ($jar) { $jar } else { $launcher }))
try {
  $version = Invoke-Sdk -LogName 'sdk-version' -Arguments $(if ($jar) { @('-help') } else { @('-v') })
  if (($jar -and $version.Output -notmatch ('SDK ' + [regex]::Escape($jarVersion))) -or
      (!$jar -and $version.ExitCode -ne 0)) { throw 'SDK version could not be verified. Review sdk-version.log.' }
  for ($i = 0; $i -lt $entries.Count; $i++) {
    $entry = $entries[$i]
    $xml = Join-Path $directory $entry.filename
    $originalFileHash = (Get-FileHash -LiteralPath $xml -Algorithm SHA256).Hash
    $validationArgs = if ($jar) { @('-validate','-invoice',$xml) } else { @('validatexml','-f',$xml) }
    if ($jar -and $i -gt 0) {
      if (!$computedPrevious) { throw 'The SDK did not produce a hash for the preceding invoice.' }
      $contextDir = (New-Item -ItemType Directory -Path (Join-Path (Split-Path -Parent $originalConfig) 'audit-context') -Force).FullName
      $context = ConvertFrom-Json -InputObject (Get-Content -LiteralPath $originalConfig -Raw)
      $context.pihPath = Join-Path $contextDir 'expected-pih.txt'
      [IO.File]::WriteAllText($context.pihPath,$computedPrevious)
      $env:SDK_CONFIG = Join-Path $contextDir 'config.json'
      [IO.File]::WriteAllText($env:SDK_CONFIG,($context | ConvertTo-Json -Depth 10))
    }
    if ($i -gt 0 -and !$jar) {
      $previous = if ($PreviousArgument -eq 'Hash') { $entries[$i-1].invoice_hash } else {
        Join-Path $directory $entries[$i-1].filename
      }
      $validationArgs += @('-p',$previous)
    }
    $validation = Invoke-Sdk -LogName "sdk-validation-$($entry.icv)" -Arguments $validationArgs
    $hashArgs = if ($jar) { @('-generateHash','-invoice',$xml) } else { @('generatehash','-f',$xml) }
    $hash = Invoke-Sdk -LogName "sdk-hash-$($entry.icv)" -Arguments $hashArgs
    if ((Get-FileHash -LiteralPath $xml -Algorithm SHA256).Hash -ne $originalFileHash) {
      throw "SDK modified issued input $($entry.filename)."
    }
    $digest = [regex]::Matches($hash.Output,'(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{43}=(?![A-Za-z0-9+/=])')
    $matches = $hash.ExitCode -eq 0 -and $digest.Count -gt 0 -and $digest[$digest.Count-1].Value -ceq $entry.invoice_hash
    [xml]$invoiceXml = Get-Content -LiteralPath $xml -Raw -Encoding UTF8
    $ns = [System.Xml.XmlNamespaceManager]::new($invoiceXml.NameTable)
    $ns.AddNamespace('cac','urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2')
    $ns.AddNamespace('cbc','urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2')
    $pih = $invoiceXml.SelectSingleNode("/*/cac:AdditionalDocumentReference[cbc:ID='PIH']/cac:Attachment/cbc:EmbeddedDocumentBinaryObject",$ns).InnerText
    $pihMatches = $pih -ceq $entry.pih -and ($i -eq 0 -or $pih -ceq $computedPrevious)
    $computedPrevious = if ($digest.Count -gt 0) { $digest[$digest.Count-1].Value }
    $summary += [pscustomobject]@{
      file=$entry.filename; validationExitCode=$validation.ExitCode; hashExitCode=$hash.ExitCode;
      hashMatches=$matches; pihMatches=$pihMatches; sdkHash=$computedPrevious;
      validationPassed=($validation.ExitCode -eq 0 -and (!$jar -or $validation.Output -match 'GLOBAL VALIDATION RESULT\s*=\s*PASSED'));
      codes=@([regex]::Matches($validation.Output,'CODE\s*:\s*([^,\s]+)') | ForEach-Object { $_.Groups[1].Value });
      validationLog="sdk-validation-$($entry.icv).log"
    }
  }
} finally {
  $env:SDK_CONFIG = $originalConfig
  Pop-Location
}
$summary | ConvertTo-Json | Set-Content -LiteralPath "$directory/sdk-summary.json" -Encoding utf8
$summary | Format-Table file,validationPassed,hashMatches,pihMatches,codes
if ($summary.Where({ -not $_.validationPassed -or -not $_.hashMatches -or -not $_.pihMatches }).Count) { exit 1 }
