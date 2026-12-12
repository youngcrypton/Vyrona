import Ionicons from '@expo/vector-icons/Ionicons'
import { Tabs } from 'expo-router'
import type { ComponentProps } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useVyronaTheme } from '@/theme/vyrona-theme'

type CustomTabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0]

type TabRouteName = 'index' | 'pulse' | 'profile'

function tabMeta(name: string): {
  label: string
  icon: keyof typeof Ionicons.glyphMap
  iconFocused: keyof typeof Ionicons.glyphMap
} {
  switch (name as TabRouteName) {
    case 'pulse':
      return { label: 'Pulse', icon: 'pulse-outline', iconFocused: 'pulse' }
    case 'profile':
      return { label: 'Profile', icon: 'person-circle-outline', iconFocused: 'person-circle' }
    case 'index':
    default:
      return { label: 'Chats', icon: 'chatbubbles-outline', iconFocused: 'chatbubbles' }
  }
}

function FloatingCapsuleTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  insets: tabInsets,
}: CustomTabBarProps) {
  const safeInsets = useSafeAreaInsets()
  const bottomInset = Math.max(tabInsets?.bottom ?? 0, safeInsets.bottom, 0)
  const { chrome, colors, typography } = useVyronaTheme()

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: chrome.floatingBottomNavSideInset,
        right: chrome.floatingBottomNavSideInset,
        bottom: bottomInset + chrome.floatingBottomNavBottomInset,
      }}
    >
      <View
        style={{
          height: chrome.floatingBottomNavHeight,
          borderRadius: 999,
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.divider,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-around',
          paddingHorizontal: 8,
          shadowColor: '#000000',
          shadowOpacity: colors.isNight ? 0.35 : 0.08,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 4 },
          elevation: 5,
        }}
      >
        {state.routes.map((route, index) => {
          const isFocused = state.index === index
          const { options } = descriptors[route.key]
          const meta = tabMeta(route.name)
          const tint = isFocused ? colors.primary : colors.textSecondary

          const onPress = () => {
            const event = emitter.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            })
            if (!isFocused && !event.defaultPrevented) {
              navigateToTab(route.key)
            }
          }

          const onLongPress = () => {
            emitter.emit({
              type: 'tabLongPress',
              target: route.key,
            })
          }

          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={isFocused ? { selected: true } : {}}
              accessibilityLabel={options.tabBarAccessibilityLabel ?? meta.label}
              onPress={onPress}
              onLongPress={onLongPress}
              style={{
                flex: 1,
                height: '100%',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <View
                style={{
                  width: chrome.floatingBottomNavActivePillWidth,
                  height: 43,
                  borderRadius: 999,
                  backgroundColor: isFocused ? colors.tabActiveFill : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 1,
                }}
              >
                <Ionicons
                  name={isFocused ? meta.iconFocused : meta.icon}
                  size={20}
                  color={tint}
                />
                <Text
                  style={[
                    typography.label,
                    {
                      fontSize: 11,
                      lineHeight: 13,
                      color: tint,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {meta.label}
                </Text>
              </View>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

export default function TabsLayout() {
  const { colors, typography } = useVyronaTheme()

  return (
    <Tabs
      tabBar={(props) => <FloatingCapsuleTabBar {...props} />}
      screenOptions={{
        headerStyle: { backgroundColor: colors.page },
        headerTintColor: colors.textStrong,
        headerTitleStyle: {
          fontFamily: typography.title.fontFamily,
          fontSize: typography.title.fontSize,
          fontWeight: typography.title.fontWeight,
          color: colors.textStrong,
        },
        headerShadowVisible: false,
        sceneStyle: { backgroundColor: colors.page },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          headerShown: false,
          title: 'Chats',
        }}
      />
      <Tabs.Screen
        name="pulse"
        options={{
          title: 'Pulse',
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          headerShown: false,
          title: 'Profile',
          sceneStyle: { backgroundColor: colors.recessed },
        }}
      />
    </Tabs>
  )
}
