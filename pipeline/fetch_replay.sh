#!/usr/bin/env bash
# Keep ~1.5GB of raw archives outside the site. Run build_replay.mjs after this.
set -euo pipefail
cd "${1:?Provide an existing scratch directory outside public/}"
for date in 2024_07_15 2024_07_16 2024_12_21 2024_12_22; do
  if [[ ! -s $date.zip ]]; then
    curl --retry 3 -fsSL "https://coast.noaa.gov/htdata/CMSP/AISDataHandler/2024/AIS_$date.zip" -o "$date.zip"
  fi
  unzip -p "$date.zip" | LC_ALL=C awk -F, 'NR==1 || ($3>42.00 && $3<42.06 && $4>-70.2 && $4< -70.13)' > "$date.csv"
done
for period in 20240715 20241221; do
  month=$((10#${period:4:2}))
  day=${period:6:2}
  curl --retry 3 -fsSL "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?begin_date=$period&end_date=$((period+1))&station=8446121&product=predictions&datum=MLLW&time_zone=gmt&units=english&format=json" -o "predictions$period"
  curl --retry 3 -fsSL "https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=PVC&data=tmpf&data=drct&data=sknt&data=skyc1&year1=2024&month1=$month&day1=$day&year2=2024&month2=$month&day2=$((day+2))&tz=Etc%2FUTC&format=onlycomma&latlon=no&elev=no&missing=M&trace=T&direct=no&report_type=3" -o "wx$month"
done
curl --retry 3 -fsSL 'https://services1.arcgis.com/7iJyYTjCtKsZS1LR/arcgis/rest/services/MA_Shoreline_Change_Project__2018_Update__WFL1/FeatureServer/12/query?objectIds=66,67,124,130,182,187&outFields=FID,Region,Year_&outSR=2249&geometryPrecision=2&f=json' -o shore
