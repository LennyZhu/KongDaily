const { createHash } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');

const packagePath = require.resolve('react-native-maps/package.json');
const packageDirectory = dirname(packagePath);
const { version } = require(packagePath);
if (version !== '1.29.11') {
  throw new Error(`Recheck the Maps privacy manifest patch for react-native-maps@${version}.`);
}

const manifest = readFileSync(join(packageDirectory, 'ios', 'PrivacyInfo.xcprivacy'));
const manifestHash = createHash('sha256').update(manifest).digest('hex');
if (manifestHash !== '05d0f3e830f40883cc0c8a8de19656c2c2be6c760043705096518dc86109be32') {
  throw new Error('The original react-native-maps privacy manifest changed. Recheck its declarations before building.');
}

const podspecPath = join(packageDirectory, 'react-native-maps.podspec');
const podspec = readFileSync(podspecPath, 'utf8');
const mapsSubspec = "  s.subspec 'Maps' do |ss|\n";
const resource = "    ss.resource_bundles = { 'ReactNativeMapsPrivacy' => ['ios/PrivacyInfo.xcprivacy'] }\n";
const start = podspec.indexOf(mapsSubspec);
const end = podspec.indexOf("  s.subspec 'Google' do |ss|", start);
if (start < 0 || end < 0 || podspec.indexOf(mapsSubspec, start + mapsSubspec.length) !== -1) {
  throw new Error('Could not identify the AirMaps subspec in react-native-maps.podspec.');
}

// Register the SDK's original plist as an AirMaps resource before CocoaPods resolves the spec.
const maps = podspec.slice(start, end);
if (maps.startsWith(mapsSubspec + resource)) {
  console.log('ReactNativeMapsPrivacy is already registered.');
} else {
  if (maps.includes('resource_bundles') || podspec.includes("'ReactNativeMapsPrivacy'")) {
    throw new Error('The AirMaps privacy resource configuration changed. Recheck the podspec before building.');
  }
  writeFileSync(podspecPath, podspec.replace(mapsSubspec, mapsSubspec + resource));
  console.log('Registered the original AirMaps privacy manifest as ReactNativeMapsPrivacy.bundle.');
}
