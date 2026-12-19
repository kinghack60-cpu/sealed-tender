#!/usr/bin/env bash
# Joins the recorded browser segments into one video with ffmpeg.
set -euo pipefail
cd "$(dirname "$0")/../docs/video"
ls segment-*.webm | sort -V > list.txt
: > concat.txt
while read -r f; do echo "file '$f'" >> concat.txt; done < list.txt
ffmpeg -y -f concat -safe 0 -i concat.txt -c:v libx264 -preset medium -crf 23 -pix_fmt yuv420p \
  -movflags +faststart ../demo.mp4
echo "wrote docs/demo.mp4"
