param(
    [switch]$Apply
)

$ErrorActionPreference = "Stop"

# Load DB credentials from backend/.env
$envMap = @{}
Get-Content "backend/.env" | ForEach-Object {
    if ($_ -match '^\s*([^#=]+?)\s*=\s*(.*)$') {
        $envMap[$matches[1]] = $matches[2].Trim()
    }
}

$jdbc = $envMap["SUPABASE_DB_URL"]
$pgUri = $jdbc -replace '^jdbc:', ''
$uriObj = [System.Uri]$pgUri
$dbHost = $uriObj.Host
$dbPort = $uriObj.Port
$dbName = $uriObj.AbsolutePath.TrimStart('/')
$dbUser = $envMap["SUPABASE_DB_USER"]
$env:PGPASSWORD = $envMap["SUPABASE_DB_PASSWORD"]

# 1. Back up database before any migration
if (-not (Test-Path "backups")) {
    New-Item -ItemType Directory -Path "backups" | Out-Null
}
$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$backupFile = "backups/lendly_backup_$timestamp.sql"
Write-Output "Creating pg_dump backup at $backupFile..."
pg_dump -h $dbHost -p $dbPort -U $dbUser -d $dbName --schema=public -f $backupFile
if ($LASTEXITCODE -ne 0) {
    throw "pg_dump failed. Aborting."
}
Write-Output "Backup created successfully."

# 2. Query existing distinct plain-text locations
$rawLocations = psql -h $dbHost -p $dbPort -U $dbUser -d $dbName -t -A -c `
    "SELECT DISTINCT TRIM(location) FROM (SELECT location FROM public.users WHERE location IS NOT NULL UNION SELECT location FROM public.items WHERE location IS NOT NULL) t WHERE TRIM(location) <> '' ORDER BY 1;"

$mappings = @()
foreach ($loc in $rawLocations) {
    $cleanLoc = $loc.Trim()
    if (-not $cleanLoc) { continue }

    $encoded = [System.Uri]::EscapeDataString($cleanLoc)
    $url = "https://nominatim.openstreetmap.org/search?q=$encoded&countrycodes=in&format=jsonv2&addressdetails=1&limit=1&featuretype=city"
    Start-Sleep -Milliseconds 1100
    $resp = Invoke-RestMethod -Uri $url -Headers @{ "User-Agent" = "Lendly-Migration/1.0" }

    if ($resp -and $resp.Count -gt 0) {
        $hit = $resp[0]
        $addr = $hit.address
        $city = if ($addr.city) { $addr.city } elseif ($addr.town) { $addr.town } elseif ($addr.village) { $addr.village } else { $hit.name }
        $state = if ($addr.state) { $addr.state } else { "" }
        $country = if ($addr.country) { $addr.country } else { "" }
        $display = (@($city, $state, $country) | Where-Object { $_ -and $_.Trim() -ne "" } | Select-Object -Unique) -join ", "

        $userCount = psql -h $dbHost -p $dbPort -U $dbUser -d $dbName -t -A -c "SELECT count(*) FROM public.users WHERE TRIM(LOWER(location)) = LOWER('$($cleanLoc.Replace("'", "''"))');"
        $itemCount = psql -h $dbHost -p $dbPort -U $dbUser -d $dbName -t -A -c "SELECT count(*) FROM public.items WHERE TRIM(LOWER(location)) = LOWER('$($cleanLoc.Replace("'", "''"))');"

        $mappings += [PSCustomObject]@{
            OldLocation = $cleanLoc
            PlaceId     = [string]$hit.place_id
            City        = $city
            State       = $state
            Country     = $country
            Latitude    = [double]$hit.lat
            Longitude   = [double]$hit.lon
            Display     = $display
            UsersRows   = [int]$userCount
            ItemsRows   = [int]$itemCount
        }
    } else {
        Write-Warning "No Nominatim match found for '$cleanLoc'"
    }
}

Write-Output "`n=== DRY-RUN CITY MIGRATION MAPPING ==="
$mappings | Format-Table -AutoSize

if (-not $Apply) {
    Write-Output "DRY-RUN ONLY: No schema or row changes were applied. Run with -Apply after approval."
    exit 0
}

Write-Output "Applying schema migration..."
psql -h $dbHost -p $dbPort -U $dbUser -d $dbName -f "backend/src/main/resources/db/migration_city_places.sql"
if ($LASTEXITCODE -ne 0) { throw "Schema migration failed." }

foreach ($m in $mappings) {
    $escOld = $m.OldLocation.Replace("'", "''")
    $escPid = $m.PlaceId.Replace("'", "''")
    $escCity = $m.City.Replace("'", "''")
    $escState = $m.State.Replace("'", "''")
    $escCountry = $m.Country.Replace("'", "''")
    $escDisp = $m.Display.Replace("'", "''")

    $sql = @"
UPDATE public.users
SET place_id = '$escPid', city = '$escCity', state = '$escState', country = '$escCountry',
    latitude = $($m.Latitude), longitude = $($m.Longitude), location = '$escDisp'
WHERE TRIM(LOWER(location)) = LOWER('$escOld');

UPDATE public.items
SET place_id = '$escPid', city = '$escCity', state = '$escState', country = '$escCountry',
    latitude = $($m.Latitude), longitude = $($m.Longitude), location = '$escDisp'
WHERE TRIM(LOWER(location)) = LOWER('$escOld');
"@
    psql -h $dbHost -p $dbPort -U $dbUser -d $dbName -c $sql
    if ($LASTEXITCODE -ne 0) { throw "Row update failed for $($m.OldLocation)." }
}

Write-Output "City migration applied successfully (legacy location column kept)."
