#!/bin/bash
set -eu
umask 077
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
tools=$BUILD_TOOLS
jar=$ANDROID_JAR
sha=${SOURCE_SHA:-$(git rev-parse HEAD)}
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
sed "s/1.0-rc5/1.0-rc5+$sha/" clients/android/AndroidManifest.xml > "$out/AndroidManifest.xml"
"$tools/aapt2" compile --dir clients/android/res -o "$out/res.zip"
"$tools/aapt2" link -I "$jar" --manifest "$out/AndroidManifest.xml" --java "$out" -o "$out/app.apk" "$out/res.zip"
java -jar "$ECJ" -proc:none -1.8 -bootclasspath "$jar:$tools/core-lambda-stubs.jar" -d "$out/classes" clients/android/*.java "$out/ir/milad/portal/companion/R.java"
"$tools/d8" --min-api 26 --lib "$jar" --output "$out" $(find "$out/classes" -name '*.class')
(cd "$out" && zip -q app.apk classes.dex)
"$tools/zipalign" -f 4 "$out/app.apk" "$out/aligned.apk"
export APK_PASS=$(openssl rand -hex 20)
keytool -genkeypair -keystore "$out/test.p12" -alias rc -keyalg RSA -keysize 3072 -validity 365 -storepass:env APK_PASS -dname 'CN=Milad RC local test'
"$tools/apksigner" sign --ks "$out/test.p12" --ks-pass env:APK_PASS --out "$1" "$out/aligned.apk"
"$tools/apksigner" verify --verbose "$1"
