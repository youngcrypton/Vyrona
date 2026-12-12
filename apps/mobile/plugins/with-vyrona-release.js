const { withAndroidManifest, withGradleProperties } = require('@expo/config-plugins')

/**
 * Vyrona Release Hardening Config Plugin:
 * 1. Enforces HTTPS-only network policy (android:usesCleartextTraffic="false")
 * 2. Targets lean arm64-v8a architecture for Solana Seeker & dApp Store APK
 */
module.exports = function withVyronaRelease(config) {
  // expo-image-picker with microphonePermission: false appends RECORD_AUDIO to
  // config.android.blockedPermissions, which Expo's manifest finalizer turns into
  // tools:node="remove" (overriding expo-audio). Strip RECORD_AUDIO from
  // blockedPermissions while keeping SYSTEM_ALERT_WINDOW blocked.
  if (Array.isArray(config.android?.blockedPermissions)) {
    config.android.blockedPermissions = config.android.blockedPermissions.filter(
      (p) => p !== 'android.permission.RECORD_AUDIO',
    )
  }

  config = withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application?.[0]
    if (app && app.$) {
      app.$['android:usesCleartextTraffic'] = 'false'
    }

    const perms = mod.modResults.manifest['uses-permission'] ?? []
    const normalized = []
    let sawRecordAudio = false
    for (const entry of perms) {
      const name = entry?.$?.['android:name']
      if (name === 'android.permission.RECORD_AUDIO') {
        if (!sawRecordAudio) {
          sawRecordAudio = true
          normalized.push({ $: { 'android:name': 'android.permission.RECORD_AUDIO' } })
        }
        continue
      }
      normalized.push(entry)
    }
    if (!sawRecordAudio) {
      normalized.push({ $: { 'android:name': 'android.permission.RECORD_AUDIO' } })
    }
    mod.modResults.manifest['uses-permission'] = normalized

    return mod
  })

  config = withGradleProperties(config, (mod) => {
    const props = mod.modResults.filter(
      (item) => !(item.type === 'property' && item.key === 'reactNativeArchitectures'),
    )
    props.push({
      type: 'property',
      key: 'reactNativeArchitectures',
      value: 'arm64-v8a',
    })
    mod.modResults = props
    return mod
  })

  return config
}
