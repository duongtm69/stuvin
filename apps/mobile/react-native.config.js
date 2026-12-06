/* eslint-disable @typescript-eslint/no-require-imports, no-undef */
const path = require('node:path')

module.exports = {
  dependencies: {
    // Load Expo's native config from its real pnpm path so its dependencies resolve.
    expo: {
      root: path.dirname(require.resolve('expo/package.json')),
    },
  },
}
