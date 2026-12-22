param name string
param location string
param sku string
param dnsZoneName string
param subdomain string
param dnsZoneResourceGroup string

var hasDomain = !empty(dnsZoneResourceGroup)

// Not linked to the repository here: .github/workflows/ci.yml builds the app
// and uploads it with the deployment token. The token is left out of the
// outputs because Azure keeps outputs readable in the deployment history.
resource site 'Microsoft.Web/staticSites@2023-12-01' = {
  name: name
  location: location
  sku: {
    name: sku
    tier: sku
  }
  properties: {
    allowConfigFileUpdates: true // public/staticwebapp.config.json
    stagingEnvironmentPolicy: 'Enabled' // pull request previews
  }
}

// Points the domain at the site. A rebuilt site gets a new azurestaticapps.net
// address, so the record has to follow it.
module dnsRecord 'dns-record.bicep' = if (hasDomain) {
  name: 'agora-dns-record'
  scope: resourceGroup(dnsZoneResourceGroup)
  params: {
    zoneName: dnsZoneName
    recordName: subdomain
    target: site.properties.defaultHostname
  }
}

// Azure checks the record before accepting the domain, then issues the
// HTTPS certificate itself.
resource customDomain 'Microsoft.Web/staticSites/customDomains@2023-12-01' = if (hasDomain) {
  parent: site
  name: '${subdomain}.${dnsZoneName}'
  properties: {
    validationMethod: 'cname-delegation'
  }
  dependsOn: [
    dnsRecord
  ]
}

output name string = site.name
output url string = hasDomain ? 'https://${subdomain}.${dnsZoneName}' : 'https://${site.properties.defaultHostname}'
