param name string
param location string
param sku string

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

output name string = site.name
output url string = 'https://${site.properties.defaultHostname}'
