#!/usr/bin/env bash
# Maakt de Android- en iPhone-projectbestanden aan rond de code in lib/.
set -e
flutter create --platforms=android,ios --org nl.tvremote --project-name tv_afstandsbediening .
rm -rf test
flutter pub get
python3 scripts/prepare.py
dart run flutter_launcher_icons || echo "App-icoon overgeslagen"
