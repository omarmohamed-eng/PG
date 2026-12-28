#!/usr/bin/env bash
# صور الشاشات مصغرة جوه سجل التشغيل: SHOT <الاسم> <base64>
for f in shots/*.png; do
  [ -f "$f" ] || continue
  n=$(basename "$f" .png); o=$(mktemp).jpg
  if command -v sips > /dev/null; then sips -s format jpeg -s formatOptions 60 --resampleWidth 420 "$f" --out "$o" > /dev/null; else convert "$f" -resize 420x -quality 60 "$o"; fi
  echo "SHOT $n $(base64 < "$o" | tr -d '\n')"
done
