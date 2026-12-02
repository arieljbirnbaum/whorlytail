#!/bin/bash
# usage: ./build.sh [name ...]   (default: all src/*.tex) -> rendered/<name>.{pdf,svg,png}
cd "$(dirname "$0")"
T=tectonic
names=("$@"); [ ${#names[@]} -eq 0 ] && names=($(ls src/*.tex | xargs -n1 basename | sed 's/\.tex$//'))
for n in "${names[@]}"; do
  $T -X compile --outdir rendered src/$n.tex 2>&1 | grep -E "^(error|warning)|Overfull|!" | head -20
  pdftocairo -svg rendered/$n.pdf rendered/$n.svg
  pdftoppm -r 200 -png -singlefile rendered/$n.pdf rendered/$n
  rm rendered/$n.pdf
  echo "built $n"
done
