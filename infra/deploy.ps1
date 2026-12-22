<#
.SYNOPSIS
Creates Agora's Azure resources and lets GitHub deploy to them.

.DESCRIPTION
1. Creates the resource group and Static Web App described in main.bicep, and
   points the custom domain at it if the domain's DNS zone is in the subscription.
2. Saves the site's deployment token as the GitHub secret the workflow reads.
3. Re-runs the latest workflow run on main, which publishes the app.

Safe to run again: existing resources are updated, not duplicated.
Needs the Azure CLI (signed in with "az login") and, for steps 2 and 3, the
GitHub CLI (signed in with "gh auth login").

.EXAMPLE
./infra/deploy.ps1

.EXAMPLE
./infra/deploy.ps1 -Location eastus2 -SkipGitHub

.EXAMPLE
./infra/deploy.ps1 -SkipDomain
#>
[CmdletBinding()]
param(
    [string]$ResourceGroup = 'Agora',
    [string]$Name = 'agora',
    [ValidateSet('centralus', 'eastasia', 'eastus2', 'westeurope', 'westus2')]
    [string]$Location = 'westeurope',
    [ValidateSet('Free', 'Standard')]
    [string]$Sku = 'Free',
    # Azure subscription name or id. Defaults to the one "az account show" prints.
    [string]$Subscription,
    # Custom domain, one name below an Azure DNS zone. Its CNAME record is
    # created, or repointed if it exists.
    [ValidatePattern('^[^.]+\.[^.]+\.')]
    [string]$Domain = 'agora.sabutis.uk',
    [string]$Repo = 'gediminassabutis/agora',
    # Leave the domain and its DNS record alone.
    [switch]$SkipDomain,
    # Only create the Azure resources.
    [switch]$SkipGitHub
)

$ErrorActionPreference = 'Stop'
$secretName = 'AZURE_STATIC_WEB_APPS_API_TOKEN'

# PowerShell does not stop when a command line tool fails, so check each one.
function Assert-Success([string]$Message) {
    if ($LASTEXITCODE -ne 0) { throw $Message }
}

# Check everything up front, so a missing tool can't leave the job half done.
if (-not (Get-Command az -ErrorAction SilentlyContinue)) {
    throw 'Azure CLI not found. Install it from https://aka.ms/installazurecli'
}
if (-not $SkipGitHub) {
    if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
        throw 'GitHub CLI not found. Install it from https://cli.github.com, or use -SkipGitHub.'
    }
    gh auth status --hostname github.com | Out-Null
    Assert-Success 'Not signed in to GitHub. Run "gh auth login", or use -SkipGitHub.'
}

$accountArgs = @('account', 'show', '--output', 'json')
if ($Subscription) { $accountArgs += @('--subscription', $Subscription) }
$accountJson = az @accountArgs
Assert-Success 'No Azure subscription available. Run "az login" first.'
$account = ($accountJson | Out-String) | ConvertFrom-Json
Write-Host "Azure subscription: $($account.name)"

$subdomain, $dnsZone = $Domain -split '\.', 2
$dnsZoneGroup = ''
if (-not $SkipDomain) {
    $zonesJson = az network dns zone list --subscription $account.id --output json
    Assert-Success 'Could not list the DNS zones in this subscription.'
    $zone = (($zonesJson | Out-String) | ConvertFrom-Json) | Where-Object { $_.name -eq $dnsZone } | Select-Object -First 1
    if ($zone) {
        $dnsZoneGroup = $zone.resourceGroup
    }
    else {
        Write-Warning "No DNS zone '$dnsZone' in this subscription, so $Domain is left as it is."
    }
}

Write-Host "Creating resource group '$ResourceGroup' and Static Web App '$Name' in $Location..."
az provider register --namespace Microsoft.Web --subscription $account.id --wait
Assert-Success 'Could not enable Microsoft.Web on this subscription.'

$parameters = @(
    "resourceGroupName=$ResourceGroup", "staticWebAppName=$Name", "location=$Location", "sku=$Sku"
)
if ($dnsZoneGroup) {
    $parameters += @("dnsZoneResourceGroup=$dnsZoneGroup", "dnsZoneName=$dnsZone", "subdomain=$subdomain")
}
$outputsJson = az deployment sub create `
    --name agora `
    --subscription $account.id `
    --location $Location `
    --template-file (Join-Path $PSScriptRoot 'main.bicep') `
    --parameters $parameters `
    --query properties.outputs `
    --output json
Assert-Success 'The Azure deployment failed. See the error above. If it is about the custom domain, DNS may still be updating: wait an hour and run this again.'
$url = (($outputsJson | Out-String) | ConvertFrom-Json).url.value

if ($SkipGitHub) {
    Write-Host "Done. The site is at $url, but is empty until GitHub deploys to it."
    return
}

Write-Host "Saving the deployment token as $secretName in $Repo..."
$token = az staticwebapp secrets list `
    --name $Name `
    --resource-group $ResourceGroup `
    --subscription $account.id `
    --query properties.apiKey `
    --output tsv
Assert-Success 'Could not read the deployment token.'
if (-not $token) { throw 'Azure returned an empty deployment token.' }
# Piped rather than passed as an argument, so it never shows in a process list.
$token | gh secret set $secretName --repo $Repo
Assert-Success "Could not save the secret in $Repo."

$runId = gh run list --repo $Repo --workflow ci.yml --branch main --limit 1 --json databaseId --jq '.[].databaseId'
if ($LASTEXITCODE -eq 0 -and $runId) {
    gh run rerun $runId --repo $Repo
    if ($LASTEXITCODE -eq 0) {
        Write-Host "Done. The app will be live at $url in a few minutes."
        Write-Host "Progress: https://github.com/$Repo/actions/runs/$runId"
        return
    }
}
Write-Warning "Could not re-run the workflow. The app will be published to $url on the next push to main."
# That is not a failure, so don't exit with gh's error code.
$global:LASTEXITCODE = 0
