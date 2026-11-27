#!/usr/bin/env bash
# Instala (sem root) o toolchain necessário para compilar o APK do 6point.
# Requisitos do Capacitor 8: Node 22+, JDK 21, Android SDK Platform 36, Build Tools 36.
set -euo pipefail

TOOLS_DIR="${TOOLS_DIR:-$HOME/android-toolchain}"
SDK_ROOT="${ANDROID_HOME:-$TOOLS_DIR/android-sdk}"
JDK_DIR="$TOOLS_DIR/jdk21"

mkdir -p "$TOOLS_DIR"

if [ ! -x "$JDK_DIR/bin/java" ]; then
  echo "==> baixando JDK 21 (Temurin)"
  curl -fsSL -o "$TOOLS_DIR/jdk.tar.gz" \
    "https://api.adoptium.net/v3/binary/latest/21/ga/linux/x64/jdk/hotspot/normal/eclipse"
  mkdir -p "$JDK_DIR"
  tar xzf "$TOOLS_DIR/jdk.tar.gz" -C "$JDK_DIR" --strip-components=1
  rm -f "$TOOLS_DIR/jdk.tar.gz"
fi
export JAVA_HOME="$JDK_DIR"
export PATH="$JAVA_HOME/bin:$PATH"

if [ ! -x "$SDK_ROOT/cmdline-tools/latest/bin/sdkmanager" ]; then
  echo "==> baixando Android command-line tools"
  curl -fsSL -o "$TOOLS_DIR/cmdline-tools.zip" \
    "https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip"
  rm -rf "$TOOLS_DIR/cmdline-tools-unpack" "$SDK_ROOT/cmdline-tools/latest"
  mkdir -p "$TOOLS_DIR/cmdline-tools-unpack" "$SDK_ROOT/cmdline-tools"
  unzip -q "$TOOLS_DIR/cmdline-tools.zip" -d "$TOOLS_DIR/cmdline-tools-unpack"
  mv "$TOOLS_DIR/cmdline-tools-unpack/cmdline-tools" "$SDK_ROOT/cmdline-tools/latest"
  rm -rf "$TOOLS_DIR/cmdline-tools-unpack" "$TOOLS_DIR/cmdline-tools.zip"
fi

export ANDROID_HOME="$SDK_ROOT"
export ANDROID_SDK_ROOT="$SDK_ROOT"
export PATH="$SDK_ROOT/cmdline-tools/latest/bin:$SDK_ROOT/platform-tools:$PATH"

echo "==> aceitando licenças e instalando platform 36 / build-tools 36"
yes | sdkmanager --sdk_root="$SDK_ROOT" --licenses >/dev/null || true
sdkmanager --sdk_root="$SDK_ROOT" "platform-tools" "platforms;android-36" "build-tools;36.0.0"

echo "==> pronto"
java -version
ls "$SDK_ROOT/platforms"
