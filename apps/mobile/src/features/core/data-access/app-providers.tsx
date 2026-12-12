import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { AppIdentity } from '@wallet-ui/react-native-kit'
import { MobileWalletProvider } from '@wallet-ui/react-native-kit'
import { HeroUINativeProvider } from 'heroui-native/provider'
import { View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import type { PropsWithChildren, ReactNode } from 'react'

import { ENV } from '@/config/env'
import { VyronaAuthProvider } from '@/features/auth/auth-context'
import { ClusterProvider, useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { createClusterProps } from '@/features/cluster/data-access/create-cluster-props'
import { useVyronaTheme, VyronaThemeProvider } from '@/theme/vyrona-theme'

const identity: AppIdentity = {
  name: 'Vyrona',
  uri: ENV.appIdentityUri,
  icon: ENV.appIdentityIcon,
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 15 * 60_000,
      retry: 2,
      refetchOnWindowFocus: false,
    },
  },
})
const clusterConfig = createClusterProps()

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <VyronaThemeProvider>
        <HeroUINativeProvider config={{ devInfo: { stylingPrinciples: false } }}>
          <QueryClientProvider client={queryClient}>
            <ClusterProvider store={clusterConfig.store}>
              <AppWalletProviders>{children}</AppWalletProviders>
            </ClusterProvider>
          </QueryClientProvider>
        </HeroUINativeProvider>
      </VyronaThemeProvider>
    </GestureHandlerRootView>
  )
}

function AppWalletProviders({ children }: PropsWithChildren) {
  const { cluster } = useAppCluster()
  const { colors } = useVyronaTheme()

  return (
    <MobileWalletProvider cluster={cluster} identity={identity}>
      <VyronaAuthProvider>
        <View style={{ flex: 1, backgroundColor: colors.page }}>{children}</View>
      </VyronaAuthProvider>
    </MobileWalletProvider>
  )
}
