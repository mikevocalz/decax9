// Dynamic Expo config: loads the static app.json (passed in as `config`) and
// injects the PICO Platform Service credentials into the @expo-pico/core
// plugin from env — matching the @expo-pico example app's variable names, so
// the App ID / Key stay out of the committed app.json.
//
// Set these in .env / .env.local (read at prebuild, NOT bundled into the
// client JS — the keys are secrets):
//   PICO_PLATFORM_APP_ID=<your PICO app id>
//   PICO_PLATFORM_APP_KEY=<your PICO app key>
// After setting them: npx expo prebuild --clean && npm run android:pico
module.exports = ({ config }) => {
  const i = config.plugins.findIndex(
    (p) => Array.isArray(p) && p[0] === '@expo-pico/core'
  );
  if (i >= 0) {
    config.plugins[i][1] = {
      ...config.plugins[i][1],
      // TOP-LEVEL picoAppId — the manifest writer reads THIS (not
      // platformService.picoAppId) to emit <meta-data pvr.app.id>. Without it
      // every PPS call fails with error 100008 "appkey is empty".
      picoAppId: process.env.PICO_APP_ID ?? '',
      platformService: {
        picoAppId: process.env.PICO_PLATFORM_APP_ID,
        picoAppKey: process.env.PICO_PLATFORM_APP_KEY,
        picoMerchantId: process.env.PICO_MERCHANT_ID,
        picoPayKey: process.env.PICO_PAY_KEY,
        foreign: {
          picoAppId: process.env.PICO_PLATFORM_APP_ID_FOREIGN,
          picoAppKey: process.env.PICO_PLATFORM_APP_KEY_FOREIGN,
        },
      },
    };
  }
  return config;
};
