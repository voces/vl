# rej.sh <wasm> <outdir> : what a compiler says of each refused program whose message differed
cd /home/user/vl; . /tmp/env.sh; mkdir -p $2/out; export W=$1 D=$2
awk -F'\t' '$2 ~ /^other /{print $1}' /tmp/c6/m0.tsv | grep '\.vl$' | xargs -P4 -n1 bash -c 'f=tests/cases/$0; VL_CORE=new timeout 60 vl check --concise --compiler $W $f > $D/out/tests__cases__${0//\//__}.err 2>&1'
