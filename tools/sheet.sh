#!/bin/sh
# tools/sheet.sh out.jpg a.jpg b.jpg c.jpg d.jpg -> 2x2 contact sheet
o=$1; shift; ffmpeg -v error -y -i "$1" -i "$2" -i "$3" -i "$4" -filter_complex "[0][1]hstack[a];[2][3]hstack[b];[a][b]vstack,scale=2000:-1" -q:v 3 "$o"
