#!/usr/bin/env bash
# PROTOTYPE: run the B3/B4 measurement suite against the app at $URL, labelled $LABEL.
set -u
cd "$(dirname "$0")"
URL=${URL:-http://localhost:8091}; LABEL=${LABEL:-baseline}; RUNS=${RUNS:-3}
node b3-load.mjs --url $URL --label $LABEL --runs $RUNS --mode widget --cpu 1
node b3-load.mjs --url $URL --label $LABEL --runs $RUNS --mode widget --cpu 4
node b4-join.mjs --url $URL --label $LABEL --runs $RUNS --scenario happy --cpu 1
node b4-join.mjs --url $URL --label $LABEL --runs $RUNS --scenario gate --cpu 1
node b4-join.mjs --url $URL --label $LABEL --runs $RUNS --scenario happy --cpu 4
echo SUITE-DONE
