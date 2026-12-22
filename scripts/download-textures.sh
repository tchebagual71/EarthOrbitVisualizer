#!/usr/bin/env bash
# Rebuilds the Earth textures in public/textures/ from their sources:
# downloads the NASA Blue Marble JPEGs, then converts them to the WebP files
# the app loads (2048 px wide, plus a 512 px first-paint preview).
# Needs curl and cwebp (libwebp). The WebP files are committed, so this is
# only for regenerating them: bash scripts/download-textures.sh
set -e

OUT="public/textures"
DEST="$(mktemp -d)"
mkdir -p "$OUT"

echo "Downloading Earth textures..."

# 2K day texture (NASA Blue Marble)
curl -L -o "$DEST/earth-day.jpg" \
  "https://eoimages.gsfc.nasa.gov/images/imagerecords/74000/74167/world.200408.3x5400x2700.jpg" \
  --progress-bar

# 2K night lights (NASA Black Marble)
curl -L -o "$DEST/earth-night.jpg" \
  "https://eoimages.gsfc.nasa.gov/images/imagerecords/79000/79765/dnb_land_ocean_ice.2012.3600x1800.jpg" \
  --progress-bar

# Cloud layer
curl -L -o "$DEST/earth-clouds.jpg" \
  "https://eoimages.gsfc.nasa.gov/images/imagerecords/57000/57747/cloud_combined_2048.jpg" \
  --progress-bar

# Normal map (reuse a free one from three.js examples)
curl -L -o "$DEST/earth-normal.jpg" \
  "https://threejs.org/examples/textures/planets/earth_normal_2048.jpg" \
  --progress-bar

echo "Converting to WebP..."
cwebp -quiet -q 82 -resize 2048 1024 "$DEST/earth-day.jpg"    -o "$OUT/earth-day.webp"
cwebp -quiet -q 80 "$DEST/earth-night.jpg" -o "$OUT/earth-night.webp"
cwebp -quiet -q 78 -resize 2048 1024 "$DEST/earth-clouds.jpg" -o "$OUT/earth-clouds.webp"
cwebp -quiet -q 90 -resize 2048 1024 "$DEST/earth-normal.jpg" -o "$OUT/earth-normal.webp"
cwebp -quiet -q 70 -resize 512 256   "$DEST/earth-day.jpg"    -o "$OUT/earth-day-preview.webp"
rm -rf "$DEST"

echo "Done! Textures saved to $OUT/"
