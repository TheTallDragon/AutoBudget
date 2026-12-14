// Adds a release signing config to the generated android/app/build.gradle.
// The keystore and passwords come from environment variables at build time,
// so every GitHub Actions build is signed with the same key and updates can
// be installed over the old version. Without the variables it falls back to
// the debug key, which is fine for local development builds.
const { withAppBuildGradle } = require('@expo/config-plugins');

const RELEASE_SIGNING_CONFIG = `
        release {
            if (System.getenv("ANDROID_KEYSTORE_PATH")) {
                storeFile file(System.getenv("ANDROID_KEYSTORE_PATH"))
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }`;

const RELEASE_SIGNING_LINE =
  'signingConfig (System.getenv("ANDROID_KEYSTORE_PATH") ? signingConfigs.release : signingConfigs.debug)';

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== 'groovy') {
      throw new Error('withReleaseSigning: expected a Groovy build.gradle file.');
    }
    let contents = cfg.modResults.contents;
    if (contents.includes('ANDROID_KEYSTORE_PATH')) {
      return cfg;
    }
    if (!/signingConfigs\s*\{/.test(contents)) {
      throw new Error('withReleaseSigning: signingConfigs block not found.');
    }
    contents = contents.replace(
      /signingConfigs\s*\{/,
      (match) => `${match}${RELEASE_SIGNING_CONFIG}`
    );

    // Find the release build type (after buildTypes) and swap only its signing config.
    const buildTypesAt = contents.indexOf('buildTypes');
    const releaseAt = buildTypesAt === -1 ? -1 : contents.indexOf('release', buildTypesAt);
    if (releaseAt === -1) {
      throw new Error('withReleaseSigning: release build type not found.');
    }
    const tail = contents.slice(releaseAt);
    const match = tail.match(/signingConfig\s+signingConfigs\.debug/);
    if (!match || match.index === undefined) {
      throw new Error('withReleaseSigning: release build signing config not found.');
    }
    const start = releaseAt + match.index;
    contents =
      contents.slice(0, start) + RELEASE_SIGNING_LINE + contents.slice(start + match[0].length);
    cfg.modResults.contents = contents;
    return cfg;
  });
};
