#!/bin/sh
for b in h149.n z27.n b148.o; do ./ans.sh $b $1; done; n=$(echo $1 | tr / _)
echo "$1 $(sed -n 2p $1 | cut -c1-170)
     H $(cat out/h149.n/$n)
     M $(cat out/z27.n/$n)
     T $(cat out/b148.o/$n)"
