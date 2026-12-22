// Everything Agora needs on Azure: a resource group with one Static Web App.
// infra/deploy.ps1 deploys this and connects it to GitHub.
targetScope = 'subscription'

@description('Resource group to create.')
param resourceGroupName string = 'Agora'

@description('Name of the Static Web App.')
param staticWebAppName string = 'agora'

@description('Azure region. The site itself is served from locations worldwide.')
@allowed([
  'centralus'
  'eastasia'
  'eastus2'
  'westeurope'
  'westus2'
])
param location string = 'westeurope'

@description('Static Web Apps plan.')
@allowed([
  'Free'
  'Standard'
])
param sku string = 'Free'

resource group 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: resourceGroupName
  location: location
}

module site 'static-site.bicep' = {
  name: 'agora-static-site'
  scope: group
  params: {
    name: staticWebAppName
    location: location
    sku: sku
  }
}

output resourceGroupName string = group.name
output staticWebAppName string = site.outputs.name
output url string = site.outputs.url
