#!/bin/bash
# Builds out/Cooling.fmu from Cooling.mo with OpenModelica and the Modelica Buildings Library, in Docker.
# The libraries are kept in the Docker volume roottrace-modelica, so only the first build downloads them.
set -eu
cd "$(dirname "$0")"
mkdir -p out
cat > out/build.mos <<'MOS'
installPackage(Buildings, "14.0.0"); getErrorString();
loadModel(Buildings, {"14.0.0"}); getErrorString();
loadFile("/work/Cooling.mo"); getErrorString();
setCommandLineOptions("--fmiFlags=s:cvode"); getErrorString();
cd("/work/out"); buildModelFMU(Cooling, version="2.0", fmuType="cs", platforms={"static"}); getErrorString();
MOS
docker run --rm -v roottrace-modelica:/root/.openmodelica -v "$PWD":/work -w /work/out \
  openmodelica/openmodelica:v1.27.1-minimal bash -c "omc build.mos; chown -R $(id -u):$(id -g) /work/out"
test -s out/Cooling.fmu && echo "ok: plant/out/Cooling.fmu"
